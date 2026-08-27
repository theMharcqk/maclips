export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function pad(n: number, width = 2) {
  return String(Math.floor(n)).padStart(width, "0");
}

export function formatTimecode(seconds: number, withMs = true) {
  const s = Math.max(0, seconds || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const ms = Math.floor((s % 1) * 1000);
  const core = `${pad(h)}:${pad(m)}:${pad(sec)}`;
  return withMs ? `${core}.${pad(ms, 3)}` : core;
}

export function formatDuration(seconds: number) {
  const s = Math.max(0, seconds || 0);
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)}s`;
  const m = Math.floor(s / 60);
  const rem = Math.round(s % 60);
  if (m < 60) return `${m}m ${pad(rem)}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${pad(m % 60)}m`;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function youtubeKind(duration: number) {
  if (duration <= 0) return null;
  if (duration <= 3) return "Too short to feel like a beat";
  if (duration < 15) return "Punchy Shorts hook";
  if (duration <= 60) return "YouTube Shorts length";
  if (duration <= 180) return "Tight highlight";
  if (duration <= 720) return "Solid standalone video";
  if (duration <= 1200) return "Long-form segment";
  return "Full-chapter length";
}

export function frameStep(time: number, fps: number, dir: 1 | -1) {
  const f = fps > 1 ? fps : 30;
  return Math.max(0, time + dir / f);
}
