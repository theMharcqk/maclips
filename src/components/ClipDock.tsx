import { Copy, FolderOutput, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { formatDuration, formatTimecode, youtubeKind } from "../lib/time";
import { useEditor } from "../store/editor";

export function ClipDock({ className = "" }: { className?: string }) {
  const project = useEditor((s) => s.project);
  const selectedClipIds = useEditor((s) => s.selectedClipIds);
  const selectClips = useEditor((s) => s.selectClips);
  const updateClip = useEditor((s) => s.updateClip);
  const deleteClips = useEditor((s) => s.deleteClips);
  const setExportOpen = useEditor((s) => s.setExportOpen);
  const selected = project?.clips.find((c) => c.id === selectedClipIds[0]);
  const analyze = useEditor((s) => s.analyzeJob);
  const finding = analyze?.status === "queued" || analyze?.status === "running";

  if (!project) {
    return (
      <aside className={`min-h-0 w-full flex-col border-line bg-ink-2 lg:w-80 lg:shrink-0 lg:border-l ${className || "flex"}`}>
        <p className="px-4 py-8 text-center text-xs leading-5 text-mute">Open a video to collect clips.</p>
      </aside>
    );
  }

  return (
    <aside className={`min-h-0 w-full flex-col overflow-hidden border-line bg-ink-2 lg:w-80 lg:shrink-0 lg:border-l ${className || "flex"}`}>
      <div className="flex items-center justify-between px-3 py-3">
        <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-mute">Clips</div>
        <button
          type="button"
          disabled={project.clips.length === 0}
          onClick={() => setExportOpen(true)}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-gold hover:bg-panel disabled:opacity-30"
        >
          <FolderOutput className="h-3.5 w-3.5" />
          Export
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2">
        {project.clips.length === 0 && (
          <p className="px-2 py-8 text-center text-xs leading-5 text-mute">
            {finding ? (
              <span className="text-gold">{analyze?.message || "Finding clips…"}</span>
            ) : (
              <>
                Ask for clips in the prompt bar, or mark <span className="text-teal">I</span> /{" "}
                <span className="text-coral">O</span> and press <span className="text-gold">Enter</span>.
              </>
            )}
          </p>
        )}
        {project.clips.map((clip, i) => {
          const active = selectedClipIds.includes(clip.id);
          const dur = clip.outPoint - clip.inPoint;
          return (
            <button
              type="button"
              key={clip.id}
              onClick={(e) => selectClips([clip.id], e.shiftKey)}
              className={`mb-1 w-full rounded-lg px-2.5 py-2 text-left ${
                active ? "bg-panel-2 ring-1 ring-gold/40" : "hover:bg-panel"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="truncate text-[13px] font-medium">
                  {i + 1}. {clip.title}
                </div>
                <div className="font-mono text-[10px] text-gold">{formatDuration(dur)}</div>
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-mute">
                {formatTimecode(clip.inPoint, false)} → {formatTimecode(clip.outPoint, false)}
              </div>
              {clip.reason && <div className="mt-1 line-clamp-2 text-[11px] leading-4 text-mute">{clip.reason}</div>}
              {clip.hashtags?.length ? (
                <div className="mt-1 line-clamp-1 text-[10px] text-gold/80">{clip.hashtags.slice(0, 4).join(" ")}</div>
              ) : null}
              {clip.origin === "auto" && (
                <div className="mt-1 text-[10px] text-teal">
                  Auto{clip.score != null ? ` · ${clip.score}` : ""}
                  {clip.track && clip.track.length > 1 && !clip.trackLocked ? " · tracked" : ""}
                  {clip.trackLocked ? " · framed" : ""}
                </div>
              )}
              {clip.exportPath && <div className="mt-1 text-[10px] text-ok">Exported</div>}
            </button>
          );
        })}
      </div>

      {selected && (
        <Inspector
          clip={selected}
          onChange={(patch) => updateClip(selected.id, patch)}
          onDelete={() => deleteClips([selected.id])}
        />
      )}
    </aside>
  );
}

function Inspector({
  clip,
  onChange,
  onDelete,
}: {
  clip: {
    id: string;
    title: string;
    notes: string;
    tags: string[];
    hashtags?: string[];
    inPoint: number;
    outPoint: number;
    quote?: string;
    reason?: string;
  };
  onChange: (patch: { title?: string; notes?: string; tags?: string[]; hashtags?: string[] }) => void;
  onDelete: () => void;
}) {
  const [tag, setTag] = useState("");
  const kind = youtubeKind(clip.outPoint - clip.inPoint);
  const toast = useEditor((s) => s.toast);
  const hashtags = clip.hashtags ?? [];

  return (
    <div className="max-h-[42vh] overflow-y-auto border-t border-line p-3 lg:max-h-none">
      <div className="mb-2 flex items-center gap-1 text-[11px] uppercase tracking-[0.14em] text-mute">
        <Pencil className="h-3 w-3" />
        Clip notes
      </div>
      <input
        value={clip.title}
        onChange={(e) => onChange({ title: e.target.value })}
        className="mb-2 w-full rounded-md border border-line bg-ink px-2 py-1.5 text-sm outline-none focus:border-gold"
      />
      {clip.quote && (
        <p className="mb-2 rounded-md bg-ink px-2 py-1.5 text-[11px] leading-5 text-mute">“{clip.quote}”</p>
      )}
      <textarea
        value={clip.notes}
        onChange={(e) => onChange({ notes: e.target.value })}
        rows={3}
        placeholder="Title ideas, hook, description lines…"
        className="mb-2 w-full resize-none rounded-md border border-line bg-ink px-2 py-1.5 text-xs leading-5 outline-none focus:border-gold"
      />
      {hashtags.length > 0 && (
        <div className="mb-2">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-[0.14em] text-mute">Hashtags</span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(hashtags.join(" "));
                toast("Hashtags copied");
              }}
              className="inline-flex items-center gap-1 text-[10px] text-gold hover:underline"
            >
              <Copy className="h-3 w-3" />
              Copy
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            {hashtags.map((tag) => (
              <span key={tag} className="rounded-full bg-gold/10 px-2 py-0.5 text-[10px] text-gold">
                {tag}
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="mb-2 flex flex-wrap gap-1">
        {clip.tags.map((t) => (
          <button
            type="button"
            key={t}
            onClick={() => onChange({ tags: clip.tags.filter((x) => x !== t) })}
            className="rounded-full bg-panel px-2 py-0.5 text-[10px] text-mute hover:text-coral"
          >
            {t} ×
          </button>
        ))}
      </div>
      <form
        className="mb-3 flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          const next = tag.trim();
          if (!next) return;
          if (!clip.tags.includes(next)) onChange({ tags: [...clip.tags, next] });
          setTag("");
        }}
      >
        <input
          value={tag}
          onChange={(e) => setTag(e.target.value)}
          placeholder="Add tag"
          className="min-w-0 flex-1 rounded-md border border-line bg-ink px-2 py-1 text-xs outline-none focus:border-gold"
        />
      </form>
      {kind && <div className="mb-3 text-[11px] text-teal">{kind}</div>}
      <button
        type="button"
        onClick={onDelete}
        className="inline-flex items-center gap-1 text-[11px] text-mute hover:text-coral"
      >
        <Trash2 className="h-3.5 w-3.5" />
        Delete clip
      </button>
    </div>
  );
}
