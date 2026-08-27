import os from "node:os";
import { outputSize } from "../dimensions.ts";
import { getSource, loadProject, saveProject, upsertSource } from "../store.ts";
import type { AnalyzeJob, Clip, ExportAspect, ExportPixels } from "../types.ts";
import { analyzeWav, extractAudio } from "./audio.ts";
import { writeCaptions } from "./captions.ts";
import { detectEngines, fileExists, transcriptPathFor } from "./engines.ts";
import { createExportJob, runExportJob } from "./exportJob.ts";
import { trackClip } from "./track.ts";
import { hashtagsForClip } from "./hashtags.ts";
import { scoreWithOllama } from "./ollama.ts";
import { parsePrompt } from "./prompt.ts";
import { mapLimit } from "./pool.ts";
import { scoreTranscript } from "./score.ts";
import { transcribeAudio } from "./transcribe.ts";

const analyzeJobs = new Map<string, AnalyzeJob>();
const listeners = new Map<string, Set<(job: AnalyzeJob) => void>>();

function emit(job: AnalyzeJob) {
  analyzeJobs.set(job.id, job);
  for (const fn of listeners.get(job.id) ?? []) fn({ ...job });
}

export function getAnalyzeJob(id: string) {
  return analyzeJobs.get(id) ?? null;
}

export function watchAnalyze(id: string, fn: (job: AnalyzeJob) => void) {
  const set = listeners.get(id) ?? new Set();
  set.add(fn);
  listeners.set(id, set);
  return () => set.delete(fn);
}

export async function ensureTranscript(sourceId: string, onProgress?: (message: string, progress: number) => void) {
  const source = await getSource(sourceId);
  if (!source) throw new Error("Source not found");
  onProgress?.("Preparing audio", 0.08);
  const [engines, wavPath] = await Promise.all([
    detectEngines(),
    extractAudio(source.path, source.id),
  ]);
  onProgress?.("Transcribing speech", 0.2);
  const transcript = await transcribeAudio({
    wavPath,
    sourceId: source.id,
    preferWhisperX: engines.whisperx,
    onProgress,
  });
  source.transcriptReady = true;
  await upsertSource(source);
  return { source, transcript, engines, wavPath };
}

