import { Plus, Trash2 } from "lucide-react";
import { useRef } from "react";
import { formatDuration } from "../lib/time";
import { useEditor } from "../store/editor";

export function Library({ className = "", onPicked }: { className?: string; onPicked?: () => void }) {
  const sources = useEditor((s) => (Array.isArray(s.sources) ? s.sources : []));
  const sourceId = useEditor((s) => s.sourceId);
  const selectSource = useEditor((s) => s.selectSource);
  const importFiles = useEditor((s) => s.importFiles);
  const removeSource = useEditor((s) => s.removeSource);
  const uploadProgress = useEditor((s) => s.uploadProgress);
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <aside className={`min-h-0 flex-col overflow-hidden border-line bg-ink-2 lg:w-72 lg:shrink-0 lg:border-r ${className || "flex"}`}>
      <div className="flex items-center justify-between px-3 py-3">
        <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-mute">Library</div>
        <button
          type="button"
          title="Add video"
          onClick={() => fileRef.current?.click()}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md p-1.5 text-mute hover:bg-panel hover:text-paper lg:min-h-0 lg:min-w-0"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void importFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {uploadProgress != null && (
        <div className="mx-3 mb-2 h-1 overflow-hidden rounded-full bg-line">
          <div className="h-full bg-gold" style={{ width: `${Math.round(uploadProgress * 100)}%` }} />
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {sources.length === 0 && (
          <p className="px-2 py-6 text-center text-xs leading-5 text-mute">
            Videos you fetch or drop show up here.
          </p>
        )}
        {sources.map((source) => {
          const active = source.id === sourceId;
          return (
            <div
              key={source.id}
              className={`group mb-1 flex w-full items-start gap-2 rounded-lg px-2 py-2 ${
                active ? "bg-panel-2 ring-1 ring-gold/40" : "hover:bg-panel"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  void selectSource(source.id).then(() => onPicked?.());
                }}
                className="flex min-w-0 flex-1 items-start gap-2 text-left"
              >
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-ink text-[10px] font-mono text-gold">
                  {source.width && source.height ? `${Math.round(source.height / 10) * 10}p` : "VID"}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium">{source.name}</div>
                  <div className="mt-0.5 text-[11px] text-mute">
                    {formatDuration(source.duration)} · {source.codec}
                  </div>
                </div>
              </button>
              <button
                type="button"
                title="Remove from library"
                onClick={() => void removeSource(source.id)}
                className="rounded p-2 text-mute hover:text-coral lg:opacity-0 lg:group-hover:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
