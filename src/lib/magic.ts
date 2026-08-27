export const DEFAULT_PROMPT = "Give me the strongest highlights";

export const MAGIC_PROMPTS = [
  {
    id: "funny",
    label: "Magic 1",
    name: "Funny",
    prompt:
      "Extract the funniest moments, witty exchanges, and entertaining interactions that would make viewers laugh or smile",
  },
  {
    id: "educational",
    label: "Magic 2",
    name: "Educational",
    prompt:
      "Identify and clip educational segments, step-by-step tutorials, or instructional moments that provide clear value to viewers",
  },
  {
    id: "viral",
    label: "Magic 3",
    name: "Viral",
    prompt:
      "Find and extract viral-worthy moments that feature strong emotional reactions, surprising revelations, or highly quotable statements",
  },
  {
    id: "topics",
    label: "Magic 4",
    name: "Topics",
    prompt:
      "Split the video into clips based on the topics being discussed — one clear topic segment per clip",
  },
] as const;

export const QUICK_PROMPTS = [
  { id: "funniest", label: "Funniest moments", prompt: "Give me the funniest moments" },
  { id: "motivational", label: "Motivational", prompt: "Find the motivational parts" },
  { id: "emotional", label: "Emotional", prompt: "Clip only the sections where the speaker gets emotional" },
  { id: "topics", label: "By topics discussed", prompt: "Clip by the topics being discussed in the video" },
  { id: "short", label: "5 clips under 20s", prompt: "Give me 5 clips under 20 seconds each" },
  { id: "hooks", label: "Strongest hooks", prompt: "Pull the strongest hooks" },
] as const;
