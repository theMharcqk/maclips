import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { formatOutputSize, OUTPUT_PRESETS, PIXEL_OPTIONS, pixelLabel } from "../lib/dimensions";
import { formatDuration } from "../lib/time";
import { useEditor } from "../store/editor";
import type { ExportAspect, ExportMode } from "../types";

export function ExportDialog() {
  const open = useEditor((s) => s.exportOpen);
  const setExportOpen = useEditor((s) => s.setExportOpen);
  const project = useEditor((s) => s.project);
  const source = useEditor((s) => s.source);
  const selectedClipIds = useEditor((s) => s.selectedClipIds);
  const startExport = useEditor((s) => s.startExport);
  const job = useEditor((s) => s.exportJob);
  const aspect = useEditor((s) => s.exportAspect);
  const setAspect = useEditor((s) => s.setExportAspect);
  const pixels = useEditor((s) => s.exportPixels);
  const setPixels = useEditor((s) => s.setExportPixels);
  const [mode, setMode] = useState<ExportMode>("accurate");
  const [scope, setScope] = useState<"selected" | "all">("all");

  const clips = project?.clips ?? [];
  const ids = useMemo(() => {
    if (scope === "selected" && selectedClipIds.length) return selectedClipIds;
    return clips.map((c) => c.id);
  }, [clips, scope, selectedClipIds]);

  if (!open) return null;

  const original = aspect === "original";
  const sizeLabel = formatOutputSize(aspect, pixels, source?.width, source?.height);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 lg:items-center lg:p-6">
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-line bg-panel p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl lg:rounded-2xl lg:pb-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Export clips</h2>
          <button type="button" onClick={() => setExportOpen(false)} className="inline-flex min-h-11 min-w-11 items-center justify-center text-mute hover:text-paper">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mb-4 text-sm leading-6 text-mute">
          Output {sizeLabel}. Auto-tracks and frames the main subject so they stay in shot, with captions burned in when enabled.
        </p>
        <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {OUTPUT_PRESETS.map((preset) => (
            <Choice
              key={preset.id}
              active={aspect === preset.id}
              onClick={() => setAspect(preset.id)}
              title={preset.label}
              subtitle={preset.name}
            />
          ))}
        </div>
        <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {PIXEL_OPTIONS.map((px) => (
            <Choice
              key={px}
              active={pixels === px}
              onClick={() => setPixels(px)}
              title={pixelLabel(px)}
              subtitle={pixelHint(aspect, px)}
            />
          ))}
        </div>
        {original && (
          <div className="mb-3 grid grid-cols-2 gap-2">
            <Choice active={mode === "accurate"} onClick={() => setMode("accurate")} title="Accurate" subtitle="H.264 re-encode" />
            <Choice active={mode === "fast"} onClick={() => setMode("fast")} title="Fast" subtitle="Stream copy" />
          </div>
        )}
        <div className="mb-4 grid grid-cols-2 gap-2">
          <Choice
            active={scope === "all"}
            onClick={() => setScope("all")}
            title="All clips"
            subtitle={`${clips.length} file${clips.length === 1 ? "" : "s"}`}
          />
          <Choice
            active={scope === "selected"}
            onClick={() => setScope("selected")}
            title="Selected"
            subtitle={selectedClipIds.length ? `${selectedClipIds.length} selected` : "None selected"}
          />
        </div>
        <div className="mb-4 text-xs text-mute">
          Total duration {formatDuration(clips.filter((c) => ids.includes(c.id)).reduce((n, c) => n + (c.outPoint - c.inPoint), 0))}
        </div>
        {job && job.status !== "done" && job.status !== "error" && (
          <div className="mb-4">
            <div className="mb-1 text-xs text-gold">{job.message}</div>
            <div className="h-1.5 overflow-hidden rounded-full bg-line">
              <div className="h-full bg-gold" style={{ width: `${Math.round(job.progress * 100)}%` }} />
            </div>
          </div>
        )}
        <button
          type="button"
          disabled={!ids.length}
          onClick={() => void startExport(ids, original ? mode : "accurate", aspect)}
          className="min-h-11 w-full rounded-lg bg-gold py-2.5 text-sm font-semibold text-ink disabled:opacity-40"
        >
          Export {ids.length} clip{ids.length === 1 ? "" : "s"} · {sizeLabel}
        </button>
      </div>
    </div>
  );
}

function pixelHint(aspect: ExportAspect, pixels: number) {
  if (aspect === "vertical") return `${pixels}×${Math.round((pixels * 16) / 9)}`;
  if (aspect === "landscape") return `${Math.round((pixels * 16) / 9)}×${pixels}`;
  if (aspect === "square") return `${pixels}×${pixels}`;
  if (aspect === "portrait") return `${pixels}×${Math.round((pixels * 5) / 4)}`;
  return `${pixels}p`;
}

function Choice({
  active,
  onClick,
  title,
  subtitle,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  subtitle: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl border px-3 py-3 text-left min-h-14 ${
        active ? "border-gold bg-ink" : "border-line hover:border-mute"
      }`}
    >
      <div className="text-sm font-medium">{title}</div>
      <div className="text-[11px] text-mute">{subtitle}</div>
    </button>
  );
}
