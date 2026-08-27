import { LoaderCircle } from "lucide-react";
import { useEditor } from "../store/editor";
import type { AnalyzeStage } from "../types";

const ANALYZE_STEPS: { id: AnalyzeStage; label: string }[] = [
  { id: "audio", label: "Audio" },
  { id: "transcribe", label: "Transcribe" },
  { id: "score", label: "Find clips" },
  { id: "reframe", label: "Frame" },
  { id: "captions", label: "Captions" },
  { id: "export", label: "Export" },
];

function stepIndex(stage: AnalyzeStage) {
  const i = ANALYZE_STEPS.findIndex((s) => s.id === stage);
  return i < 0 ? 0 : i;
}

export function ProcessingOverlay() {
  const analyze = useEditor((s) => s.analyzeJob);
  const exportJob = useEditor((s) => s.exportJob);
  const youtube = useEditor((s) => s.youtubeJob);
  const upload = useEditor((s) => s.uploadProgress);

  const analyzing = analyze?.status === "queued" || analyze?.status === "running";
  const exporting = !analyzing && (exportJob?.status === "queued" || exportJob?.status === "running");
  const fetching = !analyzing && !exporting && (youtube?.status === "queued" || youtube?.status === "running");
  const uploading = upload != null && !analyzing && !exporting && !fetching;

  if (!analyzing && !exporting && !fetching && !uploading) return null;

  const title = analyzing
    ? "Clipping this video"
    : exporting
      ? "Exporting clips"
      : fetching
        ? "Fetching video from URL"
        : "Importing video";
  const message = analyzing
    ? analyze.message
    : exporting
      ? exportJob!.message
      : fetching
        ? youtube!.message
        : "Copying into your library";
  const progress = analyzing
    ? analyze.progress
    : exporting
      ? exportJob!.progress
      : fetching
        ? youtube!.progress
        : upload ?? 0;
  const pct = Math.round(progress * 100);
  const current = analyzing ? stepIndex(analyze.stage) : -1;

  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-ink/55 p-3 backdrop-blur-[2px] lg:p-6">
      <div className="w-full max-w-md rounded-2xl border border-gold/40 bg-panel/95 px-4 py-3 shadow-[0_20px_80px_rgba(0,0,0,0.55)] lg:px-5 lg:py-4">
        <div className="mb-3 flex items-center gap-2 text-gold">
          <LoaderCircle className="h-5 w-5 animate-spin" />
          <div className="text-sm font-semibold tracking-tight">{title}</div>
          <div className="ml-auto font-mono text-[12px] tabular-nums">{pct}%</div>
        </div>
        <p className="mb-3 text-[13px] leading-5 text-paper">{message}</p>
        <div className="mb-3 h-2 overflow-hidden rounded-full bg-line">
          <div
            className={`h-full bg-gold ${
              fetching || (analyzing && (analyze.stage === "transcribe" || pct < 8)) ? "processing-bar" : "transition-all"
            }`}
            style={{ width: `${Math.max(8, pct)}%` }}
          />
        </div>
        {analyzing && (
          <div className="flex flex-wrap gap-1.5">
            {ANALYZE_STEPS.filter((step) => step.id !== "export" || analyze.autoExport).map((step, i) => {
              const done = i < current || analyze.stage === "done";
              const active = i === current;
              return (
                <span
                  key={step.id}
                  className={`rounded-full px-2 py-0.5 text-[10px] ${
                    active
                      ? "bg-gold/20 text-gold"
                      : done
                        ? "bg-ok/15 text-ok"
                        : "bg-ink text-mute"
                  }`}
                >
                  {step.label}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
