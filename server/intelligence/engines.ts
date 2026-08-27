import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { cacheDirFor } from "../paths.ts";
import type { Engines } from "../types.ts";

function isStoreAlias(cmd: string) {
  return /WindowsApps/i.test(cmd);
}

async function resolvePython() {
  const candidates = ["python", "python3"];
  for (const cmd of candidates) {
    const found = await new Promise<string | null>((resolve) => {
      const child = spawn("where", [cmd], { windowsHide: true });
      let out = "";
      child.stdout.on("data", (buf: Buffer) => {
        out += buf.toString();
      });
      child.on("error", () => resolve(null));
      child.on("close", () => {
        const line = out.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
        resolve(line && !isStoreAlias(line) ? line : null);
      });
    });
    if (found) return found;
  }
  return null;
}

async function canRun(cmd: string, args: string[], timeoutMs = 2500) {
  return new Promise<boolean>((resolve) => {
    const child = spawn(cmd, args, { windowsHide: true });
    const timer = setTimeout(() => {
      child.kill();
      resolve(false);
    }, timeoutMs);
    child.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

async function ollamaModel() {
  try {
    const res = await fetch("http://127.0.0.1:11434/api/tags", {
      signal: AbortSignal.timeout(400),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { models?: { name: string }[] };
    const names = data.models?.map((m) => m.name) ?? [];
    const preferred =
      names.find((n) => /llama3\.2|qwen2\.5|mistral|phi|gemma/i.test(n)) ?? names[0] ?? null;
    return preferred;
  } catch {
    return null;
  }
}

async function transformersReady() {
  try {
    await import("onnxruntime-node");
    return true;
  } catch {
    return false;
  }
}

let enginesCache: { at: number; value: Engines } | null = null;
const ENGINES_TTL_MS = 5 * 60 * 1000;

export async function detectEngines(): Promise<Engines> {
  if (enginesCache && Date.now() - enginesCache.at < ENGINES_TTL_MS) {
    return enginesCache.value;
  }
  const python = await resolvePython();
  const [whisperx, model, transformers] = await Promise.all([
    python ? canRun(python, ["-c", "import whisperx"]) : Promise.resolve(false),
    ollamaModel(),
    transformersReady(),
  ]);
  const value: Engines = {
    ffmpeg: true,
    whisperx,
    ollama: Boolean(model),
    ollamaModel: model,
    asr: whisperx ? "whisperx" : transformers ? "transformers" : "none",
  };
  enginesCache = { at: Date.now(), value };
  return value;
}

export function audioPathFor(sourceId: string) {
  return path.join(cacheDirFor(sourceId), "audio.wav");
}

export function transcriptPathFor(sourceId: string) {
  return path.join(cacheDirFor(sourceId), "transcript.json");
}

export async function fileExists(file: string) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}
