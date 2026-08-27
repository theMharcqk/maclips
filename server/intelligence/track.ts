import { spawn } from "node:child_process";
import { cropPixels, getPreset } from "../dimensions.ts";
import type { ExportAspect, TrackKeyframe } from "../types.ts";

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function clamp01(n: number) {
  return clamp(n, 0, 1);
}

function even(n: number) {
  return Math.max(2, Math.floor(n / 2) * 2);
}

/**
 * Skin detection covering fair → deep tones.
 * Combines expanded YCbCr, RGB Kovac-style, and HSV rules so dark skin isn't dropped.
 */
function isSkin(r: number, g: number, b: number) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

  // Expanded YCbCr — lower Y floor + wider chroma for deep brown / melanated skin.
  const ycbcr =
    y >= 18 &&
    y <= 250 &&
    cb >= 72 &&
    cb <= 148 &&
    cr >= 118 &&
    cr <= 192;

  // RGB: r dominant but allow smaller r-g gaps on darker pixels.
  const rgb =
    r > 30 &&
    g > 12 &&
    b > 6 &&
    r >= g - 2 &&
    r >= b &&
    max - min > 6 &&
    r - g >= 2 &&
    r - b >= 4;

  // HSV: hue near orange/red with any value (incl. dark).
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const v = max / 255;
  const s = max === 0 ? 0 : (max - min) / max;
  let h = 0;
  if (max !== min) {
    if (max === r) h = ((gg - bb) / ((max - min) / 255)) % 6;
    else if (max === g) h = (bb - rr) / ((max - min) / 255) + 2;
    else h = (rr - gg) / ((max - min) / 255) + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const hsv = v >= 0.08 && s >= 0.08 && s <= 0.85 && ((h >= 0 && h <= 55) || h >= 330);

  return ycbcr || rgb || hsv;
}

type RgbFrame = { t: number; rgb: Buffer };

type Subject = {
  t: number;
  cx: number;
  cy: number;
  bw: number;
  bh: number;
  confidence: number;
};

type PixelCrop = { x: number; y: number; w: number; h: number };

function grabClipFrames(opts: {
  input: string;
  start: number;
  duration: number;
  srcW: number;
  srcH: number;
}): Promise<{ frames: RgbFrame[]; w: number; h: number }> {
  const duration = Math.max(0.2, opts.duration);
  const count = Math.min(18, Math.max(10, Math.round(duration * 1.2)));
  const fps = count / duration;
  const w = 224;
  const h = even(Math.max(2, Math.round((opts.srcH / Math.max(opts.srcW, 1)) * w)));
  const frameSize = w * h * 3;

  return new Promise((resolve, reject) => {
    const child = spawn(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-ss",
        opts.start.toFixed(3),
        "-t",
        duration.toFixed(3),
        "-i",
        opts.input,
        "-an",
        "-vf",
        `fps=${fps.toFixed(3)},scale=${w}:${h}`,
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "pipe:1",
      ],
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    const chunks: Buffer[] = [];
    child.stdout.on("data", (c: Buffer) => chunks.push(c));
    child.stderr.on("data", () => undefined);
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error("frame grab failed"));
        return;
      }
      const buf = Buffer.concat(chunks);
      const frames: RgbFrame[] = [];
      const n = Math.floor(buf.length / frameSize);
      for (let i = 0; i < n; i++) {
        frames.push({
          t: (i / Math.max(1, n - 1)) * duration,
          rgb: buf.subarray(i * frameSize, (i + 1) * frameSize),
        });
      }
      resolve({ frames, w, h });
    });
  });
}

function readPx(rgb: Buffer, w: number, x: number, y: number) {
  const i = (y * w + x) * 3;
  return { r: rgb[i], g: rgb[i + 1], b: rgb[i + 2] };
}

/**
 * Find the active speaker. Skin is one cue; motion in the head band is weighted
 * heavily so darker skin / low-light still locks onto the talking person.
 */
