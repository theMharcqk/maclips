import { X } from "lucide-react";
import { useEditor } from "../store/editor";

const ROWS = [
  ["Space / K", "Play or pause"],
  ["J / L", "Slower / faster"],
  ["← / →", "Step one frame"],
  ["Shift + ← / →", "Jump 1 second"],
  ["Alt + ← / →", "Jump 10 seconds"],
  [", / .", "Frame back / forward"],
  ["I / O", "Mark in / out"],
  ["Shift + I / O", "Jump to in / out"],
  ["Enter", "Save clip from range"],
  ["M", "Drop a marker"],
  ["/", "Loop the in/out range"],
  ["[ / ]", "Nudge in-point"],
  ["Delete", "Remove selected clips"],
  ["Ctrl + E", "Open export"],
  ["?", "This cheat sheet"],
];

export function Shortcuts() {
  const open = useEditor((s) => s.shortcutsOpen);
  const setShortcutsOpen = useEditor((s) => s.setShortcutsOpen);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 lg:items-center lg:p-6">
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-line bg-panel p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] lg:rounded-2xl lg:pb-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Keyboard</h2>
          <button type="button" onClick={() => setShortcutsOpen(false)} className="text-mute hover:text-paper">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid grid-cols-1 gap-1">
          {ROWS.map(([key, label]) => (
            <div key={key} className="flex items-center justify-between rounded-md px-1 py-1.5 text-sm">
              <span className="text-mute">{label}</span>
              <kbd className="rounded border border-line bg-ink px-2 py-0.5 font-mono text-[11px] text-gold">{key}</kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
