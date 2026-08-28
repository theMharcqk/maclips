import fs from "node:fs/promises";
import path from "node:path";
import type { Word } from "../types.ts";
import { cacheDirFor } from "../paths.ts";

function assTime(seconds: number) {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const cs = Math.floor((s % 1) * 100);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${h}:${pad(m)}:${pad(sec)}.${pad(cs)}`;
}

function escapeAss(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/{/g, "\\{").replace(/}/g, "\\}");
}

function phrases(words: Word[], clipStart: number, clipEnd: number) {
  const inRange = words.filter((w) => w.end > clipStart + 0.05 && w.start < clipEnd - 0.05);
  const groups: { start: number; end: number; text: string }[] = [];
  let buf: Word[] = [];
  const flush = () => {
    if (!buf.length) return;
    groups.push({
      start: Math.max(0, buf[0].start - clipStart),
      end: Math.max(0.2, buf.at(-1)!.end - clipStart),
      text: buf.map((w) => w.text).join(" "),
    });
    buf = [];
  };
  for (const word of inRange) {
    const dur = buf.length ? word.end - buf[0].start : 0;
    if (buf.length >= 5 || dur > 2.1) flush();
    buf.push(word);
  }
  flush();
  return groups;
}

export async function writeCaptions(opts: {
  sourceId: string;
  clipId: string;
  words: Word[];
  inPoint: number;
  outPoint: number;
  width: number;
  height: number;
}) {
  const cues = phrases(opts.words, opts.inPoint, opts.outPoint);
  const body = cues
    .map((cue) => {
      const text = escapeAss(cue.text.toUpperCase());
      return `Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},MaClips,,0,0,0,,${text}`;
    })
    .join("\n");

  const minSide = Math.min(opts.width, opts.height) || 1080;
  const font = Math.max(36, Math.round(minSide * 0.055));
  const marginLR = Math.round(opts.width * 0.055);
  const marginV = Math.round(opts.height * 0.12);

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${opts.width}
PlayResY: ${opts.height}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: MaClips,Arial Black,${font},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,5,0,2,${marginLR},${marginLR},${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const file = path.join(cacheDirFor(opts.sourceId), `cap-${opts.clipId}.ass`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${header}${body}\n`, "utf8");
  return file;
}

export function ffmpegSubtitlesArg(assPath: string) {
  const clean = assPath.replace(/\\/g, "/").replace(/'/g, "\\'").replace(/:/g, "\\:");
  return `subtitles='${clean}'`;
}