function subjectFromFrame(rgb: Buffer, w: number, h: number, prev?: Buffer): Omit<Subject, "t"> {
  const colScore = new Float64Array(w);
  const colMotion = new Float64Array(w);
  const colY = new Float64Array(w);
  const colWeight = new Float64Array(w);
  let total = 0;

  for (let y = 0; y < h; y++) {
    const ny = y / Math.max(1, h - 1);
    const faceBand = Math.exp(-((ny - 0.28) * (ny - 0.28)) / 0.1);
    const lowerPenalty = ny > 0.7 ? 0.2 : ny > 0.52 ? 0.5 : 1;
    for (let x = 0; x < w; x++) {
      const { r, g, b } = readPx(rgb, w, x, y);
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const left = x > 0 ? readPx(rgb, w, x - 1, y) : { r, g, b };
      const up = y > 0 ? readPx(rgb, w, x, y - 1) : { r, g, b };
      const leftLum = 0.2126 * left.r + 0.7152 * left.g + 0.0722 * left.b;
      const upLum = 0.2126 * up.r + 0.7152 * up.g + 0.0722 * up.b;
      const edge = Math.abs(lum - leftLum) + Math.abs(lum - upLum);
      let motion = 0;
      if (prev) {
        const p = readPx(prev, w, x, y);
        motion = (Math.abs(r - p.r) + Math.abs(g - p.g) + Math.abs(b - p.b)) / 3;
      }
      const skin = isSkin(r, g, b) ? 1 : 0;
      // Motion alone can carry detection when skin chroma is weak (deep tones / stage light).
      const score =
        (skin * 9 +
          motion * (0.35 + skin * 0.4) +
          edge * 0.045 +
          (lum > 18 && lum < 220 ? lum * 0.01 : 0)) *
        faceBand *
        lowerPenalty;
      if (score < 0.7) continue;
      colScore[x] += score;
      colMotion[x] += motion * faceBand;
      colY[x] += score * y;
      colWeight[x] += score;
      total += score;
    }
  }

  if (total < 8) {
    return { cx: 0.5, cy: 0.3, bw: 0.4, bh: 0.55, confidence: 0 };
  }

  const smooth = new Float64Array(w);
  const smoothMotion = new Float64Array(w);
  for (let x = 0; x < w; x++) {
    const l = Math.max(0, x - 2);
    const r = Math.min(w - 1, x + 2);
    let s = 0;
    let m = 0;
    let n = 0;
    for (let i = l; i <= r; i++) {
      s += colScore[i];
      m += colMotion[i];
      n += 1;
    }
    smooth[x] = s / n;
    smoothMotion[x] = m / n;
  }

  // Prefer the column where motion * score peaks (active speaker, not static bystander).
  let peakX = 0;
  let peakVal = -1;
  for (let x = 0; x < w; x++) {
    const val = smooth[x] * (1 + smoothMotion[x] * 0.08);
    if (val > peakVal) {
      peakVal = val;
      peakX = x;
    }
  }

  const floor = peakVal * 0.38;
  let left = peakX;
  let right = peakX;
  while (left > 0 && smooth[left - 1] * (1 + smoothMotion[left - 1] * 0.08) >= floor) left -= 1;
  while (right < w - 1 && smooth[right + 1] * (1 + smoothMotion[right + 1] * 0.08) >= floor) right += 1;

  let mass = 0;
  let mx = 0;
  let my = 0;
  let mxx = 0;
  let myy = 0;
  for (let x = left; x <= right; x++) {
    const s = colWeight[x];
    if (s <= 0) continue;
    const yMean = colY[x] / s;
    mass += s;
    mx += s * x;
    my += s * yMean;
    mxx += s * x * x;
    myy += s * yMean * yMean;
  }

  if (mass < 6) {
    return { cx: 0.5, cy: 0.3, bw: 0.4, bh: 0.55, confidence: 0 };
  }

  const meanX = mx / mass;
  const meanY = my / mass;
  const varX = Math.max(0, mxx / mass - meanX * meanX);
  const varY = Math.max(0, myy / mass - meanY * meanY);
  const stdX = Math.sqrt(varX) / w;
  const stdY = Math.sqrt(varY) / h;
  const faceY = clamp01(meanY / h - 0.06);

  return {
    cx: clamp01(meanX / w),
    cy: faceY,
    bw: clamp(Math.max((right - left + 1) / w, stdX * 2.2) + 0.1, 0.2, 0.55),
    bh: clamp(stdY * 2.6 + 0.3, 0.35, 0.7),
    confidence: clamp(total / (w * h * 0.06), 0.05, 1),
  };
}

function smoothSubjects(raw: Subject[]): Subject[] {
  if (raw.length <= 1) return raw;
  const out: Subject[] = [];
  let cx = raw[0].cx;
  let cy = raw[0].cy;
  let bw = raw[0].bw;
  let bh = raw[0].bh;
  for (let i = 0; i < raw.length; i++) {
    const s = raw[i];
    if (i === 0) {
      out.push(s);
      continue;
    }
    const jump = Math.hypot(s.cx - cx, s.cy - cy);
    const trust = s.confidence >= 0.15 && jump < 0.32 ? 0.5 : 0.1;
    cx = cx * (1 - trust) + s.cx * trust;
    cy = cy * (1 - trust) + s.cy * trust;
    bw = bw * (1 - trust) + s.bw * trust;
    bh = bh * (1 - trust) + s.bh * trust;
    out.push({ t: s.t, cx, cy, bw, bh, confidence: s.confidence });
  }
  return out;
}

