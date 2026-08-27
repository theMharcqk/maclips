export type Source = {
  id: string;
  name: string;
  path: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  size: number;
  codec: string;
  hasAudio: boolean;
  createdAt: string;
  thumbsReady: boolean;
  waveformReady: boolean;
  thumbCount: number;
  transcriptReady?: boolean;
};

export type ClipOrigin = "manual" | "auto";

export type TrackKeyframe = {
  t: number;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type Clip = {
  id: string;
  title: string;
  notes: string;
  tags: string[];
  inPoint: number;
  outPoint: number;
  createdAt: string;
  updatedAt: string;
  origin: ClipOrigin;
  score?: number;
  reason?: string;
  quote?: string;
  hashtags?: string[];
  reframeX?: number;
  reframeY?: number;
  track?: TrackKeyframe[];
  trackLocked?: boolean;
  captioned?: boolean;
  exportPath?: string;
  exportError?: string;
};

export type Marker = {
  id: string;
  time: number;
  label: string;
};

export type Word = {
  text: string;
  start: number;
  end: number;
};

export type Transcript = {
  sourceId: string;
  engine: string;
  language: string;
  text: string;
  words: Word[];
  createdAt: string;
};

export type Project = {
  sourceId: string;
  clips: Clip[];
  markers: Marker[];
  inPoint: number | null;
  outPoint: number | null;
  reframeX: number;
  reframeY: number;
  lastPrompt?: string;
  updatedAt: string;
};

export type ExportMode = "accurate" | "fast";
export type ExportAspect = "vertical" | "landscape" | "square" | "portrait" | "original";
export type ExportPixels = 720 | 1080 | 1440 | 2160;

export type ExportJob = {
  id: string;
  sourceId: string;
  clipIds: string[];
  mode: ExportMode;
  aspect: ExportAspect;
  pixels: ExportPixels;
  captions: boolean;
  autoFrame?: boolean;
  status: "queued" | "running" | "done" | "error";
  currentClipId?: string;
  progress: number;
  message: string;
  outputs: { clipId: string; path: string }[];
  error?: string;
};

export type AnalyzeStage =
  | "queued"
  | "audio"
  | "transcribe"
  | "score"
  | "reframe"
  | "captions"
  | "export"
  | "done"
  | "error";

export type AnalyzeJob = {
  id: string;
  sourceId: string;
  prompt: string;
  autoExport: boolean;
  captions: boolean;
  aspect?: ExportAspect;
  pixels?: ExportPixels;
  autoLength?: boolean;
  targetLength?: number;
  autoFrame?: boolean;
  status: "queued" | "running" | "done" | "error";
  stage: AnalyzeStage;
  progress: number;
  message: string;
  engine: string;
  clipCount: number;
  exportJobId?: string;
  error?: string;
};

export type YoutubeJob = {
  id: string;
  url: string;
  status: "queued" | "running" | "done" | "error";
  progress: number;
  message: string;
  sourceId?: string;
  filePath?: string;
  title?: string;
  error?: string;
};
