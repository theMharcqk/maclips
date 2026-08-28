import "./trustCa.ts";
import cors from "cors";
import express from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { exec } from "node:child_process";
import multer from "multer";
import { generateThumbs, generateWaveform, probeFile, runCommand } from "./ffmpeg.ts";
import {
  EXPORTS_DIR,
  MEDIA_DIR,
  ROOT_DIR,
  ensureDirs,
  sanitizeFilename,
  thumbsDirFor,
  waveformPathFor,
} from "./paths.ts";
import {
  getSource,
  loadLibrary,
  loadProject,
  removeSource,
  saveProject,
  streamFile,
  upsertSource,
} from "./store.ts";
import { parseAspect, parsePixels } from "./dimensions.ts";
import type { ExportMode, Source } from "./types.ts";
import { detectEngines, fileExists, transcriptPathFor } from "./intelligence/engines.ts";
import { queueExportJob, getExportJob, watchExportJob } from "./intelligence/exportJob.ts";
import { startAnalyze, getAnalyzeJob, watchAnalyze } from "./intelligence/pipeline.ts";
import { loadTranscript } from "./intelligence/transcribe.ts";
import {
  downloadYouTube,
  emitYoutubeJob,
  getYoutubeJob,
  isVideoUrl,
  resolveVideoUrl,
  startYoutubeJob,
  watchYoutubeJob,
} from "./youtube.ts";

const VIDEO_EXT = new Set([".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi", ".mpeg", ".mpg"]);

function mimeFor(filePath: string) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".mp4" || ext === ".m4v") return "video/mp4";
  if (ext === ".webm") return "video/webm";
  if (ext === ".mov") return "video/quicktime";
  if (ext === ".mkv") return "video/x-matroska";
  return "application/octet-stream";
}

async function prepareSource(filePath: string, name: string): Promise<Source> {
  const abs = path.resolve(filePath);
  const stat = await fs.stat(abs);
  const info = await probeFile(abs);
  const source: Source = {
    id: crypto.randomUUID(),
    name,
    path: abs,
    duration: info.duration,
    width: info.width,
    height: info.height,
    fps: info.fps,
    size: stat.size,
    codec: info.codec,
    hasAudio: info.hasAudio,
    createdAt: new Date().toISOString(),
    thumbsReady: false,
    waveformReady: false,
    thumbCount: 0,
  };
  await upsertSource(source);
  void buildCache(source.id);
  return source;
}

async function buildCache(id: string) {
  const source = await getSource(id);
  if (!source) return;
  const [thumbsResult, waveResult] = await Promise.allSettled([
    generateThumbs(source),
    generateWaveform(source),
  ]);
  if (thumbsResult.status === "fulfilled") {
    source.thumbCount = thumbsResult.value;
    source.thumbsReady = true;
  } else {
    console.error(
      "thumb generation failed",
      thumbsResult.reason instanceof Error ? thumbsResult.reason.message : thumbsResult.reason,
    );
  }
  if (waveResult.status === "fulfilled") {
    source.waveformReady = true;
  } else {
    console.error(
      "waveform generation failed",
      waveResult.reason instanceof Error ? waveResult.reason.message : waveResult.reason,
    );
  }
  if (thumbsResult.status === "fulfilled" || waveResult.status === "fulfilled") {
    await upsertSource(source);
  }
}

async function scanMediaFolder() {
  const entries = await fs.readdir(MEDIA_DIR, { withFileTypes: true });
  const library = await loadLibrary();
  const known = new Set(library.map((s) => path.resolve(s.path).toLowerCase()));
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!VIDEO_EXT.has(ext)) continue;
    const abs = path.resolve(MEDIA_DIR, entry.name);
    if (known.has(abs.toLowerCase())) continue;
    try {
      await prepareSource(abs, entry.name);
    } catch (err) {
      console.error("failed to import", entry.name, err);
    }
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: MEDIA_DIR,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || ".mp4";
      const base = sanitizeFilename(path.basename(file.originalname, ext));
      cb(null, `${base}-${Date.now()}${ext.toLowerCase()}`);
    },
  }),
  limits: { fileSize: 1024 * 1024 * 1024 * 32 },
});

const app = express();
app.use(cors());
app.use(express.json({ limit: "4mb" }));

app.get("/api/health", async (_req, res) => {
  const engines = await detectEngines();
  res.json({ ok: true, mediaDir: MEDIA_DIR, exportsDir: EXPORTS_DIR, engines });
});

app.get("/api/sources", async (_req, res) => {
  const sources = await loadLibrary();
  res.json(sources);
});

app.get("/api/sources/:id", async (req, res) => {
  const source = await getSource(req.params.id);
  if (!source) return res.status(404).json({ error: "Source not found" });
  source.transcriptReady = await fileExists(transcriptPathFor(source.id));
  res.json(source);
});

