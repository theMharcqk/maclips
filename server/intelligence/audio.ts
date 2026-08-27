import fs from "node:fs/promises";
import path from "node:path";
import { runCommand } from "../ffmpeg.ts";
import { audioPathFor } from "./engines.ts";

export type AudioAnalysis = {
  wavPath: string;
  sampleRate: number;
  rms: number[];
  hop: number;
  silences: { start: number; end: number }[];
};

export async function extractAudio(sourcePath: string, sourceId: string): Promise<string> {
  const wavPath = audioPathFor(sourceId);
  await fs.mkdir(path.dirname(wavPath), { recursive: true });
  try {
    const [wavStat, srcStat] = await Promise.all([fs.stat(wavPath), fs.stat(sourcePath)]);
    // Reuse cached mono 16 kHz WAV when it still matches the source.
    if (wavStat.size > 1024 && wavStat.mtimeMs >= srcStat.mtimeMs) {
      return wavPath;
    }
  } catch {
    // missing cache — extract below
  }
  await runCommand("ffmpeg", [
    "-y",
    "-nostdin",
    "-i",
    sourcePath,
    "-vn",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-c:a",
    "pcm_s16le",
    wavPath,
  ]);
  return wavPath;
}

export async function decodeWavMono(wavPath: string) {
  const buf = await fs.readFile(wavPath);
  let offset = 12;
  let sampleRate = 16000;
  let dataStart = 44;
  let dataBytes = Math.max(0, buf.length - 44);
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === "fmt ") sampleRate = buf.readUInt32LE(offset + 12);
    if (id === "data") {
      dataStart = offset + 8;
      dataBytes = size;
      break;
    }
    offset += 8 + size + (size % 2);
  }
  const count = Math.floor(dataBytes / 2);
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    samples[i] = buf.readInt16LE(dataStart + i * 2) / 32768;
  }
  return { wavPath, sampleRate, samples };
}

export async function analyzeWav(wavPath: string): Promise<AudioAnalysis> {
  const { samples, sampleRate, wavPath: file } = await decodeWavMono(wavPath);
  const hop = 0.25;
  const window = Math.floor(sampleRate * hop);
  const rms: number[] = [];
  for (let i = 0; i < samples.length; i += window) {
    let acc = 0;
    const end = Math.min(samples.length, i + window);
    for (let s = i; s < end; s++) acc += samples[s] * samples[s];
    rms.push(Math.sqrt(acc / Math.max(1, end - i)));
  }

  const sorted = [...rms].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length * 0.5)] || 0.01;
  const silenceAt = Math.max(0.008, median * 0.35);
  const silences: { start: number; end: number }[] = [];
  let silentStart: number | null = null;
  for (let i = 0; i < rms.length; i++) {
    const t = i * hop;
    if (rms[i] < silenceAt) {
      if (silentStart == null) silentStart = t;
    } else if (silentStart != null) {
      if (t - silentStart >= 0.35) silences.push({ start: silentStart, end: t });
      silentStart = null;
    }
  }
  if (silentStart != null) silences.push({ start: silentStart, end: rms.length * hop });

  return { wavPath: file, sampleRate, rms, hop, silences };
}

export function energyAt(analysis: AudioAnalysis, start: number, end: number) {
  const a = Math.max(0, Math.floor(start / analysis.hop));
  const b = Math.min(analysis.rms.length, Math.ceil(end / analysis.hop));
  if (b <= a) return 0;
  let sum = 0;
  for (let i = a; i < b; i++) sum += analysis.rms[i];
  return sum / (b - a);
}

export function medianEnergy(analysis: AudioAnalysis) {
  const sorted = [...analysis.rms].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * 0.5)] || 0.01;
}
