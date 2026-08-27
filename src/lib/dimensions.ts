import type { ExportAspect, ExportPixels } from "../types";

export type OutputPreset = {
  id: ExportAspect;
  label: string;
  name: string;
  size: string;
  width: number;
  height: number;
  ratio: number;
};

export const OUTPUT_PRESETS: OutputPreset[] = [
  { id: "vertical", label: "9:16", name: "Shorts", size: "1080×1920", width: 1080, height: 1920, ratio: 9 / 16 },
  { id: "landscape", label: "16:9", name: "YouTube", size: "1920×1080", width: 1920, height: 1080, ratio: 16 / 9 },
  { id: "square", label: "1:1", name: "Square", size: "1080×1080", width: 1080, height: 1080, ratio: 1 },
  { id: "portrait", label: "4:5", name: "Portrait", size: "1080×1350", width: 1080, height: 1350, ratio: 4 / 5 },
  { id: "original", label: "Src", name: "Original", size: "Native", width: 0, height: 0, ratio: 0 },
];

export const PIXEL_OPTIONS: ExportPixels[] = [720, 1080, 1440, 2160];
export const CLIP_LENGTHS = [15, 20, 30, 45, 60] as const;
export type ClipLength = (typeof CLIP_LENGTHS)[number];

export function parseAspect(raw: unknown): ExportAspect {
  const hit = OUTPUT_PRESETS.find((p) => p.id === raw);
  return hit?.id ?? "vertical";
}

export function parsePixels(raw: unknown): ExportPixels {
  const n = Number(raw);
  return PIXEL_OPTIONS.includes(n as ExportPixels) ? (n as ExportPixels) : 1080;
}

export function parseClipLength(raw: unknown): ClipLength {
  const n = Number(raw);
  return CLIP_LENGTHS.includes(n as ClipLength) ? (n as ClipLength) : 20;
}

export function getPreset(aspect: ExportAspect) {
  return OUTPUT_PRESETS.find((p) => p.id === aspect) ?? OUTPUT_PRESETS[0];
}

export function pixelLabel(pixels: ExportPixels) {
  return pixels === 2160 ? "4K" : `${pixels}p`;
}

function even(n: number) {
  return Math.max(2, Math.floor(n / 2) * 2);
}

export function outputSize(
  aspect: ExportAspect,
  pixels: ExportPixels,
  sourceWidth = 0,
  sourceHeight = 0,
) {
  const p = pixels;
  switch (aspect) {
    case "vertical":
      return { width: even(p), height: even((p * 16) / 9) };
    case "landscape":
      return { width: even((p * 16) / 9), height: even(p) };
    case "square":
      return { width: even(p), height: even(p) };
    case "portrait":
      return { width: even(p), height: even((p * 5) / 4) };
    case "original": {
      if (!sourceWidth || !sourceHeight) return { width: even(p), height: even(p) };
      const ratio = sourceWidth / sourceHeight;
      if (ratio >= 1) return { width: even(p * ratio), height: even(p) };
      return { width: even(p), height: even(p / ratio) };
    }
  }
}

export function formatOutputSize(
  aspect: ExportAspect,
  pixels: ExportPixels = 1080,
  sourceWidth = 0,
  sourceHeight = 0,
) {
  const size = outputSize(aspect, pixels, sourceWidth, sourceHeight);
  const preset = getPreset(aspect);
  return `${size.width}×${size.height} ${preset.label}`;
}
