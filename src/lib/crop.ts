import type { ExportAspect, TrackKeyframe } from "../types";
import { getPreset } from "./dimensions";

export function clamp01(n: number) {
  return Math.min(1, Math.max(0, n));
}

export function cropWindow(
  width: number,
  height: number,
  aspect: ExportAspect,
  reframeX = 0.5,
  reframeY = 0.5,
) {
  const preset = getPreset(aspect);
  if (preset.id === "original") {
    return { x: 0, y: 0, w: width, h: height };
  }
  const panX = clamp01(reframeX);
  const panY = clamp01(reframeY);
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
  if (width / Math.max(height, 1) > preset.ratio) {
    const w = even(height * preset.ratio);
    const x = even((width - w) * panX);
    return { x, y: 0, w, h: even(height) };
  }
  const h = even(width / preset.ratio);
  const y = even((height - h) * panY);
  return { x: 0, y, w: even(width), h };
}

export function interpolateTrack(track: TrackKeyframe[], t: number): TrackKeyframe {
  if (!track.length) return { t: 0, x: 0, y: 0, w: 1, h: 1 };
  if (track.length === 1 || t <= track[0].t) return track[0];
  const last = track.at(-1)!;
  if (t >= last.t) return last;
  let i = 1;
  while (i < track.length && track[i].t < t) i += 1;
  const a = track[i - 1];
  const b = track[i];
  const u = (t - a.t) / Math.max(0.001, b.t - a.t);
  return {
    t,
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    w: a.w + (b.w - a.w) * u,
    h: a.h + (b.h - a.h) * u,
  };
}

export function cropFromTrack(width: number, height: number, track: TrackKeyframe[], t: number) {
  const key = interpolateTrack(track, t);
  return {
    x: key.x * width,
    y: key.y * height,
    w: key.w * width,
    h: key.h * height,
  };
}

export function canPanHorizontally(width: number, height: number, aspect: ExportAspect, cropW?: number) {
  if (cropW != null) return cropW < width - 1;
  const preset = getPreset(aspect);
  if (preset.id === "original") return false;
  return width / Math.max(height, 1) > preset.ratio + 0.01;
}

export function canPanVertically(height: number, cropH?: number) {
  if (cropH != null) return cropH < height - 1;
  return false;
}