export async function startAnalyze(opts: {
  sourceId: string;
  prompt: string;
  autoExport: boolean;
  captions: boolean;
  aspect?: ExportAspect;
  pixels?: ExportPixels;
  autoLength?: boolean;
  targetLength?: number;
  autoFrame?: boolean;
}) {
  const aspect = opts.aspect ?? "vertical";
  const pixels = opts.pixels ?? 1080;
  const autoLength = opts.autoLength !== false;
  const targetLength = opts.targetLength ?? 20;
  const autoFrame = opts.autoFrame !== false;
  const job: AnalyzeJob = {
    id: crypto.randomUUID(),
    sourceId: opts.sourceId,
    prompt: opts.prompt,
    autoExport: opts.autoExport,
    captions: opts.captions,
    aspect,
    pixels,
    autoLength,
    targetLength,
    autoFrame,
    status: "queued",
    stage: "queued",
    progress: 0,
    message: "Queued",
    engine: "local",
    clipCount: 0,
  };
  emit(job);

  void (async () => {
    try {
      job.status = "running";
      job.stage = "audio";
      job.message = "Extracting audio";
      job.progress = 0.05;
      emit(job);

      const source = await getSource(opts.sourceId);
      if (!source) throw new Error("Source not found");
      const [engines, wavPath] = await Promise.all([
        detectEngines(),
        extractAudio(source.path, source.id).catch((err) => {
          console.warn("audio extract failed", err);
          return null;
        }),
      ]);
      job.engine = engines.whisperx ? "whisperx" : engines.ollama ? `asr+${engines.ollamaModel}` : "transformers";
      emit(job);

      const audio = wavPath
        ? await analyzeWav(wavPath).catch((err) => {
            console.warn("audio analysis failed", err);
            return null;
          })
        : null;

      job.stage = "transcribe";
      job.message = engines.whisperx
        ? "WhisperX transcription"
        : wavPath
          ? "Transcribing speech"
          : "No audio track — scoring by time";
      job.progress = 0.18;
      emit(job);

      let transcript = {
        sourceId: source.id,
        engine: "none",
        language: "en",
        text: "",
        words: [] as { text: string; start: number; end: number }[],
        createdAt: new Date().toISOString(),
      };
      if (wavPath) {
        try {
          transcript = await transcribeAudio({
            wavPath,
            sourceId: source.id,
            preferWhisperX: engines.whisperx,
            onProgress: (message, ratio) => {
              job.message = message;
              job.progress = 0.18 + 0.34 * Math.min(1, Math.max(0, ratio));
              emit(job);
            },
          });
          source.transcriptReady = true;
          await upsertSource(source);
        } catch (err) {
          console.warn("transcription failed", err);
          job.message = "Couldn't transcribe speech — clipping by energy instead";
          emit(job);
        }
      }

      job.stage = "score";
      job.message = engines.ollama ? "Scoring with local LLM" : "Scoring prompt against the video";
      job.progress = 0.55;
      emit(job);

      const spec = parsePrompt(opts.prompt, { autoLength, targetLength });
      job.message = spec.intents.includes("topic")
        ? engines.ollama
          ? "Finding topic segments with local LLM"
          : "Clipping by topics discussed"
        : engines.ollama
          ? "Scoring with local LLM"
          : "Scoring prompt against the video";
      emit(job);
      let autoClips = scoreTranscript(transcript, spec, audio, source.duration);
      if (engines.ollama && engines.ollamaModel && transcript.words.length) {
        const llm = await scoreWithOllama(transcript, spec, engines.ollamaModel);
        if (llm?.length) {
          autoClips = llm
            .filter((c) => c.outPoint - c.inPoint >= spec.minDuration * 0.7)
            .slice(0, spec.count)
            .map((c) => ({
              title: c.title,
              notes: c.reason,
              tags: spec.intents,
              inPoint: Math.max(0, c.inPoint),
              outPoint: Math.min(source.duration, c.outPoint),
              origin: "auto" as const,
              score: Math.round(Math.min(1, c.score) * 100),
              reason: c.reason,
              quote: c.quote,
              captioned: opts.captions,
            }));
        }
      }

      if (!autoClips.length) {
        autoClips = scoreTranscript(
          { ...transcript, words: [], text: "" },
          spec,
          audio,
          source.duration,
        );
      }
      if (!autoClips.length) {
        throw new Error("Couldn't find clip ranges in this source. Try a longer video.");
      }

      job.stage = "reframe";
      job.message = autoFrame ? "Auto-tracking and framing the main subject" : "Building output crop";
      job.progress = 0.72;
      emit(job);

      const size = outputSize(aspect, pixels, source.width, source.height);
      const now = new Date().toISOString();
      const trackConcurrency = Math.max(1, Math.min(3, (os.cpus().length || 4) - 1));
      let tracked = 0;
      const clips: Clip[] = await mapLimit(autoClips, trackConcurrency, async (partial) => {
        const framed = await trackClip({
          input: source.path,
          start: partial.inPoint,
          end: partial.outPoint,
          width: source.width,
          height: source.height,
          aspect,
          autoFrame,
        });
        tracked += 1;
        job.message = autoFrame
          ? `Auto-tracking ${tracked}/${autoClips.length}`
          : `Building crop ${tracked}/${autoClips.length}`;
        job.progress = 0.72 + 0.1 * (tracked / Math.max(1, autoClips.length));
        emit(job);
        return {
          ...partial,
          id: crypto.randomUUID(),
          reframeX: framed.reframeX,
          reframeY: framed.reframeY,
          track: framed.track,
          trackLocked: false,
          hashtags: hashtagsForClip({
            text: `${partial.quote ?? ""} ${partial.title}`,
            intents: spec.intents,
            aspect,
          }),
          captioned: opts.captions,
          createdAt: now,
          updatedAt: now,
        };
      });

      if (opts.captions && transcript.words.length) {
        job.stage = "captions";
        job.message = "Building captions";
        job.progress = 0.84;
        emit(job);
        await mapLimit(clips, 4, async (clip) => {
          await writeCaptions({
            sourceId: source.id,
            clipId: clip.id,
            words: transcript.words,
            inPoint: clip.inPoint,
            outPoint: clip.outPoint,
            width: size.width,
            height: size.height,
          });
        });
      }

      const project = await loadProject(source.id);
      const manual = project.clips.filter((c) => c.origin !== "auto");
      project.clips = [...manual, ...clips];
      project.lastPrompt = opts.prompt;
      if (clips[0]?.reframeX != null) project.reframeX = clips[0].reframeX;
      if (clips[0]?.reframeY != null) project.reframeY = clips[0].reframeY;
      await saveProject(project);

      job.clipCount = clips.length;
      job.progress = opts.autoExport ? 0.88 : 1;
      job.message = `Ready · ${clips.length} clip${clips.length === 1 ? "" : "s"}`;
      job.stage = opts.autoExport ? "export" : "done";
      job.status = opts.autoExport ? "running" : "done";
      emit(job);

      if (opts.autoExport && clips.length) {
        const exportJob = createExportJob({
          sourceId: source.id,
          clipIds: clips.map((c) => c.id),
          mode: "accurate",
          aspect,
          pixels,
          captions: opts.captions,
          autoFrame,
        });
        job.exportJobId = exportJob.id;
        await runExportJob(exportJob);
        job.stage = "done";
        job.status = "done";
        job.progress = 1;
        job.message = `Exported ${clips.length} clip${clips.length === 1 ? "" : "s"}`;
        emit(job);
      }
    } catch (err) {
      job.status = "error";
      job.stage = "error";
      job.error = err instanceof Error ? err.message : "Analyze failed";
      job.message = job.error;
      emit(job);
    }
  })();

  return job;
}

export async function transcriptReady(sourceId: string) {
  return fileExists(transcriptPathFor(sourceId));
}
