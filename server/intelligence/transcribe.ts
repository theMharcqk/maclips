import "../trustCa.ts";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { ROOT_DIR } from "../paths.ts";
import type { Transcript, Word } from "../types.ts";
import { decodeWavMono } from "./audio.ts";
import { fileExists, transcriptPathFor } from "./engines.ts";

type AsrChunk = { text?: string; timestamp?: [number | null, number | null] };
type AsrFn = (audio: Float32Array, opts: Record<string, unknown>) => Promise<unknown>;
type ProgressFn = (message: string, ratio: number) => void;

const SAMPLE_RATE = 16000;
const CHUNK_SECONDS = 30;
const HOP_SECONDS = 28;
/** Multilingual base/small models handle non-US/UK/CA English accents far better than *.en. */
export const DEFAULT_WHISPER_MODEL = process.env.MACLIPS_WHISPER_MODEL || "Xenova/whisper-small";

function expectedTransformersEngine(model = DEFAULT_WHISPER_MODEL) {
  return `transformers:${model}`;
}

function wordsFromChunks(chunks: AsrChunk[]): Word[] {
  const words: Word[] = [];
  for (const chunk of chunks) {
    const text = (chunk.text || "").trim();
    if (!text) continue;
    const start = chunk.timestamp?.[0] ?? (words.at(-1)?.end ?? 0);
    const end = chunk.timestamp?.[1] ?? start + 0.4;
    const parts = text.split(/\s+/).filter(Boolean);
    const span = Math.max(0.08, end - start);
    parts.forEach((part, i) => {
      const a = start + (span * i) / parts.length;
      const b = start + (span * (i + 1)) / parts.length;
      words.push({ text: part.replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, ""), start: a, end: b });
    });
  }
  return words.filter((w) => w.text);
}

function yieldThread() {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

function formatClock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

async function transcribeWithWhisperX(wavPath: string, sourceId: string): Promise<Transcript> {
  const worker = path.join(ROOT_DIR, "worker", "whisperx_worker.py");
  const out = transcriptPathFor(sourceId);
  const python = process.env.MACLIPS_PYTHON || "python";
  await new Promise<void>((resolve, reject) => {
    const child = spawn(python, [worker, wavPath, out], { windowsHide: true });
    let err = "";
    child.stderr.on("data", (buf: Buffer) => {
      err += buf.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(err || "WhisperX failed"));
    });
  });
  return JSON.parse(await fs.readFile(out, "utf8")) as Transcript;
}

let asrPipeline: Promise<AsrFn> | null = null;
let asrModelId: string | null = null;
let asrLock: Promise<void> = Promise.resolve();

function withAsrLock<T>(fn: () => Promise<T>) {
  const run = asrLock.then(fn, fn);
  asrLock = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function getAsr(model: string, onProgress?: ProgressFn) {
  if (!asrPipeline || asrModelId !== model) {
    asrModelId = model;
    asrPipeline = (async () => {
      const { pipeline, env } = await import("@huggingface/transformers");
      env.cacheDir = path.join(ROOT_DIR, "data", "models");
      env.allowRemoteModels = true;
      if (env.backends?.onnx?.wasm) {
        env.backends.onnx.wasm.numThreads = Math.max(1, Math.min(4, os.cpus().length || 2));
        env.backends.onnx.wasm.proxy = false;
      }
      await fs.mkdir(env.cacheDir, { recursive: true });
      onProgress?.("Loading speech model", 0);
      return (await pipeline("automatic-speech-recognition", model, {
        dtype: "q8",
        progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
          if (info.status === "progress" && typeof info.progress === "number") {
            onProgress?.(`Downloading speech model ${Math.round(info.progress)}%`, Math.min(1, info.progress / 100));
          } else if (info.status === "done") {
            onProgress?.("Speech model ready", 1);
          } else if (info.status === "initiate" || info.status === "download") {
            onProgress?.("Downloading speech model…", 0);
          }
        },
      })) as unknown as AsrFn;
    })();
    asrPipeline.catch(() => {
      asrPipeline = null;
      asrModelId = null;
    });
  }
  return asrPipeline;
}

function resultToWords(result: { text?: string; chunks?: AsrChunk[] }, offset: number): Word[] {
  const raw = result.chunks?.length
    ? wordsFromChunks(result.chunks)
    : result.text
      ? wordsFromChunks([{ text: result.text, timestamp: [0, Math.max(0.4, (result.text.split(/\s+/).length || 1) * 0.35)] }])
      : [];
  return raw.map((word) => ({
    ...word,
    start: word.start + offset,
    end: word.end + offset,
  }));
}

