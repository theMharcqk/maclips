import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileExists } from "./intelligence/engines.ts";
import { BIN_DIR, MEDIA_DIR, sanitizeFilename } from "./paths.ts";

const YTDLP_URL = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";
const YT_ID_RE = /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/|embed\/|clip\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i;
const YT_ID_FALLBACK_RE = /(?:^|[^\w-])([A-Za-z0-9_-]{11})(?:[^\w-]|$)/;

export type YoutubeJob = {
  id: string;
  url: string;
  status: "queued" | "running" | "done" | "error";
  progress: number;
  message: string;
  sourceId?: string;
  filePath?: string;
  title?: string;
  error?: string;
};

const jobs = new Map<string, YoutubeJob>();
const listeners = new Map<string, Set<(job: YoutubeJob) => void>>();

function emit(job: YoutubeJob) {
  jobs.set(job.id, job);
  for (const fn of listeners.get(job.id) ?? []) fn({ ...job });
}

export function getYoutubeJob(id: string) {
  return jobs.get(id) ?? null;
}

export function watchYoutubeJob(id: string, fn: (job: YoutubeJob) => void) {
  const set = listeners.get(id) ?? new Set();
  set.add(fn);
  listeners.set(id, set);
  return () => set.delete(fn);
}

export function ytDlpPath() {
  return path.join(BIN_DIR, process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
}

export async function ensureYtDlp(onProgress?: (ratio: number) => void) {
  const dest = ytDlpPath();
  if (await ytDlpWorks(dest)) return dest;

  await fs.mkdir(BIN_DIR, { recursive: true });
  // Remove broken/partial installs (size check alone is not enough — PKG archive can be corrupt).
  await fs.rm(dest, { force: true });
  await fs.rm(`${dest}.part`, { force: true });

  const res = await fetch(YTDLP_URL, {
    headers: { "User-Agent": "MaClips" },
    redirect: "follow",
  });
  if (!res.ok || !res.body) throw new Error("Could not download yt-dlp. Check your network.");
  const total = Number(res.headers.get("content-length") || 0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    if (total) onProgress?.(loaded / total);
  }
  const buf = Buffer.concat(chunks);
  if (buf.length < 1_000_000) throw new Error("Could not download yt-dlp. Check your network.");
  const tmp = `${dest}.part`;
  await fs.writeFile(tmp, buf);
  await fs.rename(tmp, dest);
  if (process.platform !== "win32") await fs.chmod(dest, 0o755);
  if (!(await ytDlpWorks(dest))) {
    await fs.rm(dest, { force: true });
    throw new Error("Downloaded yt-dlp is broken. Delete data/bin/yt-dlp.exe and try again.");
  }
  return dest;
}

async function ytDlpWorks(bin: string) {
  try {
    if (!(await fileExists(bin))) return false;
    const stat = await fs.stat(bin);
    if (stat.size < 1_000_000) return false;
    await runYtDlp(bin, ["--version"]);
    return true;
  } catch {
    return false;
  }
}

export function isYouTubeUrl(raw: string) {
  return /^(https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(raw.trim()) || Boolean(extractYoutubeId(raw));
}

export function extractYoutubeId(raw: string) {
  const text = raw.replace(/^["'“”‘’`<(\[]+|["'“”‘’`>)\]]+$/g, "").trim();
  const direct = text.match(YT_ID_RE);
  if (direct?.[1]) return direct[1];
  const query = text.match(/[?&]v=([A-Za-z0-9_-]{11})/);
  if (query?.[1]) return query[1];
  if (/ytdown|youtubedownload|savefrom|ssyoutube|y2mate/i.test(text)) {
    const fallback = [...text.matchAll(new RegExp(YT_ID_FALLBACK_RE, "g"))].at(-1);
    if (fallback?.[1]) return fallback[1];
  }
  return null;
}

export function normalizeVideoUrl(raw: string) {
  const text = raw
    .trim()
    .replace(/^["'“”‘’`<(\[]+|["'“”‘’`>)\]]+$/g, "")
    .replace(/[),.;]+$/, "")
    .trim();
  if (!text) return "";
  if (/^https?:\/\//i.test(text)) return text;
  if (isYouTubeUrl(text) || /^[\w.-]+\.[a-z]{2,}\//i.test(text)) return `https://${text}`;
  return text;
}

export function resolveVideoUrl(raw: string) {
  const href = normalizeVideoUrl(raw);
  const id = extractYoutubeId(href) ?? extractYoutubeId(raw);
  if (id) return `https://www.youtube.com/watch?v=${id}`;
  return href;
}

export function isVideoUrl(raw: string) {
  try {
    const href = new URL(resolveVideoUrl(raw));
    return href.protocol === "http:" || href.protocol === "https:";
  } catch {
    return false;
  }
}

function parsePercent(text: string) {
  const match = text.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
  return match ? Number(match[1]) / 100 : null;
}

function explainYtError(err: string) {
  if (/unterminated.*string|syntax error/i.test(err)) {
    return "Invalid characters or unclosed quotes in URL. Please paste a clean link.";
  }
  if (/PYI-|PKG archive|PyInstaller/i.test(err)) {
    return "YouTube downloader is corrupted. MaClips will re-download yt-dlp on the next try.";
  }
  if (/certificate|SSL|UNABLE_TO_GET_ISSUER/i.test(err)) {
    return "Download blocked by SSL certificate checks. Retry after this update.";
  }
  if (/private|login|sign in|cookies|not a bot/i.test(err)) {
    return "YouTube blocked the download (sign-in or bot check). Try a public video, or import a file you already downloaded.";
  }
  if (/unavailable|removed|not exist/i.test(err)) return "This video is unavailable.";
  if (/unsupported url/i.test(err)) return "That site isn’t supported. Paste a YouTube watch URL.";
  if (/Requested format/i.test(err)) return "No compatible video format was found. Try another URL.";
  const last = err
    .split(/\r?\n/)
    .map((line) => line.replace(/^ERROR:\s*/i, "").trim())
    .filter((line) => line && !/please report this issue/i.test(line))
    .at(-1);
  if (last && last.length < 180) return last;
  return "Video download failed.";
}

async function runYtDlp(
  bin: string,
  args: string[],
  onLine?: (line: string) => void,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PYTHONHTTPSVERIFY: "0" },
    });
    let stdout = "";
    let stderr = "";
    const feed = (buf: Buffer, which: "out" | "err") => {
      const text = buf.toString();
      if (which === "out") stdout += text;
      else stderr += text;
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) onLine?.(line);
      }
    };
    child.stdout.on("data", (buf: Buffer) => feed(buf, "out"));
    child.stderr.on("data", (buf: Buffer) => feed(buf, "err"));
    child.on("error", (err) => reject(new Error(`yt-dlp failed to start: ${err.message}`)));
    child.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(explainYtError(stderr || stdout)));
    });
  });
}

