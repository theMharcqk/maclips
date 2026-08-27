import { useEffect, type RefObject } from "react";
import { useEditor } from "../store/editor";
import { frameStep } from "../lib/time";

type Opts = {
  videoRef: RefObject<HTMLVideoElement | null>;
  getTime: () => number;
};

export function useHotkeys({ videoRef, getTime }: Opts) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable;
      const video = videoRef.current;
      const state = useEditor.getState();
      const source = state.source;
      const project = state.project;
      if (!video || !source) {
        if (e.key === "?" && !typing) {
          e.preventDefault();
          state.setShortcutsOpen(true);
        }
        return;
      }

      if (typing) return;

      const t = getTime();
      const fps = source.fps || 30;
      const duration = source.duration;

      const seek = (next: number) => {
        video.currentTime = Math.max(0, Math.min(duration, next));
      };

      const key = e.key;
      const withShift = e.shiftKey;

      if (key === " " || key === "k" || key === "K") {
        e.preventDefault();
        if (video.paused) void video.play();
        else video.pause();
        return;
      }
      if (key === "j" || key === "J") {
        e.preventDefault();
        const rates = [0.25, 0.5, 1, 1.5, 2, 4];
        const i = rates.findIndex((r) => r >= state.playbackRate - 0.01);
        const next = rates[Math.max(0, (i < 0 ? rates.length - 1 : i) - 1)];
        state.setRate(next);
        video.playbackRate = next;
        return;
      }
      if (key === "l" || key === "L") {
        e.preventDefault();
        const rates = [0.25, 0.5, 1, 1.5, 2, 4];
        const i = rates.findIndex((r) => r >= state.playbackRate - 0.01);
        const next = rates[Math.min(rates.length - 1, (i < 0 ? 0 : i) + 1)];
        state.setRate(next);
        video.playbackRate = next;
        if (video.paused) void video.play();
        return;
      }
      if (key === "ArrowLeft") {
        e.preventDefault();
        seek(withShift ? t - 1 : e.altKey ? t - 10 : frameStep(t, fps, -1));
        return;
      }
      if (key === "ArrowRight") {
        e.preventDefault();
        seek(withShift ? t + 1 : e.altKey ? t + 10 : frameStep(t, fps, 1));
        return;
      }
      if (key === "," ) {
        e.preventDefault();
        seek(frameStep(t, fps, -1));
        return;
      }
      if (key === ".") {
        e.preventDefault();
        seek(frameStep(t, fps, 1));
        return;
      }
      if (key === "Home") {
        e.preventDefault();
        seek(0);
        return;
      }
      if (key === "End") {
        e.preventDefault();
        seek(duration);
        return;
      }
      if (key === "i" || key === "I") {
        e.preventDefault();
        if (withShift && project?.inPoint != null) seek(project.inPoint);
        else state.setIn(t);
        return;
      }
      if (key === "o" || key === "O") {
        e.preventDefault();
        if (withShift && project?.outPoint != null) seek(project.outPoint);
        else state.setOut(t);
        return;
      }
      if (key === "Enter") {
        e.preventDefault();
        state.saveClip();
        return;
      }
      if (key === "m" || key === "M") {
        e.preventDefault();
        state.addMarker(t);
        return;
      }
      if (key === "/") {
        e.preventDefault();
        state.setLoop(!state.loopSelection);
        return;
      }
      if (key === "[" && project?.inPoint != null) {
        e.preventDefault();
        state.setIn(withShift ? project.inPoint - 1 : frameStep(project.inPoint, fps, -1));
        return;
      }
      if (key === "]" && project?.inPoint != null) {
        e.preventDefault();
        state.setIn(withShift ? project.inPoint + 1 : frameStep(project.inPoint, fps, 1));
        return;
      }
      if ((key === "Delete" || key === "Backspace") && state.selectedClipIds.length) {
        e.preventDefault();
        state.deleteClips(state.selectedClipIds);
        return;
      }
      if ((key === "e" || key === "E") && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        state.setExportOpen(true);
        return;
      }
      if (key === "?" || (key === "/" && withShift)) {
        e.preventDefault();
        state.setShortcutsOpen(true);
        return;
      }
      if (key === "Escape") {
        state.setShortcutsOpen(false);
        state.setExportOpen(false);
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [getTime, videoRef]);
}
