import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { exportClip } from "../ffmpeg.ts";
import { cacheDirFor, EXPORTS_DIR, sanitizeFilename } from "../paths.ts";
import { getSource, loadProject, saveProject } from "../store.ts";
import type { ExportAspect, ExportJob, ExportMode, ExportPixels } from "../types.ts";
import { fileExists } from "./engines.ts";
import { mapLimit } from "./pool.ts";
import { trackClip } from "./track.ts";

const jobs = new Map<string, ExportJob>();
const jobListeners = new Map<string, Set<(job: ExportJob) => void>>();

function emitJob(job: ExportJob) {
  jobs.set(job.id, job);
  for (const fn of jobListeners.get(job.id) ?? []) fn({ ...job });
}

export function getExportJob(id: string) {
  return jobs.get(id) ?? null;
}

export function watchExportJob(id: string, fn: (job: ExportJob) => void) {
  const set = jobListeners.get(id) ?? new Set();
  set.add(fn);
  jobListeners.set(id, set);
  return () => set.delete(fn);
}

export function createExportJob(opts: {
  sourceId: string;
  clipIds: string[];
  mode: ExportMode;
  aspect: ExportAspect;
  pixels?: ExportPixels;
  captions: boolean;
  autoFrame?: boolean;
}) {
  const job: ExportJob = {
    id: crypto.randomUUID(),
    sourceId: opts.sourceId,
    clipIds: opts.clipIds,
    mode: opts.aspect === "original" && !opts.captions ? opts.mode : "accurate",
    aspect: opts.aspect,
    pixels: opts.pixels ?? 1080,
    captions: opts.captions,
    autoFrame: opts.autoFrame !== false,
    status: "queued",
    progress: 0,
    message: "Queued",
    outputs: [],
  };
  emitJob(job);
  return job;
}

export function queueExportJob(opts: {
  sourceId: string;
  clipIds: string[];
  mode: ExportMode;
  aspect: ExportAspect;
  pixels?: ExportPixels;
  captions: boolean;
  autoFrame?: boolean;
}) {
  const job = createExportJob(opts);
  void runExportJob(job).catch((err) => {
    job.status = "error";
    job.error = err instanceof Error ? err.message : "Export failed";
    job.message = job.error;
    emitJob(job);
  });
  return job;
}

export async function runExportJob(job: ExportJob) {
  const source = await getSource(job.sourceId);
  if (!source) throw new Error("Source not found");
  const project = await loadProject(job.sourceId);
  const clips = project.clips.filter((c) => job.clipIds.includes(c.id));
  if (!clips.length) throw new Error("No clips selected");

  job.status = "running";
  job.message = `Rendering ${clips.length} clip${clips.length === 1 ? "" : "s"} in parallel`;
  emitJob(job);

  const folder = path.join(EXPORTS_DIR, sanitizeFilename(path.parse(source.name).name));
  await fs.mkdir(folder, { recursive: true });
  const concurrency = Math.max(1, Math.min(6, (os.cpus().length || 4) - 1));
  let done = 0;

  await mapLimit(clips, concurrency, async (clip, i) => {
    job.currentClipId = clip.id;
    job.message = `Exporting ${clip.title || "clip"} (${done + 1}/${clips.length})`;
    emitJob(job);
    const safe = sanitizeFilename(clip.title || `clip-${i + 1}`);
    const outName = `${String(i + 1).padStart(2, "0")}_${safe}.mp4`;
    const output = path.join(folder, outName);
    const assPath = path.join(cacheDirFor(source.id), `cap-${clip.id}.ass`);
    const captions = job.captions && (await fileExists(assPath)) ? assPath : null;
    try {
      const autoFrame = job.autoFrame !== false && job.aspect !== "original";
      let track = clip.trackLocked ? undefined : clip.track;
      let reframeX = clip.reframeX ?? project.reframeX;
      let reframeY = clip.reframeY ?? project.reframeY ?? 0.5;
      if (autoFrame && !clip.trackLocked && (!track || track.length < 2)) {
        const framed = await trackClip({
          input: source.path,
          start: clip.inPoint,
          end: clip.outPoint,
          width: source.width,
          height: source.height,
          aspect: job.aspect,
          autoFrame: true,
          reframeX,
          reframeY,
        });
        clip.track = framed.track;
        clip.reframeX = framed.reframeX;
        clip.reframeY = framed.reframeY;
        track = framed.track;
        reframeX = framed.reframeX;
        reframeY = framed.reframeY;
      }
      await exportClip({
        input: source.path,
        output,
        inPoint: clip.inPoint,
        outPoint: clip.outPoint,
        mode: job.mode,
        aspect: job.aspect,
        pixels: job.pixels,
        width: source.width,
        height: source.height,
        reframeX,
        reframeY,
        track: clip.trackLocked ? clip.track : autoFrame ? track : undefined,
        assPath: captions,
      });
      const sidecar = [
        clip.title,
        clip.quote || "",
        (clip.hashtags ?? []).join(" "),
      ]
        .map((line) => line.trim())
        .filter(Boolean)
        .join("\n\n");
      if (sidecar) {
        await fs.writeFile(output.replace(/\.mp4$/i, ".txt"), `${sidecar}\n`, "utf8");
      }
      clip.exportPath = output;
      clip.exportError = undefined;
      job.outputs.push({ clipId: clip.id, path: output });
    } catch (err) {
      clip.exportError = err instanceof Error ? err.message : "Export failed";
    }
    done += 1;
    job.progress = done / clips.length;
    emitJob(job);
  });

  await saveProject(project);
  job.status = "done";
  job.progress = 1;
  job.message = `Exported ${job.outputs.length} clip${job.outputs.length === 1 ? "" : "s"}`;
  emitJob(job);
  return job;
}