/**
 * Aspect-correct crop locked inside the source frame.
 * Landscape→vertical uses a full-height strip (pan X only) so we never crop past top/bottom.
 */
function frameSubject(subject: Subject, srcW: number, srcH: number, ratio: number): PixelCrop {
  const sourceWider = srcW / Math.max(srcH, 1) > ratio;

  if (sourceWider) {
    // Full-height vertical (or portrait) window — industry default for Shorts from landscape.
    let h = even(srcH);
    let w = even(h * ratio);
    if (w > srcW) {
      w = even(srcW);
      h = even(w / ratio);
    }
    // Keep speaker horizontally centered; never leave the frame.
    let x = subject.cx * srcW - w / 2;
    let y = Math.max(0, (srcH - h) / 2);
    x = clamp(x, 0, srcW - w);
    y = clamp(y, 0, srcH - h);
    return { x: even(x), y: even(y), w: even(w), h: even(h) };
  }

  // Source taller than target: full-width strip, pan Y only.
  let w = even(srcW);
  let h = even(w / ratio);
  if (h > srcH) {
    h = even(srcH);
    w = even(h * ratio);
  }
  let x = Math.max(0, (srcW - w) / 2);
  // Face near upper third of the window.
  let y = subject.cy * srcH - h * 0.32;
  x = clamp(x, 0, srcW - w);
  y = clamp(y, 0, srcH - h);
  return { x: even(x), y: even(y), w: even(w), h: even(h) };
}

function subjectInsideCrop(crop: PixelCrop, subject: Subject, srcW: number, srcH: number) {
  const faceX = subject.cx * srcW;
  const faceY = subject.cy * srcH;
  const marginX = crop.w * 0.3;
  const marginYTop = crop.h * 0.12;
  const marginYBot = crop.h * 0.5;
  return (
    faceX >= crop.x + marginX &&
    faceX <= crop.x + crop.w - marginX &&
    faceY >= crop.y + marginYTop &&
    faceY <= crop.y + crop.h - marginYBot
  );
}

function approach(cur: PixelCrop, desired: PixelCrop, dt: number, srcW: number, srcH: number): PixelCrop {
  const maxShift = Math.max(48, 0.85 * Math.max(srcW, srcH) * dt);
  const maxSize = Math.max(20, 0.45 * Math.max(srcW, srcH) * dt);
  const lerp = (a: number, b: number, cap: number) => a + clamp(b - a, -cap, cap);
  return {
    x: lerp(cur.x, desired.x, maxShift),
    y: lerp(cur.y, desired.y, maxShift),
    w: lerp(cur.w, desired.w, maxSize),
    h: lerp(cur.h, desired.h, maxSize),
  };
}

/** Guarantee crop rectangle stays fully inside the source and matches aspect. */
function finalizeCrop(crop: PixelCrop, srcW: number, srcH: number, ratio: number): PixelCrop {
  let w = even(clamp(crop.w, 2, srcW));
  let h = even(w / Math.max(ratio, 0.01));
  if (h > srcH) {
    h = even(srcH);
    w = even(h * ratio);
  }
  if (w > srcW) {
    w = even(srcW);
    h = even(w / ratio);
  }
  w = even(clamp(w, 2, srcW));
  h = even(clamp(h, 2, srcH));
  // Re-fit aspect if clamping broke it, preferring to stay inside the frame.
  if (Math.abs(w / Math.max(h, 1) - ratio) > 0.02) {
    if (srcW / Math.max(srcH, 1) > ratio) {
      h = even(Math.min(srcH, h));
      w = even(Math.min(srcW, h * ratio));
      h = even(Math.min(srcH, w / ratio));
    } else {
      w = even(Math.min(srcW, w));
      h = even(Math.min(srcH, w / ratio));
      w = even(Math.min(srcW, h * ratio));
    }
  }
  const x = even(clamp(crop.x, 0, Math.max(0, srcW - w)));
  const y = even(clamp(crop.y, 0, Math.max(0, srcH - h)));
  // Final hard assert: never extend past the frame.
  return {
    x,
    y,
    w: even(Math.min(w, srcW - x)),
    h: even(Math.min(h, srcH - y)),
  };
}

function toKeyframe(crop: PixelCrop, t: number, srcW: number, srcH: number): TrackKeyframe {
  const w = Math.min(crop.w, srcW - crop.x);
  const h = Math.min(crop.h, srcH - crop.y);
  return {
    t,
    x: clamp01(crop.x / srcW),
    y: clamp01(crop.y / srcH),
    w: clamp(w / srcW, 0.08, 1 - crop.x / srcW),
    h: clamp(h / srcH, 0.08, 1 - crop.y / srcH),
  };
}