const SHARED_ARGS = [
  "--no-check-certificates",
  "--socket-timeout",
  "20",
  "--retries",
  "5",
  "--no-playlist",
  "--newline",
  "--restrict-filenames",
];

export async function downloadYouTube(url: string, onProgress: (job: Partial<YoutubeJob>) => void) {
  const href = resolveVideoUrl(url);
  if (!isVideoUrl(href)) throw new Error("Paste a YouTube or video URL");
  onProgress({ message: "Preparing downloader…", progress: 0.02 });
  const bin = await ensureYtDlp((ratio) => {
    onProgress({ message: "Installing yt-dlp…", progress: 0.02 + ratio * 0.08 });
  });
  const stamp = Date.now().toString(36);
  const outTpl = path.join(MEDIA_DIR, `yt-${stamp}-%(title).80B.%(ext)s`);
  onProgress({ message: "Fetching video…", progress: 0.1 });
  const baseArgs = [
    ...SHARED_ARGS,
    // Prefer android/ios clients first — web clients often hit YouTube bot/sign-in walls.
    "--extractor-args",
    "youtube:player_client=android,ios,tv,web",
    "--js-runtimes",
    `node:${process.execPath}`,
    "--merge-output-format",
    "mp4",
    "-S",
    "res:1080",
    "-f",
    "bv*+ba/b",
    "--print",
    "after_move:%(title)s",
    "--print",
    "after_move:filepath",
    "-o",
    outTpl,
    href,
  ];
  const onLine = (line: string) => {
    const pct = parsePercent(line);
    if (pct != null) {
      onProgress({ message: `Downloading ${Math.round(pct * 100)}%`, progress: 0.12 + pct * 0.78 });
    } else if (/\[Merger\]|Merging formats/i.test(line)) {
      onProgress({ message: "Merging video and audio", progress: 0.92 });
    } else if (/\[youtube\]|Downloading webpage|Downloading .* player/i.test(line)) {
      onProgress({ message: "Talking to YouTube…", progress: Math.max(0.12, 0.14) });
    }
  };

  let stdout = "";
  try {
    ({ stdout } = await runYtDlp(bin, baseArgs, onLine));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Retry once with browser cookies when YouTube demands a signed-in session.
    if (!/sign-in|bot check|cookies/i.test(msg)) throw err;
    onProgress({ message: "Retrying with browser cookies…", progress: 0.12 });
    const browsers = process.platform === "win32" ? ["chrome", "edge", "firefox"] : ["chrome", "firefox", "safari"];
    let recovered = false;
    let lastErr: Error = err instanceof Error ? err : new Error(msg);
    for (const browser of browsers) {
      try {
        ({ stdout } = await runYtDlp(bin, ["--cookies-from-browser", browser, ...baseArgs], onLine));
        recovered = true;
        break;
      } catch (retryErr) {
        lastErr = retryErr instanceof Error ? retryErr : new Error(String(retryErr));
      }
    }
    if (!recovered) throw lastErr;
  }

  const printed = stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const printedPath = [...printed].reverse().find((line) => path.isAbsolute(line) && /\.(mp4|webm|mkv|mov|m4v)$/i.test(line));
  const printedTitle = [...printed].reverse().find((line) => !path.isAbsolute(line) && !/^\[/.test(line));
  let title = printedTitle || "";
  let filePath = printedPath || "";
  if (!filePath) {
    const files = await fs.readdir(MEDIA_DIR);
    const hit = files.find((f) => f.startsWith(`yt-${stamp}`));
    if (!hit) throw new Error("Download finished but the file was not found");
    filePath = path.join(MEDIA_DIR, hit);
  }

  const ext = path.extname(filePath).toLowerCase();
  if (ext !== ".mp4" && ext !== ".webm" && ext !== ".mov" && ext !== ".m4v") {
    const mp4 = filePath.replace(path.extname(filePath), ".mp4");
    const { runCommand } = await import("./ffmpeg.ts");
    await runCommand("ffmpeg", ["-y", "-i", filePath, "-c", "copy", "-movflags", "+faststart", mp4]);
    await fs.rm(filePath, { force: true });
    filePath = mp4;
  }

  const fromFile = path.parse(filePath).name.replace(/^yt-[a-z0-9]+-?/i, "");
  const base = sanitizeFilename(title || fromFile || "YouTube video");
  return { filePath, title: base || path.basename(filePath) };
}

export function startYoutubeJob(url: string) {
  const job: YoutubeJob = {
    id: crypto.randomUUID(),
    url: resolveVideoUrl(url),
    status: "queued",
    progress: 0,
    message: "Queued",
  };
  emit(job);
  return job;
}

export { emit as emitYoutubeJob };