async function transcribeWithTransformers(
  wavPath: string,
  sourceId: string,
  onProgress?: ProgressFn,
): Promise<Transcript> {
  const model = DEFAULT_WHISPER_MODEL;
  try {
    return await withAsrLock(async () => {
      const { samples, sampleRate } = await decodeWavMono(wavPath);
      if (!samples.length) throw new Error("No audio samples to transcribe");
      const sr = sampleRate || SAMPLE_RATE;
      const asr = await getAsr(model, onProgress);
      await yieldThread();

      const chunkSamples = Math.round(CHUNK_SECONDS * sr);
      const hopSamples = Math.round(HOP_SECONDS * sr);
      const total = Math.max(1, Math.ceil((samples.length - chunkSamples) / hopSamples) + 1);
      const words: Word[] = [];
      let keepAfter = 0;
      const multilingual = !/\.en$/i.test(model);

      for (let i = 0, start = 0; start < samples.length; i += 1, start += hopSamples) {
        const slice = new Float32Array(samples.subarray(start, Math.min(samples.length, start + chunkSamples)));
        if (slice.length < sr * 0.4) break;
        const offset = start / sr;
        onProgress?.(
          `Transcribing ${i + 1}/${total} · ${formatClock(offset)}–${formatClock(offset + slice.length / sr)}`,
          (i + 0.15) / total,
        );
        await yieldThread();
        const result = (await asr(slice, {
          return_timestamps: true,
          ...(multilingual ? { language: "en", task: "transcribe" } : {}),
        })) as { text?: string; chunks?: AsrChunk[] };
        const chunkWords = resultToWords(result, offset).filter((word) => word.start >= keepAfter - 0.04);
        words.push(...chunkWords);
        keepAfter = offset + HOP_SECONDS;
        onProgress?.(`Transcribed ${i + 1}/${total}`, (i + 1) / total);
        await yieldThread();
        if (start + chunkSamples >= samples.length) break;
      }

      const transcript: Transcript = {
        sourceId,
        engine: expectedTransformersEngine(model),
        language: "en",
        text: words.map((w) => w.text).join(" ").trim(),
        words,
        createdAt: new Date().toISOString(),
      };
      if (!transcript.words.length) {
        throw new Error("Transcription produced no speech. Try a clearer take or a longer clip.");
      }
      await fs.writeFile(transcriptPathFor(sourceId), JSON.stringify(transcript), "utf8");
      return transcript;
    });
  } catch (err) {
    const nested = err instanceof Error && "cause" in err ? String((err as { cause?: unknown }).cause) : "";
    const text = `${err instanceof Error ? err.message : err} ${nested}`;
    if (/fetch failed|certificate|UNABLE_TO_VERIFY/i.test(text)) {
      throw new Error(
        "Couldn't download the speech model (SSL certificate). Restart MaClips after this update, or check your network/proxy.",
      );
    }
    if (/English-only model|is_multilingual/i.test(text)) {
      throw new Error("Speech model rejected extra language options. Retry Find clips.");
    }
    throw err;
  }
}

export async function loadTranscript(sourceId: string) {
  const file = transcriptPathFor(sourceId);
  if (!(await fileExists(file))) return null;
  return JSON.parse(await fs.readFile(file, "utf8")) as Transcript;
}

function transcriptIsCurrent(existing: Transcript, preferWhisperX: boolean) {
  if (!existing?.words?.length) return false;
  if (preferWhisperX && existing.engine.startsWith("whisperx:")) return true;
  // Re-transcribe when switching off English-only *.en models so accent handling updates.
  if (/\.en\b/i.test(existing.engine) || /whisper-base\.en|whisper-tiny\.en|whisper-small\.en/i.test(existing.engine)) {
    return false;
  }
  return existing.engine === expectedTransformersEngine() || existing.engine.startsWith("whisperx:");
}

export async function transcribeAudio(opts: {
  wavPath: string;
  sourceId: string;
  preferWhisperX: boolean;
  onProgress?: ProgressFn;
}): Promise<Transcript> {
  const existing = await loadTranscript(opts.sourceId);
  if (existing && transcriptIsCurrent(existing, opts.preferWhisperX)) return existing;
  if (opts.preferWhisperX) {
    try {
      return await transcribeWithWhisperX(opts.wavPath, opts.sourceId);
    } catch (err) {
      console.warn("WhisperX unavailable, using local ASR", err);
    }
  }
  return transcribeWithTransformers(opts.wavPath, opts.sourceId, opts.onProgress);
}
