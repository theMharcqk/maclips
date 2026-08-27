import type { Clip, Transcript, Word } from "../types.ts";
import { energyAt, medianEnergy, type AudioAnalysis } from "./audio.ts";
import type { IntentKind, PromptSpec } from "./prompt.ts";

type Sentence = {
  text: string;
  start: number;
  end: number;
  words: Word[];
};

const LEXICON: Record<IntentKind, string[]> = {
  funny: [
    "laugh",
    "hilarious",
    "joke",
    "funny",
    "ridiculous",
    "insane",
    "wait",
    "bro",
    "dead",
    "roasting",
    "kidding",
    "seriously",
    "oh my god",
    "no way",
    "what",
  ],
  motivational: [
    "believe",
    "dream",
    "discipline",
    "purpose",
    "never",
    "give up",
    "future",
    "success",
    "hard work",
    "mindset",
    "you can",
    "possible",
    "grind",
    "focus",
    "build",
  ],
  emotional: [
    "cry",
    "tears",
    "love",
    "miss",
    "afraid",
    "heart",
    "sorry",
    "feel",
    "hurt",
    "alone",
    "family",
    "mom",
    "dad",
    "passed",
    "truth",
    "vulnerable",
  ],
  hook: ["secret", "nobody", "stop", "wait", "here's why", "listen", "watch this", "you won't", "if you"],
  educational: [
    "because",
    "that's why",
    "the reason",
    "tip",
    "actually",
    "means",
    "example",
    "remember",
    "first",
    "next",
    "step",
    "how to",
    "here's how",
    "so you",
    "the way",
  ],
  quotable: ["always", "never", "remember", "truth is", "i learned", "the point", "here's the thing"],
  viral: ["wait", "no way", "oh my god", "what", "insane", "unbelievable", "plot twist", "i can't"],
  topic: ["about", "talking", "discuss", "topic", "next", "another", "regarding", "subject", "point", "so"],
  general: ["important", "this", "really", "need", "best"],
};

const TOPIC_STOP = new Set([
  "that",
  "this",
  "with",
  "from",
  "have",
  "just",
  "what",
  "when",
  "your",
  "they",
  "them",
  "then",
  "than",
  "were",
  "been",
  "will",
  "about",
  "really",
  "there",
  "their",
  "would",
  "could",
  "should",
  "because",
  "going",
  "gonna",
  "want",
  "like",
  "know",
  "think",
  "make",
  "come",
  "here",
  "some",
  "more",
  "very",
  "also",
  "into",
  "over",
  "after",
  "before",
  "which",
  "where",
  "while",
  "being",
  "does",
  "dont",
  "didn't",
  "we're",
  "you're",
  "it's",
  "thats",
  "there's",
  "thing",
  "things",
  "kind",
  "sort",
  "yeah",
  "okay",
  "right",
  "well",
  "actually",
  "basically",
  "literally",
]);

function contentTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter((w) => w.length > 3 && !TOPIC_STOP.has(w) && !/^\d+$/.test(w));
}

function jaccard(a: Set<string>, b: Set<string>) {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  const union = a.size + b.size - inter;
  return union ? inter / union : 0;
}

function topicLabel(text: string) {
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const first = new Set(contentTokens(sentences[0] ?? text));
  const counts = new Map<string, number>();
  for (const tok of contentTokens(text)) {
    const boost = first.has(tok) ? 1.5 : 1;
    const adverbPenalty = /ly$/.test(tok) ? 0.4 : 1;
    counts.set(tok, (counts.get(tok) ?? 0) + boost * adverbPenalty);
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
  const words = ranked.slice(0, 3).map(([w]) => w);
  if (!words.length) return titleFrom(text);
  return words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" · ");
}