app.post("/api/sources/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    const source = await prepareSource(req.file.path, req.file.originalname);
    res.json(source);
  } catch (err) {
    const raw = err instanceof Error ? err.message : "Import failed";
    const message = /ffprobe|ffmpeg|exited with code/i.test(raw)
      ? "That file isn’t a readable video. Try MP4/MOV/WEBM, or re-export it and upload again."
      : raw;
    // Drop failed upload leftovers so the media folder stays clean.
    if (req.file?.path) await fs.rm(req.file.path, { force: true }).catch(() => undefined);
    res.status(400).json({ error: message });
  }
});

app.post("/api/sources/import-path", async (req, res) => {
  try {
    const filePath = String(req.body.path ?? "").trim();
    if (!filePath) return res.status(400).json({ error: "Path is required" });
    const abs = path.resolve(filePath);
    const stat = await fs.stat(abs);
    if (!stat.isFile()) return res.status(400).json({ error: "Not a file" });
    const source = await prepareSource(abs, path.basename(abs));
    res.json(source);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Import failed" });
  }
});

app.post("/api/sources/youtube", async (req, res) => {
  try {
    const url = String(req.body.url ?? "").trim();
    const href = resolveVideoUrl(url);
    if (!isVideoUrl(href)) return res.status(400).json({ error: "Paste a YouTube or video URL" });
    const job = startYoutubeJob(href);
    res.json(job);
    void (async () => {
      job.status = "running";
      job.message = "Starting download";
      emitYoutubeJob(job);
      try {
        const { filePath, title } = await downloadYouTube(href, (patch) => {
          Object.assign(job, patch);
          emitYoutubeJob(job);
        });
        job.message = "Adding to library";
        job.progress = 0.96;
        job.title = title;
        emitYoutubeJob(job);
        const source = await prepareSource(filePath, title);
        job.sourceId = source.id;
        job.filePath = filePath;
        job.status = "done";
        job.progress = 1;
        job.message = `Imported ${source.name}`;
        emitYoutubeJob(job);
      } catch (err) {
        job.status = "error";
        job.error = err instanceof Error ? err.message : "Download failed";
        job.message = job.error;
        emitYoutubeJob(job);
      }
    })();
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Download failed" });
  }
});

app.get("/api/youtube/:id", (req, res) => {
  const job = getYoutubeJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Job not found" });
  res.json(job);
});

app.get("/api/youtube/:id/stream", (req, res) => {
  const job = getYoutubeJob(req.params.id);
  if (!job) return res.status(404).end();
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  const send = (next: typeof job) => {
    res.write(`data: ${JSON.stringify(next)}\n\n`);
    const flushable = res as typeof res & { flush?: () => void };
    flushable.flush?.();
  };
  send(job);
  const stop = watchYoutubeJob(job.id, (next) => {
    send(next);
    if (next.status === "done" || next.status === "error") res.end();
  });
  req.on("close", () => stop());
});

app.post("/api/sources/scan", async (_req, res) => {
  await scanMediaFolder();
  res.json(await loadLibrary());
});

app.delete("/api/sources/:id", async (req, res) => {
  await removeSource(req.params.id);
  res.json({ ok: true });
});

app.get("/api/sources/:id/media", async (req, res) => {
  const source = await getSource(req.params.id);
  if (!source) return res.status(404).end();
  try {
    const range = req.headers.range;
    const { start, end, total, stream } = streamFile(source.path, range);
    const size = end - start + 1;
    res.writeHead(range ? 206 : 200, {
      "Content-Range": `bytes ${start}-${end}/${total}`,
      "Accept-Ranges": "bytes",
      "Content-Length": size,
      "Content-Type": mimeFor(source.path),
    });
    stream.pipe(res);
  } catch {
    res.status(404).end();
  }
});

app.get("/api/sources/:id/waveform", async (req, res) => {
  const file = waveformPathFor(req.params.id);
  try {
    await fs.access(file);
    res.sendFile(file);
  } catch {
    res.status(404).end();
  }
});

app.get("/api/sources/:id/thumbs/:n", async (req, res) => {
  const dir = thumbsDirFor(req.params.id);
  const n = String(req.params.n).padStart(3, "0");
  const file = path.join(dir, `t_${n}.jpg`);
  try {
    await fs.access(file);
    res.sendFile(file);
  } catch {
    res.status(404).end();
  }
});

app.get("/api/projects/:sourceId", async (req, res) => {
  res.json(await loadProject(req.params.sourceId));
});

app.put("/api/projects/:sourceId", async (req, res) => {
  const project = req.body;
  project.sourceId = req.params.sourceId;
  res.json(await saveProject(project));
});

app.post("/api/folders/open", (req, res) => {
  const which = req.body.which === "exports" ? EXPORTS_DIR : MEDIA_DIR;
  exec(`explorer "${which}"`);
  res.json({ ok: true, path: which });
});

