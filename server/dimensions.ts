import type { ExportAspect, ExportPixels, TrackKeyframe } from "./types.ts";

export type OutputPreset = {
  id: ExportAspect;
  label: string;
  width: number;
  height: number;
  ratio: number;
};

export const OUTPUT_PRESETS: OutputPreset[] = [
  { id: "vertical", label: "9:16", width: 1080, height: 1920, ratio: 9 / 16 },
  { id: "landscape", label: "16:9", width: 1920, height: 1080, ratio: 16 / 9 },
  { id: "square", label: "1:1", width: 1080, height: 1080, ratio: 1 },
  { id: "portrait", label: "4:5", width: 1080, height: 1350, ratio: 4 / 5 },
  { id: "original", label: "original", width: 0, height: 0, ratio: 0 },
];

export const PIXEL_OPTIONS: ExportPixels[] = [720, 1080, 1440, 2160];

export function parseAspect(raw: unknown): ExportAspect {
  const hit = OUTPUT_PRESETS.find((p) => p.id === raw);
  return hit?.id ?? "vertical";
}

export function parsePixels(raw: unknown): ExportPixels {
  const n = Number(raw);
  return PIXEL_OPTIONS.includes(n as ExportPixels) ? (n as ExportPixels) : 1080;
}

export function getPreset(aspect: ExportAspect) {
  return OUTPUT_PRESETS.find((p) => p.id === aspect) ?? OUTPUT_PRESETS[0];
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

export function cropPixels(width: number, height: number, ratio: number, reframeX = 0.5, reframeY = 0.5) {
  const panX = Math.min(1, Math.max(0, reframeX));
  const panY = Math.min(1, Math.max(0, reframeY));
  if (width / Math.max(height, 1) > ratio) {
    const w = even(height * ratio);
    const x = even((width - w) * panX);
    return { x: Math.max(0, Math.min(x, width - w)), y: 0, w, h: even(height) };
  }
  const h = even(width / Math.max(ratio, 0.01));
  const y = even((height - h) * panY);
  return { x: 0, y: Math.max(0, Math.min(y, height - h)), w: even(width), h };
}

function fmt(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(3);
}

function piecewise(keys: { t: number; v: number }[]) {
  if (!keys.length) return "0";
  if (keys.length === 1) return fmt(keys[0].v);
  let expr = fmt(keys.at(-1)!.v);
  for (let i = keys.length - 2; i >= 0; i--) {
    const a = keys[i];
    const b = keys[i + 1];
    const dt = Math.max(0.001, b.t - a.t);
    expr = `if(lt(t\\,${fmt(b.t)})\\,${fmt(a.v)}+(${fmt(b.v)}-${fmt(a.v)})*(t-${fmt(a.t)})/${fmt(dt)}\\,${expr})`;
  }
  return `floor((${expr})/2)*2`;
}

export function dimensionFilter(
  width: number,
  height: number,
  aspect: ExportAspect,
  reframeX: number,
  pixels: ExportPixels = 1080,
  reframeY = 0.5,
  track?: TrackKeyframe[] | null,
) {
  const size = outputSize(aspect, pixels, width, height);
  const preset = getPreset(aspect);
  if (preset.id === "original") {
    if (size.width === even(width) && size.height === even(height)) return null;
    return `scale=${size.width}:${size.height}:flags=bicubic,setsar=1`;
  }
  const staticCrop = cropPixels(width, height, preset.ratio, reframeX, reframeY);
  const keys = (track ?? [])
    .filter((k) => Number.isFinite(k.t))
    .map((k) => ({
      t: Math.max(0, k.t),
      x: even(Math.min(width - 2, Math.max(0, k.x * width))),
      y: even(Math.min(height - 2, Math.max(0, k.y * height))),
      w: even(Math.min(width, Math.max(2, k.w * width))),
      h: even(Math.min(height, Math.max(2, k.h * height))),
    }));
  // Clamp each key so FFmpeg never samples outside the source frame while interpolating.
  const safe = keys.map((k) => {
    const w = even(Math.min(width, Math.max(2, k.w)));
    const h = even(Math.min(height, Math.max(2, k.h)));
    const x = even(Math.max(0, Math.min(k.x, width - w)));
    const y = even(Math.max(0, Math.min(k.y, height - h)));
    return { t: k.t, x, y, w: Math.min(w, width - x), h: Math.min(h, height - y) };
  });
  const moving = safe.length >= 2 && safe.some((k) => k.x !== safe[0].x || k.y !== safe[0].y || k.w !== safe[0].w || k.h !== safe[0].h);
  if (moving) {
    const wExpr = piecewise(safe.map((k) => ({ t: k.t, v: k.w })));
    const hExpr = piecewise(safe.map((k) => ({ t: k.t, v: k.h })));
    const xRaw = piecewise(safe.map((k) => ({ t: k.t, v: k.x })));
    const yRaw = piecewise(safe.map((k) => ({ t: k.t, v: k.y })));
    // Clamp pan so interpolated x/y never push the crop past the source edges.
    const xExpr = `min(max(0\\,${xRaw})\\,iw-w)`;
    const yExpr = `min(max(0\\,${yRaw})\\,ih-h)`;
    return `crop=${wExpr}:${hExpr}:${xExpr}:${yExpr},scale=${size.width}:${size.height}:flags=bicubic,setsar=1`;
  }
  const crop = safe.length === 1 ? safe[0] : staticCrop;
  const w = Math.min(width, crop.w);
  const h = Math.min(height, crop.h);
  const x = Math.max(0, Math.min(crop.x, width - w));
  const y = Math.max(0, Math.min(crop.y, height - h));
  return `crop=${w}:${h}:${x}:${y},scale=${size.width}:${size.height}:flags=bicubic,setsar=1`;
}
