import { Film, Keyboard, LoaderCircle, Scissors } from "lucide-react";
import { useEditor } from "../store/editor";

export function TopBar() {
  const source = useEditor((s) => s.source);
  const clips = useEditor((s) => s.project?.clips.length ?? 0);
  const setShortcutsOpen = useEditor((s) => s.setShortcutsOpen);
  const setExportOpen = useEditor((s) => s.setExportOpen);
  const analyze = useEditor((s) => s.analyzeJob);
  const exportJob = useEditor((s) => s.exportJob);
  const youtube = useEditor((s) => s.youtubeJob);
  const busy =
    analyze?.status === "queued" ||
    analyze?.status === "running" ||
    exportJob?.status === "queued" ||
    exportJob?.status === "running" ||
    youtube?.status === "queued" ||
    youtube?.status === "running";
  const busyLabel =
    analyze?.status === "queued" || analyze?.status === "running"
      ? analyze.message
      : exportJob?.status === "queued" || exportJob?.status === "running"
        ? exportJob.message
        : youtube?.status === "queued" || youtube?.status === "running"
          ? youtube.message
          : "";

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line bg-ink-2 px-3 lg:h-14 lg:px-4">
      <div className="flex min-w-0 items-center gap-2 lg:gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gold text-ink">
          <Scissors className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="text-[15px] font-semibold tracking-tight">MaClips</div>
          <div className="hidden text-[11px] text-mute lg:block">Prompt-first Shorts desk</div>
        </div>
      </div>

      <div className="hidden min-w-0 flex-1 items-center justify-center gap-2 px-3 text-sm text-mute lg:flex">
        {busy ? (
          <div className="flex min-w-0 items-center gap-2 rounded-full border border-gold/40 bg-gold/10 px-3 py-1 text-gold">
            <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" />
            <span className="truncate text-[12px] font-medium">{busyLabel || "Working…"}</span>
          </div>
        ) : source ? (
          <>
            <Film className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate text-paper">{source.name}</span>
            <span className="text-line">/</span>
            <span>
              {clips} clip{clips === 1 ? "" : "s"}
            </span>
          </>
        ) : (
          <span>Drop a video or paste a URL to start cutting</span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {busy && (
          <div className="flex max-w-[42vw] items-center gap-1.5 truncate rounded-full border border-gold/40 bg-gold/10 px-2 py-1 text-[11px] text-gold lg:hidden">
            <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" />
            <span className="truncate">{busyLabel || "Working…"}</span>
          </div>
        )}
        <button
          type="button"
          onClick={() => setShortcutsOpen(true)}
          className="hidden items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs text-mute hover:border-gold/50 hover:text-paper lg:inline-flex"
        >
          <Keyboard className="h-3.5 w-3.5" />
          Shortcuts
        </button>
        <button
          type="button"
          disabled={!source || clips === 0}
          onClick={() => setExportOpen(true)}
          className="min-h-10 rounded-md bg-gold px-3 py-1.5 text-xs font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-40 lg:min-h-0"
        >
          Export
        </button>
      </div>
    </header>
  );
}
