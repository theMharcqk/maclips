import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { canPanHorizontally, canPanVertically, cropFromTrack, cropWindow } from "../lib/crop";
import { getPreset } from "../lib/dimensions";
import { useEditor } from "../store/editor";

type Props = {
  videoRef: RefObject<HTMLVideoElement | null>;
};

export function CropOverlay({ videoRef }: Props) {
  const source = useEditor((s) => s.source);
  const project = useEditor((s) => s.project);
  const selectedClipIds = useEditor((s) => s.selectedClipIds);
  const reframeX = project?.reframeX ?? 0.5;
  const reframeY = project?.reframeY ?? 0.5;
  const setReframe = useEditor((s) => s.setReframe);
  const aspect = useEditor((s) => s.exportAspect);
  const autoFrame = useEditor((s) => s.autoFrame);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    w: number;
    h: number;
    moved: boolean;
  } | null>(null);
  const [time, setTime] = useState(0);
  const [, setTick] = useState(0);

  useEffect(() => {
    const video = videoRef.current;
    const wrap = wrapRef.current;
    if (!video || !wrap) return;
    const refresh = () => {
      setTime(video.currentTime);
      setTick((n) => n + 1);
    };
    let raf = 0;
    const tick = () => {
      if (!video.paused) setTime(video.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    video.addEventListener("loadedmetadata", refresh);
    video.addEventListener("seeked", refresh);
    video.addEventListener("pause", refresh);
    const ro = new ResizeObserver(refresh);
    ro.observe(video);
    ro.observe(wrap);
    refresh();
    return () => {
      cancelAnimationFrame(raf);
      video.removeEventListener("loadedmetadata", refresh);
      video.removeEventListener("seeked", refresh);
      video.removeEventListener("pause", refresh);
      ro.disconnect();
    };
  }, [videoRef, source?.id]);

  if (!source) return null;

  const selected = project?.clips.find((c) => c.id === selectedClipIds[0]);
  const playheadClip =
    selected ??
    project?.clips.find((c) => time >= c.inPoint - 0.05 && time <= c.outPoint + 0.05);
  const liveTrack = Boolean(autoFrame && playheadClip?.track?.length && !playheadClip.trackLocked && aspect !== "original");
  const frozenTrack = Boolean(playheadClip?.trackLocked && playheadClip.track?.length);
  const crop =
    (liveTrack || frozenTrack) && playheadClip?.track
      ? cropFromTrack(
          source.width,
          source.height,
          playheadClip.track,
          liveTrack ? Math.max(0, time - playheadClip.inPoint) : 0,
        )
      : cropWindow(source.width, source.height, aspect, reframeX, reframeY);
  const sx = 100 / source.width;
  const sy = 100 / source.height;
  const left = crop.x * sx;
  const top = crop.y * sy;
  const width = crop.w * sx;
  const height = crop.h * sy;
  const panX = canPanHorizontally(source.width, source.height, aspect, crop.w);
  const panY = canPanVertically(source.height, crop.h);
  const pannable = panX || panY;
  const preset = getPreset(aspect);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    drag.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: crop.x,
      originY: crop.y,
      w: crop.w,
      h: crop.h,
      moved: false,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || !source || !pannable) return;
    const box = wrapRef.current?.getBoundingClientRect();
    if (!box) return;
    const scaleX = source.width / Math.max(1, box.width);
    const scaleY = source.height / Math.max(1, box.height);
    const dx = (e.clientX - drag.current.startX) * scaleX;
    const dy = (e.clientY - drag.current.startY) * scaleY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.current.moved = true;
    const maxX = Math.max(0, source.width - drag.current.w);
    const maxY = Math.max(0, source.height - drag.current.h);
    const next = {
      x: panX ? Math.min(maxX, Math.max(0, drag.current.originX + dx)) : drag.current.originX,
      y: panY ? Math.min(maxY, Math.max(0, drag.current.originY + dy)) : drag.current.originY,
      w: drag.current.w,
      h: drag.current.h,
    };
    setReframe(maxX > 1 ? next.x / maxX : 0.5, maxY > 1 ? next.y / maxY : 0.5, next, playheadClip?.id);
  };

  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play();
    else video.pause();
  };

  return (
    <div ref={wrapRef} className="pointer-events-none absolute inset-0">
      <div className="absolute inset-y-0 left-0 bg-black/55" style={{ width: `${left}%` }} />
      <div className="absolute inset-y-0 right-0 bg-black/55" style={{ width: `${Math.max(0, 100 - left - width)}%` }} />
      <div
        className="absolute left-0 right-0 bg-black/55"
        style={{ top: 0, height: `${top}%`, left: `${left}%`, width: `${width}%` }}
      />
      <div
        className="absolute bg-black/55"
        style={{
          bottom: 0,
          height: `${Math.max(0, 100 - top - height)}%`,
          left: `${left}%`,
          width: `${width}%`,
        }}
      />
      <div
        className={`absolute border-2 border-gold ${
          pannable ? "pointer-events-auto cursor-grab active:cursor-grabbing" : "pointer-events-auto cursor-pointer"
        }`}
        style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => {
          const wasDrag = drag.current?.moved;
          drag.current = null;
          if (!wasDrag) togglePlayback();
        }}
      >
        <div className="absolute left-1/2 top-2 -translate-x-1/2 rounded-full bg-gold px-2 py-0.5 font-mono text-[10px] font-semibold text-ink">
          {preset.label}
          {liveTrack ? " · track" : frozenTrack ? " · locked" : ""}
        </div>
        {panX && (
          <>
            <div className="absolute inset-y-8 left-0 w-1 bg-gold/80" />
            <div className="absolute inset-y-8 right-0 w-1 bg-gold/80" />
          </>
        )}
        {panY && (
          <>
            <div className="absolute inset-x-8 top-0 h-1 bg-gold/80" />
            <div className="absolute inset-x-8 bottom-0 h-1 bg-gold/80" />
          </>
        )}
      </div>
    </div>
  );
}
