import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { thumbUrl, waveformUrl } from "../lib/api";
import { clamp, formatTimecode } from "../lib/time";
import { useEditor } from "../store/editor";

type Props = {
  videoRef: RefObject<HTMLVideoElement | null>;
};

type Drag =
  | { kind: "playhead" }
  | { kind: "in" }
  | { kind: "out" }
  | { kind: "marquee"; start: number }
  | { kind: "pan"; startX: number; viewStart: number };

export function Timeline({ videoRef }: Props) {
  const source = useEditor((s) => s.source);
  const project = useEditor((s) => s.project);
  const selectedClipIds = useEditor((s) => s.selectedClipIds);
  const setRange = useEditor((s) => s.setRange);
  const setIn = useEditor((s) => s.setIn);
  const setOut = useEditor((s) => s.setOut);
  const selectClips = useEditor((s) => s.selectClips);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [zoom, setZoom] = useState(1);
  const [viewStart, setViewStart] = useState(0);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [time, setTime] = useState(0);
  const drag = useRef<Drag | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [source?.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let raf = 0;
    const tick = () => {
      setTime(video.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [videoRef, source?.id]);

  useEffect(() => {
    setZoom(1);
    setViewStart(0);
  }, [source?.id]);

  const duration = source?.duration || 1;
  const viewSpan = duration / zoom;
  const pxPerSecond = width / viewSpan;

  const timeAt = (clientX: number) => {
    const rect = wrapRef.current!.getBoundingClientRect();
    return clamp(viewStart + (clientX - rect.left) / pxPerSecond, 0, duration);
  };

  const xAt = (t: number) => (t - viewStart) * pxPerSecond;

  const seek = (t: number) => {
    const video = videoRef.current;
    if (video) video.currentTime = t;
  };

  const keepPlayheadVisible = (t: number) => {
    if (t < viewStart) setViewStart(clamp(t - viewSpan * 0.1, 0, Math.max(0, duration - viewSpan)));
    if (t > viewStart + viewSpan) {
      setViewStart(clamp(t - viewSpan * 0.85, 0, Math.max(0, duration - viewSpan)));
    }
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!video || video.paused) return;
    keepPlayheadVisible(time);
  }, [time, videoRef]);

  const ticks = useMemo(() => {
    const step = niceStep(viewSpan);
    const start = Math.floor(viewStart / step) * step;
    const out: number[] = [];
    for (let t = start; t <= viewStart + viewSpan + step; t += step) out.push(t);
    return out;
  }, [viewStart, viewSpan]);

  const thumbs = source?.thumbsReady ? source.thumbCount : 0;

  if (!source || !project) {
    return <div ref={wrapRef} className="h-[120px] border-t border-line bg-panel lg:h-[168px]" />;
  }

  const inPoint = project.inPoint;
  const outPoint = project.outPoint;

  return (
    <div className="shrink-0 border-t border-line bg-panel">
      <div className="flex items-center justify-between px-3 py-1 text-[10px] uppercase tracking-[0.14em] text-mute">
        <span>Timeline</span>
        <span className="hidden normal-case tracking-normal lg:inline">
          scroll to zoom · drag to scrub · shift-drag to set range
        </span>
      </div>
      <div
        ref={wrapRef}
        className="relative h-[120px] touch-none select-none overflow-hidden lg:h-[148px]"
        onWheel={(e) => {
          e.preventDefault();
          const t = timeAt(e.clientX);
          const nextZoom = clamp(zoom * (e.deltaY < 0 ? 1.18 : 0.85), 1, 80);
          const nextSpan = duration / nextZoom;
          const ratio = (t - viewStart) / viewSpan;
          const nextStart = clamp(t - ratio * nextSpan, 0, Math.max(0, duration - nextSpan));
          setZoom(nextZoom);
          setViewStart(nextStart);
        }}
        onPointerDown={(e) => {
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
          const t = timeAt(e.clientX);
          if (e.shiftKey) {
            drag.current = { kind: "marquee", start: t };
            return;
          }
          if (e.altKey || e.button === 1) {
            drag.current = { kind: "pan", startX: e.clientX, viewStart };
            return;
          }
          if (inPoint != null && Math.abs(xAt(inPoint) - (e.clientX - wrapRef.current!.getBoundingClientRect().left)) < 16) {
            drag.current = { kind: "in" };
            return;
          }
          if (outPoint != null && Math.abs(xAt(outPoint) - (e.clientX - wrapRef.current!.getBoundingClientRect().left)) < 16) {
            drag.current = { kind: "out" };
            return;
          }
          drag.current = { kind: "playhead" };
          seek(t);
        }}
        onPointerMove={(e) => {
          setHoverX(e.clientX);
          const t = timeAt(e.clientX);
          const d = drag.current;
          if (!d) return;
          if (d.kind === "playhead") seek(t);
          if (d.kind === "in") setIn(t);
          if (d.kind === "out") setOut(t);
          if (d.kind === "marquee") setRange(d.start, t);
          if (d.kind === "pan") {
            const dt = (d.startX - e.clientX) / pxPerSecond;
            setViewStart(clamp(d.viewStart + dt, 0, Math.max(0, duration - viewSpan)));
          }
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerLeave={() => setHoverX(null)}
      >
        <div className="absolute inset-x-0 top-0 h-5">
          {ticks.map((t) => (
            <div key={t} className="absolute top-0 h-full" style={{ left: xAt(t) }}>
              <div className="h-2 w-px bg-line" />
              <div className="ml-1 font-mono text-[9px] text-mute">{formatTimecode(t, false)}</div>
            </div>
          ))}
        </div>

        <div className="absolute inset-x-0 top-5 h-9 bg-ink">
          {thumbs > 0 &&
            Array.from({ length: thumbs }, (_, i) => {
              const t = (i / Math.max(thumbs - 1, 1)) * duration;
              const x = xAt(t);
              const w = Math.max(24, (duration / thumbs) * pxPerSecond);
              if (x + w < 0 || x > width) return null;
              return (
                <img
                  key={i}
                  src={thumbUrl(source.id, i + 1)}
                  alt=""
                  draggable={false}
                  className="absolute top-0 h-9 object-cover opacity-90"
                  style={{ left: x, width: w }}
                />
              );
            })}
        </div>

        <div
          className="absolute inset-x-0 top-14 h-14 bg-ink-2"
          style={
            source.waveformReady
              ? {
                  backgroundImage: `url(${waveformUrl(source.id)})`,
                  backgroundSize: `${duration * pxPerSecond}px 100%`,
                  backgroundPosition: `${-viewStart * pxPerSecond}px 0`,
                  backgroundRepeat: "no-repeat",
                }
              : undefined
          }
        />

        <div className="absolute inset-x-0 bottom-2 top-[110px] hidden lg:block">
          {project.clips.map((clip, i) => {
            const left = xAt(clip.inPoint);
            const w = Math.max(4, (clip.outPoint - clip.inPoint) * pxPerSecond);
            const selected = selectedClipIds.includes(clip.id);
            return (
              <button
                type="button"
                key={clip.id}
                title={clip.title}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  selectClips([clip.id], e.shiftKey);
                  seek(clip.inPoint);
                }}
                className={`absolute h-6 overflow-hidden rounded-sm px-1 text-left font-medium text-[10px] leading-6 ${
                  selected ? "bg-gold text-ink" : "bg-teal/80 text-ink"
                }`}
                style={{ left, width: w, top: i % 2 === 0 ? 0 : 10 }}
              >
                <span className="block truncate">{clip.title}</span>
              </button>
            );
          })}
        </div>

        {inPoint != null && outPoint != null && (
          <div
            className="range-gold pointer-events-none absolute bottom-0 top-5 border-x border-gold/70"
            style={{ left: xAt(inPoint), width: Math.max(2, (outPoint - inPoint) * pxPerSecond) }}
          />
        )}
        {inPoint != null && (
          <Handle x={xAt(inPoint)} color="bg-teal" label="I" />
        )}
        {outPoint != null && (
          <Handle x={xAt(outPoint)} color="bg-coral" label="O" />
        )}

        {project.markers.map((marker) => (
          <div
            key={marker.id}
            className="pointer-events-none absolute bottom-0 top-5 w-px bg-gold/70"
            style={{ left: xAt(marker.time) }}
          />
        ))}

        <div
          className="pointer-events-none absolute bottom-0 top-0 z-10 w-px bg-paper"
          style={{ left: xAt(time) }}
        >
          <div className="absolute -left-1.5 top-0 h-0 w-0 border-x-[6px] border-t-[8px] border-x-transparent border-t-paper" />
        </div>

        {hoverX != null && drag.current == null && (
          <div
            className="pointer-events-none absolute top-1 hidden font-mono text-[10px] text-gold lg:block"
            style={{ left: clamp(hoverX - wrapRef.current!.getBoundingClientRect().left, 8, width - 80) }}
          >
            {formatTimecode(timeAt(hoverX))}
          </div>
        )}
      </div>
    </div>
  );
}

function Handle({ x, color, label }: { x: number; color: string; label: string }) {
  return (
    <div className="absolute bottom-0 top-5 z-20 w-6 -translate-x-3 lg:w-3 lg:-translate-x-1.5" style={{ left: x }}>
      <div className={`mx-auto h-full w-0.5 ${color}`} />
      <div className={`absolute left-1/2 top-0 -translate-x-1/2 rounded px-1 font-mono text-[9px] text-ink ${color}`}>
        {label}
      </div>
    </div>
  );
}

function niceStep(span: number) {
  const raw = span / 8;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  if (n < 1.5) return pow;
  if (n < 3.5) return 2 * pow;
  if (n < 7.5) return 5 * pow;
  return 10 * pow;
}