app.post("/api/analyze", async (req, res) => {
  try {
    const { sourceId, prompt, autoExport, captions, aspect, pixels, autoLength, targetLength, autoFrame } = req.body as {
      sourceId: string;
      prompt?: string;
      autoExport?: boolean;
      captions?: boolean;
      aspect?: string;
      pixels?: number;
      autoLength?: boolean;
      targetLength?: number;
      autoFrame?: boolean;
    };
    if (!sourceId) return res.status(400).json({ error: "sourceId is required" });
    const job = await startAnalyze({
      sourceId,
      prompt: prompt?.trim() || "Give me the strongest highlights",
      autoExport: Boolean(autoExport),
      captions: captions !== false,
      aspect: parseAspect(aspect),
      pixels: parsePixels(pixels),
      autoLength: autoLength !== false,
      targetLength: Number(targetLength) || 20,
      autoFrame: autoFrame !== false,
    });
    res.json(job);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Analyze failed" });
  }
});

app.get("/api/analyze/:id", (req, res) => {
  const job = getAnalyzeJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Job not found" });
  res.json(job);
});

app.get("/api/analyze/:id/stream", (req, res) => {
  const job = getAnalyzeJob(req.params.id);
  if (!job) return res.status(404).end();
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  const send = (next: typeof job) => {
    res.write(`data: ${JSON.stringify(next)}\n\n`);
    const flushable = res as typeof res & { flush?: () => void };
    flushable.flush?.();
  };
  send(job);
  const stop = watchAnalyze(job.id, (next) => {
    send(next);
    if (next.status === "done" || next.status === "error") res.end();
  });
  req.on("close", () => stop());
});

app.get("/api/transcript/:sourceId", async (req, res) => {
  const transcript = await loadTranscript(req.params.sourceId);
  if (!transcript) return res.status(404).json({ error: "Transcript not ready" });
  res.json(transcript);
});

app.post("/api/export", async (req, res) => {
  const { sourceId, clipIds, mode, aspect, pixels, captions, autoFrame } = req.body as {
    sourceId: string;
    clipIds: string[];
    mode?: ExportMode;
    aspect?: string;
    pixels?: number;
    captions?: boolean;
    autoFrame?: boolean;
  };
  const source = await getSource(sourceId);
  if (!source) return res.status(404).json({ error: "Source not found" });
  const project = await loadProject(sourceId);
  const clips = project.clips.filter((c) => clipIds.includes(c.id));
  if (!clips.length) return res.status(400).json({ error: "No clips selected" });
  const job = queueExportJob({
    sourceId,
    clipIds: clips.map((c) => c.id),
    mode: mode === "fast" ? "fast" : "accurate",
    aspect: parseAspect(aspect),
    pixels: parsePixels(pixels),
    captions: captions !== false,
    autoFrame: autoFrame !== false,
  });
  res.json(job);
});

app.get("/api/export/:id", (req, res) => {
  const job = getExportJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Job not found" });
  res.json(job);
});

app.get("/api/export/:id/stream", (req, res) => {
  const job = getExportJob(req.params.id);
  if (!job) return res.status(404).end();
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  res.write(`data: ${JSON.stringify(job)}\n\n`);
  const stop = watchExportJob(job.id, (next) => {
    res.write(`data: ${JSON.stringify(next)}\n\n`);
    if (next.status === "done" || next.status === "error") res.end();
  });
  req.on("close", () => stop());
});

const distDir = path.join(ROOT_DIR, "dist");
const distIndex = path.join(distDir, "index.html");
if (await fileExists(distIndex)) {
  app.use(express.static(distDir, { index: false, fallthrough: true }));
  app.use((req, res, next) => {
    if (req.path.startsWith("/api")) return next();
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    res.sendFile(distIndex);
  });
} else {
  app.use((req, res, next) => {
    if (req.path.startsWith("/api")) return next();
    res.status(503).send("MaClips UI is not built. Run npm run build, then npm start.");
  });
}

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");

await ensureDirs();
try {
  await runCommand("ffmpeg", ["-hide_banner", "-version"]);
  await runCommand("ffprobe", ["-hide_banner", "-version"]);
} catch {
  console.error("FFmpeg/ffprobe not found on PATH. Install FFmpeg before exporting clips.");
}
await scanMediaFolder();

process.title = "MaClips";
const isLive = process.env.NODE_ENV === "production" || process.argv.includes("--live");
const server = app.listen(port, host, () => {
  const url = `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}`;
  console.log(`MaClips is live at ${url}`);
  console.log(`Media folder: ${MEDIA_DIR}`);
  console.log(`Exports folder: ${EXPORTS_DIR}`);
  if (isLive && process.env.MACLIPS_OPEN !== "0" && process.platform === "win32") {
    exec(`cmd /c start "" "${url}"`);
  }
});
server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. Close the other MaClips window, or set PORT to another number.`);
    process.exit(1);
  }
  throw err;
});
