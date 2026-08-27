import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const ROOT_DIR = root;
export const DATA_DIR = path.join(root, "data");
export const MEDIA_DIR = path.join(DATA_DIR, "media");
export const EXPORTS_DIR = path.join(DATA_DIR, "exports");
export const CACHE_DIR = path.join(DATA_DIR, "cache");
export const PROJECTS_DIR = path.join(DATA_DIR, "projects");
export const BIN_DIR = path.join(DATA_DIR, "bin");
export const LIBRARY_FILE = path.join(DATA_DIR, "library.json");

export async function ensureDirs() {
  await Promise.all(
    [DATA_DIR, MEDIA_DIR, EXPORTS_DIR, CACHE_DIR, PROJECTS_DIR, BIN_DIR].map((dir) =>
      fs.mkdir(dir, { recursive: true }),
    ),
  );
}

export function cacheDirFor(sourceId: string) {
  return path.join(CACHE_DIR, sourceId);
}

export function thumbsDirFor(sourceId: string) {
  return path.join(cacheDirFor(sourceId), "thumbs");
}

export function waveformPathFor(sourceId: string) {
  return path.join(cacheDirFor(sourceId), "waveform.png");
}

export function sanitizeFilename(name: string) {
  const trimmed = name.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").replace(/\s+/g, " ");
  return trimmed.slice(0, 80) || "clip";
}
