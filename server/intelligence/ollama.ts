import type { Transcript } from "../types.ts";
import type { PromptSpec } from "./prompt.ts";

export async function scoreWithOllama(
  transcript: Transcript,
  spec: PromptSpec,
  model: string,
): Promise<{ inPoint: number; outPoint: number; title: string; reason: string; score: number; quote: string }[] | null> {
  const compact = transcript.words
    .reduce<string[]>((lines, word, i) => {
      if (i % 18 === 0) lines.push(`[${word.start.toFixed(1)}s]`);
      lines[lines.length - 1] += ` ${word.text}`;
      return lines;
    }, [])
    .join(" ")
    .slice(0, 12000);

  const topicMode = spec.intents.includes("topic");
  const body = {
    model,
    stream: false,
    format: "json",
    options: { temperature: 0.2 },
    prompt: topicMode
      ? `You are a YouTube Shorts editor. Segment this video into up to ${spec.count} clips based on distinct topics being discussed.
Each clip should cover one clear topic or subject shift. Prefer chronological coverage of different topics over overlapping moments.
Each clip must be between ${spec.minDuration} and ${spec.maxDuration} seconds.
Use a short topic name as the title (2-5 words). Reason should mention the topic.
Return JSON: {"clips":[{"start":number,"end":number,"title":string,"reason":string,"score":number,"quote":string}]}
Transcript with timestamps:\n${compact}`
      : `You are a YouTube Shorts editor. Pick the best ${spec.count} clips for this prompt: "${spec.raw}".
Each clip must be between ${spec.minDuration} and ${spec.maxDuration} seconds.
Return JSON: {"clips":[{"start":number,"end":number,"title":string,"reason":string,"score":number,"quote":string}]}
Transcript with timestamps:\n${compact}`,
  };

  try {
    const res = await fetch("http://127.0.0.1:11434/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { response?: string };
    const parsed = JSON.parse(data.response || "{}") as {
      clips?: { start: number; end: number; title: string; reason: string; score: number; quote: string }[];
    };
    const clips = parsed.clips ?? [];
    if (!clips.length) return null;
    return clips.map((c) => ({
      inPoint: Number(c.start),
      outPoint: Number(c.end),
      title: String(c.title || "Clip"),
      reason: String(c.reason || "Matches your prompt"),
      score: Number(c.score || 0.7),
      quote: String(c.quote || ""),
    }));
  } catch {
    return null;
  }
}
