import type { ExportAspect } from "../types.ts";
import type { IntentKind } from "./prompt.ts";

const INTENT_TAGS: Record<IntentKind, string[]> = {
  funny: ["#funny", "#comedy", "#laughs", "#witty"],
  motivational: ["#motivation", "#mindset", "#inspiration"],
  emotional: ["#emotional", "#storytime", "#feelings"],
  hook: ["#hook", "#fyp"],
  educational: ["#learnontiktok", "#tutorial", "#howto", "#education"],
  quotable: ["#quotes", "#quotable"],
  viral: ["#viral", "#fyp", "#trending"],
  topic: ["#topics", "#discussion", "#breakdown"],
  general: ["#clips"],
};

const ASPECT_TAGS: Record<ExportAspect, string[]> = {
  vertical: ["#shorts", "#fyp"],
  landscape: ["#youtube"],
  square: ["#reels"],
  portrait: ["#reels", "#instagram"],
  original: [],
};

const STOP = new Set([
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
]);

function slugTag(word: string) {
  const clean = word.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (clean.length < 4 || STOP.has(clean) || /^\d+$/.test(clean)) return null;
  return `#${clean}`;
}

export function hashtagsForClip(opts: {
  text: string;
  intents: IntentKind[];
  aspect: ExportAspect;
}) {
  const tags: string[] = [];
  const push = (list: string[]) => {
    for (const tag of list) {
      if (!tags.includes(tag)) tags.push(tag);
    }
  };

  for (const intent of opts.intents) push(INTENT_TAGS[intent] ?? []);
  push(ASPECT_TAGS[opts.aspect] ?? []);

  const words = opts.text
    .toLowerCase()
    .split(/\s+/)
    .map(slugTag)
    .filter((t): t is string => Boolean(t));
  for (const word of words) {
    if (tags.length >= 10) break;
    push([word]);
  }

  return tags.slice(0, 10);
}
