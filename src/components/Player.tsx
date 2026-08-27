import { CropOverlay } from "./CropOverlay";
import {
  ChevronsLeft,
  ChevronsRight,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Square,
} from "lucide-react";
import { useEffect, useState, type RefObject } from "react";
import { formatTimecode, frameStep } from "../lib/time";
import { getPreset } from "../lib/dimensions";
import { useEditor } from "../store/editor";

const RATES = [0.25, 0.5, 1, 1.5, 2, 4];

type Props = {
  videoRef: RefObject<HTMLVideoElement | null>;
  src: string | null;
};

export function Player({ videoRef, src }: Props) {
  const source = useEditor((s) => s.source);
  const project = useEditor((s) => s.project);
  const exportAspect = useEditor((s) => s.exportAspect);
  const loopSelection = useEditor((s) => s.loopSelection);
  const setLoop = useEditor((s) => s.setLoop);
  const playbackRate = useEditor((s) => s.playbackRate);
  const setRate = useEditor((s) => s.setRate);
  const setIn = useEditor((s) => s.setIn);
  const setOut = useEditor((s) => s.setOut);
  const saveClip = useEditor((s) => s.saveClip);
  const requestedSeek = useEditor((s) => s.requestedSeek);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = playbackRate;
  }, [playbackRate, videoRef]);

  useEffect(() => {
    if (requestedSeek == null) return;
    const video = videoRef.current;
    if (video) video.currentTime = requestedSeek;
    useEditor.setState({ requestedSeek: null });
  }, [requestedSeek, videoRef]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let raf = 0;
    const tick = () => {
      setTime(video.currentTime);
      if (
        loopSelection &&
        !video.paused &&
        project?.inPoint != null &&
        project.outPoint != null &&
        video.currentTime >= project.outPoint - 0.02
      ) {
        video.currentTime = project.inPoint;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [loopSelection, project?.inPoint, project?.outPoint, videoRef, src]);

  const seek = (next: number) => {
    const video = videoRef.current;
    if (!video || !source) return;
    video.currentTime = Math.max(0, Math.min(source.duration, next));
  };

  const toggle = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play();
    else video.pause();
  };

  const fps = source?.fps || 30;
  const inPoint = project?.inPoint;
  const outPoint = project?.outPoint;
  const sel = inPoint != null && outPoint != null ? outPoint - inPoint : 0;

  return (
    <section className="flex min-h-0 flex-1 flex-col bg-ink">
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-1 lg:p-4">
        {src ? (
          <div className="relative inline-flex max-h-full max-w-full">
            <video
              ref={videoRef}
              key={src}
              src={src}
              className="max-h-full max-w-full rounded-lg bg-black shadow-[0_20px_80px_rgba(0,0,0,0.45)]"
              playsInline
              preload="auto"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onClick={toggle}
            />
            <CropOverlay videoRef={videoRef} />
          </div>
        ) : (
          <div className="flex h-full w-full items-center justify-center rounded-xl border border-dashed border-line px-4 text-sm text-mute">
            Select a source from the library
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-line bg-ink-2 px-3 py-2 lg:px-4 lg:py-3">
        <div className="mb-2 flex items-end justify-between gap-2 lg:gap-4">
          <div className="font-mono text-[15px] font-medium tracking-tight tabular-nums text-paper lg:text-[22px]">
            {formatTimecode(time)}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 font-mono text-[10px] tabular-nums text-mute lg:gap-3 lg:text-[12px]">
            <span className="text-gold">{getPreset(exportAspect).label}</span>
            <span className="text-teal">I {inPoint == null ? "—" : formatTimecode(inPoint, false)}</span>
            <span className="hidden text-gold sm:inline">{sel > 0 ? formatTimecode(sel, false) : "no range"}</span>
            <span className="text-coral">O {outPoint == null ? "—" : formatTimecode(outPoint, false)}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-0.5 lg:gap-1">
            <IconBtn title="Back 10s" onClick={() => seek(time - 10)}>
              <ChevronsLeft className="h-4 w-4" />
            </IconBtn>
            <IconBtn title="Back 1s" onClick={() => seek(time - 1)}>
              <SkipBack className="h-4 w-4" />
            </IconBtn>
            <button
              type="button"
              onClick={toggle}
              className="mx-1 flex h-11 w-11 items-center justify-center rounded-full bg-paper text-ink lg:h-9 lg:w-9"
              title="Play / pause (Space)"
            >
              {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
            </button>
            <IconBtn title="Forward 1s" onClick={() => seek(time + 1)}>
              <SkipForward className="h-4 w-4" />
            </IconBtn>
            <IconBtn title="Forward 10s" onClick={() => seek(time + 10)}>
              <ChevronsRight className="h-4 w-4" />
            </IconBtn>
            <span className="hidden lg:contents">
              <IconBtn title="Frame back (,)" onClick={() => seek(frameStep(time, fps, -1))}>
                <span className="text-[10px] font-mono">-f</span>
              </IconBtn>
              <IconBtn title="Frame forward (.)" onClick={() => seek(frameStep(time, fps, 1))}>
                <span className="text-[10px] font-mono">+f</span>
              </IconBtn>
            </span>
          </div>

          <div className="flex items-center gap-1">
            {RATES.map((rate) => (
              <button
                type="button"
                key={rate}
                onClick={() => {
                  setRate(rate);
                  if (videoRef.current) videoRef.current.playbackRate = rate;
                }}
                className={`min-h-8 rounded px-1.5 py-1 font-mono text-[10px] ${
                  Math.abs(playbackRate - rate) < 0.01 ? "bg-gold text-ink" : "text-mute hover:text-paper"
                } ${rate === 0.5 || rate === 1 || rate === 2 ? "" : "hidden lg:inline"}`}
              >
                {rate}×
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setIn(time)}
              className="min-h-10 rounded-md border border-teal/40 px-2.5 py-1.5 text-[11px] text-teal hover:bg-teal/10 lg:min-h-8"
            >
              Mark In
            </button>
            <button
              type="button"
              onClick={() => setOut(time)}
              className="min-h-10 rounded-md border border-coral/40 px-2.5 py-1.5 text-[11px] text-coral hover:bg-coral/10 lg:min-h-8"
            >
              Mark Out
            </button>
            <button
              type="button"
              onClick={() => saveClip()}
              className="min-h-10 rounded-md bg-gold px-2.5 py-1.5 text-[11px] font-semibold text-ink lg:min-h-8"
            >
              Save clip
            </button>
            <IconBtn title="Loop selection (/)" onClick={() => setLoop(!loopSelection)}>
              {loopSelection ? <Repeat className="h-4 w-4 text-gold" /> : <Repeat className="h-4 w-4" />}
            </IconBtn>
            <IconBtn
              title="Stop"
              onClick={() => {
                const video = videoRef.current;
                if (!video) return;
                video.pause();
                video.currentTime = inPoint ?? 0;
              }}
            >
              <Square className="h-3.5 w-3.5" />
            </IconBtn>
          </div>
        </div>
      </div>
    </section>
  );
}

function IconBtn({
  children,
  onClick,
  title,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md p-1.5 text-mute hover:bg-panel hover:text-paper lg:min-h-0 lg:min-w-0"
    >
      {children}
    </button>
  );
}