function panFromCrop(crop: PixelCrop, srcW: number, srcH: number) {
  const slackX = Math.max(1, srcW - crop.w);
  const slackY = Math.max(1, srcH - crop.h);
  return {
    reframeX: clamp01(crop.x / slackX),
    reframeY: clamp01(crop.y / slackY),
  };
}

function simplify(keys: TrackKeyframe[]) {
  if (keys.length <= 3) return keys;
  const out: TrackKeyframe[] = [keys[0]];
  for (let i = 1; i < keys.length - 1; i++) {
    const prev = out.at(-1)!;
    const cur = keys[i];
    const next = keys[i + 1];
    const dt = cur.t - prev.t;
    const moved =
      Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y) + Math.abs(cur.w - prev.w) + Math.abs(cur.h - prev.h);
    const accel =
      Math.abs(next.x - cur.x - (cur.x - prev.x)) + Math.abs(next.y - cur.y - (cur.y - prev.y));
    if (dt > 0.65 || moved > 0.01 || accel > 0.008) out.push(cur);
  }
  out.push(keys.at(-1)!);
  return out;
}

function staticTrack(
  srcW: number,
  srcH: number,
  ratio: number,
  reframeX: number,
  reframeY: number,
): { reframeX: number; reframeY: number; track: TrackKeyframe[] } {
  const crop = cropPixels(srcW, srcH, ratio, reframeX, reframeY);
  return {
    reframeX,
    reframeY,
    track: [toKeyframe(crop, 0, srcW, srcH)],
  };
}

export async function trackClip(opts: {
  input: string;
  start: number;
  end: number;
  width: number;
  height: number;
  aspect: ExportAspect;
  autoFrame?: boolean;
  reframeX?: number;
  reframeY?: number;
}): Promise<{ reframeX: number; reframeY: number; track: TrackKeyframe[] }> {
  const preset = getPreset(opts.aspect);
  const reframeX = opts.reframeX ?? 0.5;
  const reframeY = opts.reframeY ?? 0.5;
  if (preset.id === "original" || opts.autoFrame === false) {
    return staticTrack(opts.width, opts.height, preset.ratio || opts.width / Math.max(opts.height, 1), reframeX, reframeY);
  }

  const duration = Math.max(0.2, opts.end - opts.start);
  const ratio = preset.ratio;
  try {
    const grabbed = await grabClipFrames({
      input: opts.input,
      start: opts.start,
      duration,
      srcW: opts.width,
      srcH: opts.height,
    });
    const raw: Subject[] = [];
    for (let i = 0; i < grabbed.frames.length; i++) {
      const prev = grabbed.frames[i - 1]?.rgb;
      const hit = subjectFromFrame(grabbed.frames[i].rgb, grabbed.w, grabbed.h, prev);
      raw.push({ t: grabbed.frames[i].t, ...hit });
    }
    if (!raw.length) return staticTrack(opts.width, opts.height, ratio, reframeX, reframeY);

    const subjects = smoothSubjects(raw);
    const desired = subjects.map((s) => frameSubject(s, opts.width, opts.height, ratio));
    let cur = finalizeCrop(desired[0], opts.width, opts.height, ratio);
    const crops: { t: number; crop: PixelCrop }[] = [{ t: subjects[0].t, crop: cur }];
    for (let i = 1; i < subjects.length; i++) {
      const dt = Math.max(0.05, subjects[i].t - subjects[i - 1].t);
      const comfortable = subjectInsideCrop(cur, subjects[i], opts.width, opts.height);
      const target = comfortable
        ? {
            x: cur.x * 0.55 + desired[i].x * 0.45,
            y: cur.y * 0.55 + desired[i].y * 0.45,
            w: desired[i].w,
            h: desired[i].h,
          }
        : desired[i];
      cur = finalizeCrop(approach(cur, target, dt, opts.width, opts.height), opts.width, opts.height, ratio);
      crops.push({ t: subjects[i].t, crop: cur });
    }

    const track = simplify(crops.map((c) => toKeyframe(c.crop, c.t, opts.width, opts.height)));
    const mid = crops[Math.floor(crops.length / 2)]?.crop ?? cur;
    const pan = panFromCrop(mid, opts.width, opts.height);
    return { reframeX: pan.reframeX, reframeY: pan.reframeY, track };
  } catch {
    return staticTrack(opts.width, opts.height, ratio, reframeX, reframeY);
  }
}

export async function trackReframe(opts: {
  input: string;
  start: number;
  end: number;
  width: number;
  height: number;
  ratio?: number;
  aspect?: ExportAspect;
}) {
  const aspect = opts.aspect ?? (opts.ratio && opts.ratio < 1 ? "vertical" : "landscape");
  const framed = await trackClip({ ...opts, aspect, autoFrame: true });
  return framed.reframeX;
}
