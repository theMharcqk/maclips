import { formatOutputSize } from "../lib/dimensions";
import { api } from "../lib/api";
import { formatBytes, formatDuration } from "../lib/time";
import { useEditor } from "../store/editor";

export function StatusBar() {
  const source = useEditor((s) => s.source);
  const project = useEditor((s) => s.project);
  const job = useEditor((s) => s.exportJob);
  const analyze = useEditor((s) => s.analyzeJob);
  const youtube = useEditor((s) => s.youtubeJob);
  const exportAspect = useEditor((s) => s.exportAspect);
  const exportPixels = useEditor((s) => s.exportPixels);
  const sel =
    project?.inPoint != null && project.outPoint != null ? project.outPoint - project.inPoint : 0;

  return (
    <footer className="hidden h-8 shrink-0 items-center justify-between border-t border-line bg-ink-2 px-4 font-mono text-[11px] text-mute lg:flex">
      <div className="flex gap-4">
        {source ? (
          <>
            <span>
              {source.width}×{source.height} → {formatOutputSize(exportAspect, exportPixels, source.width, source.height)}
            </span>
            <span>{formatDuration(source.duration)}</span>
            <span>
              {source.fps.toFixed(2)} fps · {source.codec}
            </span>
            <span>{formatBytes(source.size)}</span>
          </>
        ) : (
          <span>Ready</span>
        )}
      </div>
      <div className="flex gap-4">
        {analyze && (analyze.status === "queued" || analyze.status === "running") && (
          <span className="inline-flex items-center gap-1.5 text-gold">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-gold" />
            {analyze.message}
          </span>
        )}
        {youtube && (youtube.status === "queued" || youtube.status === "running") && (
          <span className="inline-flex items-center gap-1.5 text-gold">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-gold" />
            {youtube.message}
          </span>
        )}
        {sel > 0 && <span className="text-gold">Range {formatDuration(sel)}</span>}
        {job && job.status === "running" && <span className="text-teal">{job.message}</span>}
        {job && job.status === "done" && (
          <button type="button" className="text-ok hover:underline" onClick={() => void api.openFolder("exports")}>
            {job.message} — open folder
          </button>
        )}
      </div>
    </footer>
  );
}