function scoreByTopics(
  transcript: Transcript,
  spec: PromptSpec,
  audio: AudioAnalysis | null,
  duration: number,
): Omit<Clip, "id" | "createdAt" | "updatedAt">[] {
  const sentences = sentencesFrom(transcript);
  if (!sentences.length) {
    return scoreTranscriptWindows([], spec, audio, duration);
  }

  type Seg = { start: number; end: number; text: string; tokens: Set<string> };
  const segments: Seg[] = [];
  let cur: Seg | null = null;
  let prevTokens = new Set<string>();

  for (const sentence of sentences) {
    const tokens = new Set(contentTokens(sentence.text));
    const durSoFar = cur ? sentence.end - cur.start : 0;
    const similarity = jaccard(prevTokens, tokens);
    const gap = cur ? sentence.start - cur.end : 0;
    const shouldSplit =
      cur &&
      durSoFar >= spec.minDuration &&
      (similarity < 0.12 || gap > 1.4 || durSoFar >= spec.maxDuration * 0.92);

    if (!cur || shouldSplit) {
      if (cur) segments.push(cur);
      cur = {
        start: sentence.start,
        end: sentence.end,
        text: sentence.text,
        tokens: new Set(tokens),
      };
    } else {
      cur.end = sentence.end;
      cur.text = `${cur.text} ${sentence.text}`.trim();
      for (const t of tokens) cur.tokens.add(t);
      if (cur.end - cur.start > spec.maxDuration) {
        segments.push(cur);
        cur = null;
        prevTokens = tokens;
        continue;
      }
    }
    prevTokens = tokens.size ? tokens : prevTokens;
  }
  if (cur) segments.push(cur);

  const med = audio ? medianEnergy(audio) : 0.02;
  const windows: Window[] = [];
  for (const seg of segments) {
    let inPoint = Math.max(0, seg.start - 0.15);
    let outPoint = Math.min(duration, seg.end + 0.25);
    let dur = outPoint - inPoint;
    if (dur < spec.minDuration) {
      const pad = (spec.minDuration - dur) / 2;
      inPoint = Math.max(0, inPoint - pad);
      outPoint = Math.min(duration, outPoint + pad);
      dur = outPoint - inPoint;
    }
    if (dur > spec.maxDuration) {
      outPoint = Math.min(duration, inPoint + spec.maxDuration);
      dur = outPoint - inPoint;
    }
    if (dur < Math.min(spec.minDuration, 4)) continue;

    const energy = audio ? energyAt(audio, inPoint, outPoint) / med : 1;
    const richness = Math.min(4, seg.tokens.size / 4);
    const completeness = Math.min(1.5, dur / Math.max(8, spec.minDuration));
    const score = 2 + richness + Math.min(2, energy) * 0.5 + completeness;
    const label = topicLabel(seg.text);
    windows.push({
      inPoint,
      outPoint,
      text: seg.text,
      score,
      reason: `topic · ${label}`,
      title: label,
    });
  }

  if (!windows.length) {
    return scoreTranscriptWindows([], spec, audio, duration);
  }

  // Prefer chronological topic coverage across the video
  windows.sort((a, b) => a.inPoint - b.inPoint);
  const stride = Math.max(1, Math.floor(windows.length / Math.max(1, spec.count)));
  const sampled: Window[] = [];
  for (let i = 0; i < windows.length && sampled.length < spec.count; i += stride) {
    sampled.push(windows[i]);
  }
  // Fill remaining slots with highest-score leftovers
  if (sampled.length < spec.count) {
    const leftover = windows
      .filter((w) => !sampled.includes(w))
      .sort((a, b) => b.score - a.score);
    for (const w of leftover) {
      if (sampled.length >= spec.count) break;
      sampled.push(w);
    }
  }
  sampled.sort((a, b) => a.inPoint - b.inPoint);

  const maxScore = Math.max(...sampled.map((p) => p.score), 1);
  return sampled.map((p, i) => ({
    title: p.title || titleFrom(p.text) || `Topic ${i + 1}`,
    notes: p.reason,
    tags: spec.intents,
    inPoint: p.inPoint,
    outPoint: p.outPoint,
    origin: "auto" as const,
    score: Math.round((p.score / maxScore) * 100),
    reason: p.reason,
    quote: p.text.slice(0, 180),
    captioned: true,
  }));
}

