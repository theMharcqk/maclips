const YT_RE =
  /(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?[^.\s]*v=|shorts\/|live\/|embed\/|clip\/)|youtu\.be\/)[^\s]+/i;
const HTTP_RE = /https?:\/\/[^\s]+/i;
const YT_ID_RE = /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i;

export function extractYoutubeId(raw: string) {
  const clean = raw.replace(/^["'“”‘’`<(\[]+|["'“”‘’`>)\]]+$/g, "").trim();
  return clean.match(YT_ID_RE)?.[1] ?? clean.match(/[?&]v=([A-Za-z0-9_-]{11})/)?.[1] ?? null;
}

export function normalizeVideoUrl(raw: string) {
  const text = raw
    .trim()
    .replace(/^["'“”‘’`<(\[]+|["'“”‘’`>)\]]+$/g, "")
    .replace(/[),.;]+$/, "")
    .trim();
  if (!text) return "";
  const id = extractYoutubeId(text);
  if (id) return `https://www.youtube.com/watch?v=${id}`;
  if (/^https?:\/\//i.test(text)) return text;
  return `https://${text}`;
}

export function extractYouTubeUrl(text: string): { url: string | null; rest: string } {
  const clean = text.trim();
  const yt = clean.match(YT_RE);
  const match = yt ?? clean.match(HTTP_RE);
  if (!match) return { url: null, rest: clean.replace(/^["'“”‘’`\s]+|["'“”‘’`\s]+$/g, "").trim() };
  const rawUrl = match[0];
  const url = normalizeVideoUrl(rawUrl);
  const before = clean.slice(0, match.index);
  const after = clean.slice((match.index ?? 0) + rawUrl.length);
  const rest = `${before} ${after}`
    .replace(/^["'“”‘’`\s]+|["'“”‘’`\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return { url, rest };
}

export function isYouTubeUrl(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return Boolean(trimmed.match(YT_RE)) && !extractYouTubeUrl(trimmed).rest;
}

export function isVideoUrl(text: string) {
  try {
    const href = new URL(normalizeVideoUrl(text));
    return href.protocol === "http:" || href.protocol === "https:";
  } catch {
    return false;
  }
}
