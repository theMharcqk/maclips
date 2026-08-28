import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { dimensionFilter } from "./dimensions.ts";
import { thumbsDirFor, waveformPathFor } from "./paths.ts";
import type { ExportAspect, ExportPixels, Source, TrackKeyframe } from "./types.ts";

export class CommandError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    readonly stderr: string,
  ) {
    super(message);
  }
}

export function runCommand(
  cmd: string,
  args: string[],
  onStderr?: (chunk: string) => void,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (buf: Buffer) => {
      stdout += buf.toString();
    });
    child.stderr.on("data", (buf: Buffer) => {
      const text = buf.toString();
      stderr += text;
      onStderr?.(text);
    });
    child.on("error", (err) => {
      reject(new Error(`${cmd} failed to start: ${err.message}`));
    });
    child.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new CommandError(`${cmd} exited with code ${code}`, code, stderr));
    });
  });
}

type ProbeStream = {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
};

type ProbeJson = {
  format?: { duration?: string; size?: string; filename?: string };
  streams?: ProbeStream[];
};

function parseFps(rate?: string) {
  if (!rate || rate === "0/0") return 30;
  const [n, d] = rate.split("/").map(Number);
  if (!d) return Number(rate) || 30;
  const fps = n / d;
  return Number.isFinite(fps) && fps > 0 ? fps : 30;
}

export async function probeFile(filePath: string) {
  const { stdout } = await runCommand("ffprobe", [
    "-v",
    "quiet",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    filePath,
  ]);
  const data = JSON.parse(stdout) as ProbeJson;
  const video = data.streams?.find((s) => s.codec_type === "video");
  const audio = data.streams?.find((s) => s.codec_type === "audio");
  if (!video) throw new Error("No video stream found");

  const duration = Number(data.format?.duration ?? video.duration ?? 0);
  const size = Number(data.format?.size ?? 0);

  return {
    duration,
    width: video.width ?? 0,
    height: video.height ?? 0,
    fps: parseFps(video.avg_frame_rate || video.r_frame_rate),
    size,
    codec: video.codec_name ?? "unknown",
    hasAudio: Boolean(audio),
  };
}

export async function generateWaveform(source: Source) {
  const out = waveformPathFor(source.id);
  await fs.mkdir(path.dirname(out), { recursive: true });
  if (!source.hasAudio) {
    return;
  }
  await runCommand("ffmpeg", [
    "-y",
    "-nostdin",
    "-i",
    source.path,
    "-filter_complex",
    "aformat=channel_layouts=mono,compand,showwavespic=s=2400x160:colors=#e8c547",
    "-frames:v",
    "1",
    "-update",
    "1",
    out,
  ]);
}

export async function generateThumbs(source: Source, count = 80) {
  const dir = thumbsDirFor(source.id);
  await fs.mkdir(dir, { recursive: true });
  const existing = await fs.readdir(dir).catch(() => []);
  if (existing.length >= Math.min(count, 8)) return existing.length;

  const n = Math.max(8, Math.min(count, Math.floor(source.duration) || 8));
  const fps = n / Math.max(source.duration, 0.1);
  await runCommand("ffmpeg", [
    "-y",
    "-nostdin",
    "-an",
    "-i",
    source.path,
    "-vf",
    `fps=${fps.toFixed(6)},scale=160:-1:flags=fast_bilinear`,
    "-q:v",
    "5",
    path.join(dir, "t_%03d.jpg"),
  ]);
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".jpg"));
  return files.length;
}

export function parseFfmpegTime(stderr: string) {
  const matches = [...stderr.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  const last = matches.at(-1);
  if (!last) return null;
  return Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]);
}

export function ffmpegSubtitlesArg(assPath: string) {
  const clean = assPath.replace(/\\/g, "/").replace(/'/g, "\\'").replace(/:/g, "\\:");
  return `subtitles='${clean}'`;
}

export function buildVideoFilter(opts: {
  aspect: ExportAspect;
  pixels?: ExportPixels;
  width: number;
  height: number;
  reframeX: number;
  reframeY?: number;
  track?: TrackKeyframe[] | null;
  assPath?: string | null;
}) {
  const parts: string[] = [];
  const crop = dimensionFilter(
    opts.width,
    opts.height,
    opts.aspect,
    opts.reframeX,
    opts.pixels ?? 1080,
    opts.reframeY ?? 0.5,
    opts.track,
  );
  if (crop) parts.push(crop);
  if (opts.assPath) parts.push(ffmpegSubtitlesArg(opts.assPath));
  return parts.length ? parts.join(",") : null;
}

export async function exportClip(opts: {
  input: string;
  output: string;
  inPoint: number;
  outPoint: number;
  mode: "accurate" | "fast";
  aspect: ExportAspect;
  pixels?: ExportPixels;
  width: number;
  height: number;
  reframeX: number;
  reframeY?: number;
  track?: TrackKeyframe[] | null;
  assPath?: string | null;
  onProgress?: (seconds: number) => void;
}) {
  await fs.mkdir(path.dirname(opts.output), { recursive: true });
  const duration = Math.max(0.05, opts.outPoint - opts.inPoint);
  const filterNeeded = Boolean(
    dimensionFilter(
      opts.width,
      opts.height,
      opts.aspect,
      opts.reframeX,
      opts.pixels ?? 1080,
      opts.reframeY ?? 0.5,
      opts.track,
    ),
  );
  const mode = filterNeeded || opts.assPath ? "accurate" : opts.mode;
  const commonTail = ["-movflags", "+faststart", opts.output];
  const videoFilters = buildVideoFilter({
    aspect: opts.aspect,
    pixels: opts.pixels,
    width: opts.width,
    height: opts.height,
    reframeX: opts.reframeX,
    reframeY: opts.reframeY,
    track: opts.track,
    assPath: opts.assPath,
  });

  const args =
    mode === "fast"
      ? [
          "-y",
          "-nostdin",
          "-ss",
          opts.inPoint.toFixed(3),
          "-t",
          duration.toFixed(3),
          "-i",
          opts.input,
          "-c",
          "copy",
          "-avoid_negative_ts",
          "make_zero",
          ...commonTail,
        ]
      : [
          "-y",
          "-nostdin",
          "-ss",
          opts.inPoint.toFixed(3),
          "-t",
          duration.toFixed(3),
          "-i",
          opts.input,
          ...(videoFilters ? ["-vf", videoFilters] : []),
          "-c:v",
          "libx264",
          "-preset",
          "superfast",
          "-crf",
          "20",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-b:a",
          "160k",
          "-ac",
          "2",
          ...commonTail,
        ];

  await runCommand("ffmpeg", args, (chunk) => {
    const t = parseFfmpegTime(chunk);
    if (t != null) opts.onProgress?.(t);
  });
}