function scoreTranscriptWindows(
  windows: Window[],
  spec: PromptSpec,
  audio: AudioAnalysis | null,
  duration: number,
): Omit<Clip, "id" | "createdAt" | "updatedAt">[] {
  const list = windows.length ? windows : energyWindows(audio, duration, spec);
  list.sort((a, b) => b.score - a.score);
  const picked: typeof list = [];
  for (const win of list) {
    if (picked.length >= spec.count) break;
    const overlaps = picked.some((p) => Math.min(p.outPoint, win.outPoint) - Math.max(p.inPoint, win.inPoint) > 1.2);
    if (overlaps) continue;
    picked.push(win);
  }
  if (!picked.length) {
    picked.push(...energyWindows(audio, duration, spec).slice(0, spec.count));
  }
  picked.sort((a, b) => a.inPoint - b.inPoint);

  const maxScore = Math.max(...picked.map((p) => p.score), 1);
  return picked.map((p, i) => ({
    title: p.title || titleFrom(p.text) || `Clip ${i + 1}`,
    notes: p.reason,
    tags: spec.intents,
    inPoint: p.inPoint,
    outPoint: p.outPoint,
    origin: "auto" as const,
    score: Math.round((p.score / maxScore) * 100),
    reason: p.reason,
    quote: p.text.slice(0, 180),
    captioned: true,
  }));
}

function sentencesFrom(transcript: Transcript): Sentence[] {
  const sentences: Sentence[] = [];
  let current: Word[] = [];
  const flush = () => {
    if (!current.length) return;
    sentences.push({
      text: current.map((w) => w.text).join(" "),
      start: current[0].start,
      end: current.at(-1)!.end,
      words: current,
    });
    current = [];
  };
  for (let i = 0; i < transcript.words.length; i++) {
    const word = transcript.words[i];
    const prev = transcript.words[i - 1];
    if (prev && word.start - prev.end > 0.7) flush();
    current.push(word);
    if (/[.!?;]$/.test(word.text) && current.length >= 4) flush();
  }
  flush();
  const sentencesOk = sentences.filter((s) => s.end - s.start >= 0.35);
  if (sentencesOk.length) return sentencesOk;
  if (!transcript.words.length) return [];
  const chunk: Sentence[] = [];
  let start = 0;
  while (start < transcript.words.length) {
    const first = transcript.words[start];
    let end = start;
    while (end + 1 < transcript.words.length && transcript.words[end + 1].end - first.start < 14) {
      end += 1;
    }
    const words = transcript.words.slice(start, end + 1);
    chunk.push({
      text: words.map((w) => w.text).join(" "),
      start: words[0].start,
      end: words.at(-1)!.end,
      words,
    });
    start = end + 1;
  }
  return chunk;
}

function intentScore(text: string, spec: PromptSpec) {
  const lower = text.toLowerCase();
  let score = 0;
  for (const intent of spec.intents) {
    for (const term of LEXICON[intent]) {
      if (lower.includes(term)) score += intent === "general" ? 0.6 : 1.4;
    }
  }
  for (const key of spec.keywords) {
    if (lower.includes(key)) score += 0.8;
  }
  if (/[!?]/.test(text)) score += 0.5;
  if (/\b(i|you|we)\b/i.test(text)) score += 0.2;
  return score;
}

type Window = {
  inPoint: number;
  outPoint: number;
  text: string;
  score: number;
  reason: string;
  title?: string;
};

