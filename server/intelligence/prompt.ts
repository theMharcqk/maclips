export type IntentKind =
  | "funny"
  | "motivational"
  | "emotional"
  | "hook"
  | "educational"
  | "quotable"
  | "viral"
  | "topic"
  | "general";

export type PromptSpec = {
  raw: string;
  count: number;
  minDuration: number;
  maxDuration: number;
  autoLength: boolean;
  targetLength: number;
  intents: IntentKind[];
  keywords: string[];
};

const INTENT_ALIASES: Record<IntentKind, RegExp> = {
  funny: /funniest|funny|laugh|hilarious|joke|comedy|roast|witty|entertaining|smile|interactions/,
  motivational: /motivat|inspir|hype|pump|discipline|mindset|believe/,
  emotional: /emotion|cry|tears|vulnerable|heartfelt|sad|touching|moving|reaction/,
  hook: /hook|opening|intro|scroll.?stop|cold open/,
  educational: /teach|explain|lesson|tip|how to|insight|educational|tutorial|instructional|step.?by.?step|howto/,
  quotable: /quote|quotable|one.?liner|soundbite/,
  viral: /viral|surprising|revelation|wow|shock|trending/,
  topic: /topics?|subject|subjects|theme|themes|discussed|discussing|chapter|chapters|segment(?:s)? by topic/,
  general: /highlight|best|clip/,
};

export function parsePrompt(
  raw: string,
  opts?: { autoLength?: boolean; targetLength?: number },
): PromptSpec {
  const text = raw.trim() || "Give me the strongest highlights";
  const lower = text.toLowerCase();
  const countMatch = lower.match(/\b(\d{1,2})\s*(?:clips?|moments?|parts?|sections?)\b/);
  const underMatch =
    lower.match(/(?:under|less than|max(?:imum)?|no more than|shorter than)\s+(\d{1,3})\s*(?:s|sec|secs|seconds?)/) ||
    lower.match(/\b(\d{1,3})\s*(?:s|sec|seconds?)\s*(?:or less|max|each)/);

  const intents = (Object.entries(INTENT_ALIASES) as [IntentKind, RegExp][])
    .filter(([kind, re]) => kind !== "general" && re.test(lower))
    .map(([kind]) => kind);
  if (!intents.length) intents.push("general");

  const count = countMatch ? Math.min(12, Math.max(1, Number(countMatch[1]))) : 6;
  const requestedAuto = opts?.autoLength !== false;
  const targetLength = Math.min(90, Math.max(8, Math.round(opts?.targetLength || 20)));
  let autoLength = requestedAuto && !underMatch;
  let maxDuration: number;
  let minDuration: number;

  if (underMatch) {
    maxDuration = Number(underMatch[1]);
    if (maxDuration > 90) maxDuration = 59;
    if (maxDuration < 8) maxDuration = 12;
    minDuration = Math.min(8, Math.max(3, Math.round(maxDuration * 0.35)));
    autoLength = false;
  } else if (autoLength) {
    minDuration = 6;
    maxDuration = 59;
  } else {
    maxDuration = targetLength;
    minDuration = Math.max(5, Math.round(targetLength * 0.7));
  }

  const keywords = lower
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP.has(w));

  return { raw: text, count, minDuration, maxDuration, autoLength, targetLength, intents, keywords };
}

const STOP = new Set([
  "give",
  "find",
  "clip",
  "clips",
  "only",
  "sections",
  "where",
  "speaker",
  "moments",
  "parts",
  "under",
  "each",
  "from",
  "this",
  "video",
  "please",
  "want",
  "make",
  "with",
  "that",
  "them",
  "just",
  "extract",
  "identify",
  "viewers",
  "laugh",
  "smile",
  "would",
  "entertaining",
  "exchanges",
  "interactions",
  "funniest",
  "witty",
  "educational",
  "segments",
  "tutorials",
  "instructional",
  "provide",
  "clear",
  "value",
  "viral",
  "worthy",
  "feature",
  "strong",
  "emotional",
  "reactions",
  "surprising",
  "revelations",
  "highly",
  "quotable",
  "statements",
  "step",
  "topics",
  "topic",
  "discussed",
  "discussing",
  "based",
  "split",
  "into",
  "clear",
  "subject",
  "subjects",
  "theme",
  "themes",
  "chapter",
  "chapters",
  "segment",
  "segments",
  "being",
]);
