import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { Project, Source } from "./types.ts";
import { LIBRARY_FILE, PROJECTS_DIR, cacheDirFor } from "./paths.ts";

export async function loadLibrary(): Promise<Source[]> {
  try {
    const raw = await fsp.readFile(LIBRARY_FILE, "utf8");
    return JSON.parse(raw) as Source[];
  } catch {
    return [];
  }
}

export async function saveLibrary(sources: Source[]) {
  await fsp.writeFile(LIBRARY_FILE, JSON.stringify(sources, null, 2), "utf8");
}

export async function upsertSource(source: Source) {
  const sources = await loadLibrary();
  const idx = sources.findIndex((s) => s.id === source.id);
  if (idx >= 0) sources[idx] = source;
  else sources.unshift(source);
  await saveLibrary(sources);
  return source;
}

export async function removeSource(id: string) {
  const sources = await loadLibrary();
  const next = sources.filter((s) => s.id !== id);
  await saveLibrary(next);
  await fsp.rm(cacheDirFor(id), { recursive: true, force: true });
  await fsp.rm(path.join(PROJECTS_DIR, `${id}.json`), { force: true });
}

export async function getSource(id: string) {
  const sources = await loadLibrary();
  return sources.find((s) => s.id === id) ?? null;
}

function emptyProject(sourceId: string): Project {
  return {
    sourceId,
    clips: [],
    markers: [],
    inPoint: null,
    outPoint: null,
    reframeX: 0.5,
    reframeY: 0.5,
    updatedAt: new Date().toISOString(),
  };
}

function normalizeProject(project: Project, sourceId: string): Project {
  return {
    ...emptyProject(sourceId),
    ...project,
    sourceId,
    clips: (project.clips ?? []).map((clip) => ({
      ...clip,
      origin: clip.origin ?? "manual",
    })),
    markers: project.markers ?? [],
    reframeX: typeof project.reframeX === "number" ? project.reframeX : 0.5,
    reframeY: typeof project.reframeY === "number" ? project.reframeY : 0.5,
  };
}

export async function loadProject(sourceId: string): Promise<Project> {
  const file = path.join(PROJECTS_DIR, `${sourceId}.json`);
  try {
    const raw = await fsp.readFile(file, "utf8");
    return normalizeProject(JSON.parse(raw) as Project, sourceId);
  } catch {
    return emptyProject(sourceId);
  }
}

export async function saveProject(project: Project) {
  project.updatedAt = new Date().toISOString();
  const file = path.join(PROJECTS_DIR, `${project.sourceId}.json`);
  await fsp.writeFile(file, JSON.stringify(project, null, 2), "utf8");
  return project;
}

export function streamFile(filePath: string, reqRange?: string) {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  if (!reqRange) {
    return { start: 0, end: total - 1, total, stream: fs.createReadStream(filePath) };
  }
  const match = /bytes=(\d*)-(\d*)/.exec(reqRange);
  const start = match?.[1] ? Number(match[1]) : 0;
  const end = match?.[2] ? Number(match[2]) : total - 1;
  return {
    start,
    end,
    total,
    stream: fs.createReadStream(filePath, { start, end }),
  };
}