function energyWindows(audio: AudioAnalysis | null, duration: number, spec: PromptSpec): Window[] {
  const target = spec.autoLength
    ? Math.min(22, Math.max(spec.minDuration, Math.min(spec.maxDuration, duration / Math.max(2, spec.count))))
    : spec.targetLength || spec.maxDuration;
  const len = Math.min(spec.maxDuration, Math.max(Math.min(spec.minDuration, duration), Math.min(target, duration)));
  if (duration < 1.5) {
    return [{ inPoint: 0, outPoint: duration, text: "", score: 1, reason: "full source" }];
  }
  const windows: Window[] = [];
  if (audio?.rms.length) {
    const med = medianEnergy(audio);
    const hop = Math.max(1.2, len * 0.4);
    for (let start = 0; start + Math.min(len, duration) <= duration + 0.05; start += hop) {
      const inPoint = Math.min(start, Math.max(0, duration - len));
      const outPoint = Math.min(duration, inPoint + len);
      if (outPoint - inPoint < 1) continue;
      windows.push({
        inPoint,
        outPoint,
        text: "",
        score: energyAt(audio, inPoint, outPoint) / med,
        reason: "high vocal energy",
      });
    }
  }
  if (!windows.length) {
    const count = Math.max(1, Math.min(spec.count, Math.floor(duration / Math.max(3, len * 0.7)) || 1));
    const span = duration / count;
    for (let i = 0; i < count; i++) {
      const center = (i + 0.5) * span;
      const inPoint = Math.max(0, center - len / 2);
      const outPoint = Math.min(duration, inPoint + len);
      windows.push({
        inPoint,
        outPoint: Math.max(outPoint, inPoint + Math.min(len, duration - inPoint)),
        text: "",
        score: count - i,
        reason: "even split of the source",
      });
    }
  }
  return windows;
}

function titleFrom(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  const words = clean.split(" ").slice(0, 8).join(" ");
  return words.length > 42 ? `${words.slice(0, 40)}…` : words || "Clip";
}

export function scoreTranscript(
  transcript: Transcript,
  spec: PromptSpec,
  audio: AudioAnalysis | null,
  duration: number,
): Omit<Clip, "id" | "createdAt" | "updatedAt">[] {
  if (spec.intents.includes("topic")) {
    return scoreByTopics(transcript, spec, audio, duration);
  }

  const sentences = sentencesFrom(transcript);
  const med = audio ? medianEnergy(audio) : 0.02;
  const windows: Window[] = [];

  for (let i = 0; i < sentences.length; i++) {
    let text = "";
    let start = sentences[i].start;
    let end = sentences[i].end;
    for (let j = i; j < sentences.length; j++) {
      end = sentences[j].end;
      text = sentences
        .slice(i, j + 1)
        .map((s) => s.text)
        .join(" ");
      const dur = end - start;
      if (dur < spec.minDuration) continue;
      if (dur > spec.maxDuration) break;
      const energy = audio ? energyAt(audio, start, end) / med : 1;
      const semantic = intentScore(text, spec);
      const hookBoost = start < 45 && spec.intents.includes("hook") ? 1.2 : 0;
      const density = semantic / Math.max(1, text.split(" ").length / 8);
      const target = spec.autoLength ? 22 : spec.targetLength || spec.maxDuration;
      const lengthFit = 1 - Math.min(1, Math.abs(dur - target) / Math.max(8, target));
      const lengthBoost = spec.autoLength ? lengthFit * 0.6 : lengthFit * 1.8;
      const score = semantic * 1.4 + Math.min(3, energy) + density + hookBoost + lengthBoost;
      const reasons: string[] = [];
      if (semantic > 2) reasons.push("matches your prompt");
      if (energy > 1.35) reasons.push("high vocal energy");
      if (hookBoost) reasons.push("early hook");
      windows.push({
        inPoint: Math.max(0, start - 0.2),
        outPoint: Math.min(duration, end + 0.35),
        text,
        score,
        reason: reasons.join(" · ") || "strong section for this prompt",
      });
    }
  }

  return scoreTranscriptWindows(windows, spec, audio, duration);
}
