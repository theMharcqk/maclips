const YT_RE =
  /(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?[^.\s]*v=|shorts\/|live\/|embed\/|clip\/)|youtu\.be\/)[^\s]+/i;
const HTTP_RE = /https?:\/\/[^\s]+/i;
const YT_ID_RE = /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i;

export function extractYoutubeId(raw: string) {
  return raw.match(YT_ID_RE)?.[1] ?? raw.match(/[?&]v=([A-Za-z0-9_-]{11})/)?.[1] ?? null;
}

export function normalizeVideoUrl(raw: string) {
  const text = raw.trim().replace(/[),.;]+$/, "");
  if (!text) return "";
  const id = extractYoutubeId(text);
  if (id) return `https://www.youtube.com/watch?v=${id}`;
  if (/^https?:\/\//i.test(text)) return text;
  return `https://${text}`;
}

export function extractYouTubeUrl(text: string): { url: string | null; rest: string } {
  const yt = text.match(YT_RE);
  const match = yt ?? text.match(HTTP_RE);
  if (!match) return { url: null, rest: text.trim() };
  const url = normalizeVideoUrl(match[0]);
  const rest = `${text.slice(0, match.index)} ${text.slice((match.index ?? 0) + match[0].length)}`.trim();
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
