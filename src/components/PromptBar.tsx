import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, LoaderCircle, Sparkles } from "lucide-react";
import { CLIP_LENGTHS, OUTPUT_PRESETS, PIXEL_OPTIONS, pixelLabel } from "../lib/dimensions";
import { MAGIC_PROMPTS, QUICK_PROMPTS } from "../lib/magic";
import { useEditor } from "../store/editor";

export function PromptBar() {
  const source = useEditor((s) => s.source);
  const prompt = useEditor((s) => s.prompt);
  const setPrompt = useEditor((s) => s.setPrompt);
  const runPrompt = useEditor((s) => s.runPrompt);
  const autoExport = useEditor((s) => s.autoExport);
  const setAutoExport = useEditor((s) => s.setAutoExport);
  const captionsOn = useEditor((s) => s.captionsOn);
  const setCaptionsOn = useEditor((s) => s.setCaptionsOn);
  const exportAspect = useEditor((s) => s.exportAspect);
  const setExportAspect = useEditor((s) => s.setExportAspect);
  const exportPixels = useEditor((s) => s.exportPixels);
  const setExportPixels = useEditor((s) => s.setExportPixels);
  const autoLength = useEditor((s) => s.autoLength);
  const setAutoLength = useEditor((s) => s.setAutoLength);
  const targetLength = useEditor((s) => s.targetLength);
  const setTargetLength = useEditor((s) => s.setTargetLength);
  const autoFrame = useEditor((s) => s.autoFrame);
  const setAutoFrame = useEditor((s) => s.setAutoFrame);
  const job = useEditor((s) => s.analyzeJob);
  const youtube = useEditor((s) => s.youtubeJob);
  const busy =
    job?.status === "queued" ||
    job?.status === "running" ||
    youtube?.status === "queued" ||
    youtube?.status === "running";

  const [showOpts, setShowOpts] = useState(false);

  return (
    <div className="shrink-0 border-b border-line bg-ink-2 px-3 py-2 lg:px-4 lg:py-3">
      <form
        className="flex flex-col gap-2 lg:flex-row lg:items-center"
        onSubmit={(e) => {
          e.preventDefault();
          void runPrompt();
        }}
      >
        <div className="flex min-w-0 items-center gap-2 lg:flex-1">
          <div className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gold/15 text-gold lg:flex ${busy ? "animate-pulse" : ""}`}>
            {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          </div>
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            disabled={busy}
            placeholder={
              source
                ? "What should MaClips clip? Paste another URL anytime"
                : "Paste a YouTube URL, then type what to clip"
            }
            className="min-w-0 flex-1 rounded-lg border border-line bg-ink px-3 py-2.5 text-base outline-none placeholder:text-mute/80 focus:border-gold disabled:opacity-50 lg:py-2 lg:text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="min-h-11 rounded-lg bg-gold px-3 py-2.5 text-sm font-semibold text-ink disabled:opacity-40 lg:min-h-0 lg:shrink-0 lg:py-2"
        >
          {busy ? "Working…" : "Find clips"}
        </button>
      </form>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {MAGIC_PROMPTS.map((item) => (
          <button
            type="button"
            key={item.id}
            disabled={busy}
            title={item.prompt}
            onClick={() => void runPrompt(item.prompt)}
            className="min-h-9 rounded-full border border-gold/40 bg-gold/10 px-2.5 py-1 text-[11px] text-gold hover:border-gold hover:bg-gold/20 disabled:opacity-40"
          >
            <span className="lg:hidden">{item.name}</span>
            <span className="hidden lg:inline">
              {item.label} · {item.name}
            </span>
          </button>
        ))}
        <QuickPromptMenu
          disabled={busy}
          current={prompt}
          onPick={(text) => void runPrompt(text)}
        />
        <button
          type="button"
          onClick={() => setShowOpts((v) => !v)}
          className="ml-auto min-h-9 rounded-full border border-line px-2.5 py-1 text-[11px] text-mute lg:hidden"
        >
          {showOpts ? "Hide options" : "Options"}
        </button>
      </div>

      <div className={`mt-2 flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-mute ${showOpts ? "flex" : "hidden"} lg:flex`}>
        <OptionGroup label="Dimension">
          {OUTPUT_PRESETS.map((preset) => (
            <Chip
              key={preset.id}
              active={exportAspect === preset.id}
              onClick={() => setExportAspect(preset.id)}
              title={`${preset.name} ${preset.label}`}
            >
              {preset.label}
            </Chip>
          ))}
        </OptionGroup>
        <OptionGroup label="Pixels">
          {PIXEL_OPTIONS.map((px) => (
            <Chip key={px} active={exportPixels === px} onClick={() => setExportPixels(px)}>
              {pixelLabel(px)}
            </Chip>
          ))}
        </OptionGroup>
        <OptionGroup label="Length">
          <Chip active={autoLength} onClick={() => setAutoLength(true)}>
            Auto
          </Chip>
          {CLIP_LENGTHS.map((sec) => (
            <Chip
              key={sec}
              active={!autoLength && targetLength === sec}
              onClick={() => setTargetLength(sec)}
            >
              {sec}s
            </Chip>
          ))}
        </OptionGroup>
        <label className="flex items-center gap-1.5 lg:ml-auto" title="Keep the main subject in frame while they move">
          <input type="checkbox" checked={autoFrame} onChange={(e) => setAutoFrame(e.target.checked)} />
          Auto-frame
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={captionsOn} onChange={(e) => setCaptionsOn(e.target.checked)} />
          Captions
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={autoExport} onChange={(e) => setAutoExport(e.target.checked)} />
          Hands-off export
        </label>
      </div>

      {job && (job.status === "queued" || job.status === "running") && (
        <div className="mt-2">
          <div className="mb-1 flex justify-between text-[11px] text-gold">
            <span>{job.message}</span>
            <span>{Math.round(job.progress * 100)}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-line">
            <div
              className={`h-full bg-gold ${job.stage === "transcribe" || job.progress < 0.05 ? "processing-bar" : "transition-all"}`}
              style={{ width: `${Math.max(8, Math.round(job.progress * 100))}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function QuickPromptMenu({
  disabled,
  current,
  onPick,
}: {
  disabled: boolean;
  current: string;
  onPick: (prompt: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = QUICK_PROMPTS.find((item) => item.prompt === current);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] disabled:opacity-40 ${
          active || open
            ? "border-gold/40 bg-gold/10 text-gold"
            : "border-line text-mute hover:border-gold/50 hover:text-paper"
        }`}
      >
        {active ? active.label : "More prompts"}
        <ChevronDown className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 max-h-[min(50vh,20rem)] w-[min(20rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border border-line bg-panel shadow-2xl">
          {QUICK_PROMPTS.map((item) => (
            <button
              type="button"
              key={item.id}
              title={item.prompt}
              onClick={() => {
                setOpen(false);
                onPick(item.prompt);
              }}
              className={`block w-full px-3 py-2 text-left text-[12px] leading-5 hover:bg-ink ${
                current === item.prompt ? "text-gold" : "text-paper"
              }`}
            >
              {item.label}
              <div className="text-[10px] text-mute">{item.prompt}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function OptionGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="mr-0.5 uppercase tracking-[0.12em] text-mute/80">{label}</span>
      {children}
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`min-h-9 rounded-full border px-2.5 py-1 ${
        active ? "border-gold bg-ink text-gold" : "border-line hover:border-gold/50 hover:text-paper"
      }`}
    >
      {children}
    </button>
  );
}
