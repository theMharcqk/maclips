import { create } from "zustand";
import { parseAspect, parseClipLength, parsePixels, type ClipLength } from "../lib/dimensions";
import { api, newClip, uploadSource, watchAnalyze, watchExport, watchYoutube } from "../lib/api";
import { DEFAULT_PROMPT } from "../lib/magic";
import { extractYouTubeUrl } from "../lib/youtube";
import type { AnalyzeJob, Clip, ExportAspect, ExportJob, ExportMode, ExportPixels, Project, Source, YoutubeJob } from "../types";

type Toast = { id: string; text: string; tone?: "ok" | "err" };

type EditorState = {
  sources: Source[];
  sourceId: string | null;
  source: Source | null;
  project: Project | null;
  selectedClipIds: string[];
  loopSelection: boolean;
  playbackRate: number;
  uploadProgress: number | null;
  exportJob: ExportJob | null;
  toasts: Toast[];
  shortcutsOpen: boolean;
  exportOpen: boolean;
  autoExport: boolean;
  captionsOn: boolean;
  exportAspect: ExportAspect;
  exportPixels: ExportPixels;
  autoLength: boolean;
  targetLength: ClipLength;
  autoFrame: boolean;
  analyzeJob: AnalyzeJob | null;
  youtubeJob: YoutubeJob | null;
  prompt: string;
  pathPrompt: string;
  loading: boolean;
  requestedSeek: number | null;
  loadSources: () => Promise<boolean>;
  selectSource: (id: string) => Promise<void>;
  importFiles: (files: FileList | File[]) => Promise<void>;
  importPath: (filePath: string) => Promise<void>;
  importUrl: (url: string) => Promise<void>;
  scanFolder: () => Promise<void>;
  removeSource: (id: string) => Promise<void>;
  setIn: (time: number) => void;
  setOut: (time: number) => void;
  setRange: (inPoint: number, outPoint: number) => void;
  saveClip: (title?: string) => void;
  updateClip: (id: string, patch: Partial<Clip>) => void;
  deleteClips: (ids: string[]) => void;
  selectClips: (ids: string[], additive?: boolean) => void;
  addMarker: (time: number) => void;
  setLoop: (on: boolean) => void;
  setRate: (rate: number) => void;
  toast: (text: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: string) => void;
  setShortcutsOpen: (open: boolean) => void;
  setExportOpen: (open: boolean) => void;
  startExport: (clipIds: string[], mode: ExportMode, aspect?: ExportAspect) => Promise<void>;
  setReframeX: (x: number) => void;
  setReframe: (x: number, y?: number, lock?: { x: number; y: number; w: number; h: number }, clipId?: string) => void;
  requestSeek: (time: number) => void;
  setPrompt: (prompt: string) => void;
  setAutoExport: (on: boolean) => void;
  setCaptionsOn: (on: boolean) => void;
  setExportAspect: (aspect: ExportAspect) => void;
  setExportPixels: (pixels: ExportPixels) => void;
  setAutoLength: (on: boolean) => void;
  setTargetLength: (seconds: ClipLength) => void;
  setAutoFrame: (on: boolean) => void;
  runPrompt: (prompt?: string) => Promise<void>;
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function persist(project: Project) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void api.saveProject(project).catch(() => undefined);
  }, 350);
}

export const useEditor = create<EditorState>((set, get) => ({
  sources: [],
  sourceId: null,
  source: null,
  project: null,
  selectedClipIds: [],
  loopSelection: true,
  playbackRate: 1,
  uploadProgress: null,
  exportJob: null,
  toasts: [],
  shortcutsOpen: false,
  exportOpen: false,
  autoExport: localStorage.getItem("maclips:autoExport") === "1",
  captionsOn: localStorage.getItem("maclips:captions") !== "0",
  exportAspect: parseAspect(localStorage.getItem("maclips:aspect")),
  exportPixels: parsePixels(localStorage.getItem("maclips:pixels")),
  autoLength: localStorage.getItem("maclips:autoLength") !== "0",
  targetLength: parseClipLength(localStorage.getItem("maclips:targetLength")),
  autoFrame: localStorage.getItem("maclips:autoFrame") !== "0",
  analyzeJob: null,
  youtubeJob: null,
  prompt: "",
  pathPrompt: "",
  loading: false,
  requestedSeek: null,
  requestSeek: (time) => set({ requestedSeek: time }),
  setReframeX: (x) => get().setReframe(x),
  setReframe: (x, y, lock, clipId) => {
    const { project, source, selectedClipIds } = get();
    if (!project) return;
    const reframeX = Math.min(1, Math.max(0, x));
    const reframeY = Math.min(1, Math.max(0, y ?? project.reframeY ?? 0.5));
    const ids = new Set(selectedClipIds);
    if (clipId) ids.add(clipId);
    const next = {
      ...project,
      reframeX,
      reframeY,
      clips: project.clips.map((clip) => {
        if (!ids.has(clip.id)) return clip;
        const track = lock && source
          ? [
              {
                t: 0,
                x: lock.x / source.width,
                y: lock.y / source.height,
                w: lock.w / source.width,
                h: lock.h / source.height,
              },
            ]
          : undefined;
        return {
          ...clip,
          reframeX,
          reframeY,
          track,
          trackLocked: true,
          updatedAt: new Date().toISOString(),
        };
      }),
    };
    set({ project: next });
    persist(next);
  },

  toast: (text, tone = "ok") => {
    const id = crypto.randomUUID();
    set((s) => ({ toasts: [...s.toasts, { id, text, tone }] }));
    setTimeout(() => get().dismissToast(id), 3200);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
  setExportOpen: (open) => set({ exportOpen: open }),
  setLoop: (on) => set({ loopSelection: on }),
  setRate: (rate) => set({ playbackRate: rate }),

  loadSources: async () => {
    try {
      const sources = await api.sources();
      if (!Array.isArray(sources)) {
        throw new Error("MaClips API returned an invalid library payload");
      }
      set({ sources });
      const { sourceId } = get();
      if (sourceId) {
        const source = sources.find((s) => s.id === sourceId) ?? null;
        set({ source });
      }
      return true;
    } catch {
      // Server may be restarting or this host is static-only; keep the current library.
      return false;
    }
  },

  selectSource: async (id) => {
    set({ loading: true, selectedClipIds: [] });
    const [source, project] = await Promise.all([api.source(id), api.project(id)]);
    set({ sourceId: id, source, project, loading: false, prompt: project.lastPrompt || get().prompt });
    localStorage.setItem("maclips:lastSource", id);
  },

  importFiles: async (files) => {
    const list = [...files].filter((f) => f.type.startsWith("video/") || /\.(mp4|mov|mkv|webm|m4v|avi)$/i.test(f.name));
    if (!list.length) {
      get().toast("Drop a video file to import", "err");
      return;
    }
    try {
      let last: Source | null = null;
      for (const file of list) {
        set({ uploadProgress: 0 });
        last = await uploadSource(file, (ratio) => set({ uploadProgress: ratio }));
      }
      set({ uploadProgress: null });
      await get().loadSources();
      if (last) {
        await get().selectSource(last.id);
        get().toast(`Imported ${last.name}`);
      }
    } catch (err) {
      set({ uploadProgress: null });
      get().toast(err instanceof Error ? err.message : "Import failed", "err");
    }
  },

  importPath: async (filePath) => {
    try {
      const source = await api.importPath(filePath);
      await get().loadSources();
      await get().selectSource(source.id);
      get().toast(`Imported ${source.name}`);
    } catch (err) {
      get().toast(err instanceof Error ? err.message : "Import failed", "err");
    }
  },

  importUrl: async (raw) => {
    const url = raw.trim();
    if (!url) {
      get().toast("Paste a YouTube or video URL", "err");
      return;
    }
    if (get().youtubeJob?.status === "queued" || get().youtubeJob?.status === "running") {
      get().toast("Already fetching a video", "err");
      return;
    }
    try {
      const job = await api.importYoutube(url);
      set({ youtubeJob: job });
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (err?: Error) => {
          if (settled) return;
          settled = true;
          clearInterval(poll);
          stop();
          if (err) reject(err);
          else resolve();
        };
        const apply = (next: YoutubeJob) => {
          set({ youtubeJob: next });
          if (next.status === "done") finish();
          if (next.status === "error") finish(new Error(next.message || next.error || "Download failed"));
        };
        const stop = watchYoutube(job.id, apply);
        const poll = setInterval(() => {
          void api.youtube(job.id).then(apply).catch(() => undefined);
        }, 1200);
      });
      const done = get().youtubeJob;
      set({ youtubeJob: null });
      await get().loadSources();
      if (done?.sourceId) {
        await get().selectSource(done.sourceId);
        get().toast(done.message || `Imported ${done.title ?? "video"}`);
      }
    } catch (err) {
      set({ youtubeJob: null });
      get().toast(err instanceof Error ? err.message : "Download failed", "err");
    }
  },

  scanFolder: async () => {
    const sources = await api.scan();
    set({ sources });
    get().toast("Media folder scanned");
  },

  removeSource: async (id) => {
    await api.deleteSource(id);
    const sources = (await api.sources()) as Source[];
    const next = get().sourceId === id ? (sources[0]?.id ?? null) : get().sourceId;
    set({ sources, sourceId: next, source: next ? sources.find((s) => s.id === next) ?? null : null });
    if (next) await get().selectSource(next);
    else set({ project: null });
  },

  setIn: (time) => {
    const { project, source } = get();
    if (!project || !source) return;
    const inPoint = Math.max(0, Math.min(time, source.duration));
    const outPoint =
      project.outPoint != null && project.outPoint > inPoint + 0.04 ? project.outPoint : null;
    const next = { ...project, inPoint, outPoint };
    set({ project: next });
    persist(next);
  },

  setOut: (time) => {
    const { project, source } = get();
    if (!project || !source) return;
    const outPoint = Math.max(0.05, Math.min(time, source.duration));
    const inPoint =
      project.inPoint != null && project.inPoint < outPoint - 0.04
        ? project.inPoint
        : Math.max(0, outPoint - 5);
    const next = { ...project, inPoint, outPoint };
    set({ project: next });
    persist(next);
  },

  setRange: (inPoint, outPoint) => {
    const { project, source } = get();
    if (!project || !source) return;
    const a = Math.max(0, Math.min(inPoint, outPoint));
    const b = Math.min(source.duration, Math.max(inPoint, outPoint));
    if (b - a < 0.04) return;
    const next = { ...project, inPoint: a, outPoint: b };
    set({ project: next });
    persist(next);
  },

  saveClip: (title) => {
    const { project, source } = get();
    if (!project || !source) return;
    const inPoint = project.inPoint ?? 0;
    const outPoint = project.outPoint ?? source.duration;
    if (outPoint - inPoint < 0.08) {
      get().toast("Mark a longer in/out range first", "err");
      return;
    }
    const n = project.clips.length + 1;
    const clip = newClip({
      title: title?.trim() || `Clip ${n}`,
      inPoint,
      outPoint,
    });
    const next = { ...project, clips: [...project.clips, clip] };
    set({ project: next, selectedClipIds: [clip.id] });
    persist(next);
    get().toast(`Saved “${clip.title}”`);
  },

  updateClip: (id, patch) => {
    const { project } = get();
    if (!project) return;
    const next = {
      ...project,
      clips: project.clips.map((c) =>
        c.id === id ? { ...c, ...patch, updatedAt: new Date().toISOString() } : c,
      ),
    };
    set({ project: next });
    persist(next);
  },

  deleteClips: (ids) => {
    const { project } = get();
    if (!project) return;
    const next = { ...project, clips: project.clips.filter((c) => !ids.includes(c.id)) };
    set({ project: next, selectedClipIds: [] });
    persist(next);
  },

  selectClips: (ids, additive) => {
    if (!additive) {
      set({ selectedClipIds: ids });
      const clip = get().project?.clips.find((c) => c.id === ids[0]);
      if (clip) {
        const { project } = get();
        if (!project) return;
        const next = {
          ...project,
          inPoint: clip.inPoint,
          outPoint: clip.outPoint,
          reframeX: clip.reframeX ?? project.reframeX,
          reframeY: clip.reframeY ?? project.reframeY,
        };
        set({ project: next, requestedSeek: clip.inPoint });
        persist(next);
      }
      return;
    }
    set((s) => {
      const setIds = new Set(s.selectedClipIds);
      for (const id of ids) {
        if (setIds.has(id)) setIds.delete(id);
        else setIds.add(id);
      }
      return { selectedClipIds: [...setIds] };
    });
  },

  addMarker: (time) => {
    const { project } = get();
    if (!project) return;
    const next = {
      ...project,
      markers: [
        ...project.markers,
        { id: crypto.randomUUID(), time, label: `Mark ${project.markers.length + 1}` },
      ],
    };
    set({ project: next });
    persist(next);
  },

  startExport: async (clipIds, mode, aspect) => {
    const { sourceId, exportAspect, exportPixels, captionsOn, autoFrame } = get();
    if (!sourceId || !clipIds.length) return;
    try {
      const job = await api.export(sourceId, clipIds, mode, aspect ?? exportAspect, captionsOn, exportPixels, autoFrame);
      set({ exportJob: job, exportOpen: false });
      watchExport(job.id, (next) => {
        set({ exportJob: next });
        if (next.status === "done") get().toast(next.message);
        if (next.status === "error") get().toast(next.message, "err");
      });
    } catch (err) {
      get().toast(err instanceof Error ? err.message : "Export failed", "err");
    }
  },

  setPrompt: (prompt) => set({ prompt }),
  setAutoExport: (on) => {
    localStorage.setItem("maclips:autoExport", on ? "1" : "0");
    set({ autoExport: on });
  },
  setCaptionsOn: (on) => {
    localStorage.setItem("maclips:captions", on ? "1" : "0");
    set({ captionsOn: on });
  },
  setExportAspect: (aspect) => {
    localStorage.setItem("maclips:aspect", aspect);
    set({ exportAspect: aspect });
  },
  setExportPixels: (pixels) => {
    localStorage.setItem("maclips:pixels", String(pixels));
    set({ exportPixels: pixels });
  },
  setAutoLength: (on) => {
    localStorage.setItem("maclips:autoLength", on ? "1" : "0");
    set({ autoLength: on });
  },
  setTargetLength: (seconds) => {
    localStorage.setItem("maclips:targetLength", String(seconds));
    set({ autoLength: false, targetLength: seconds });
  },
  setAutoFrame: (on) => {
    localStorage.setItem("maclips:autoFrame", on ? "1" : "0");
    set({ autoFrame: on });
  },
  runPrompt: async (prompt) => {
    const typed = get().prompt.trim();
    const fromBox = extractYouTubeUrl(typed);
    let text = (prompt ?? (fromBox.url ? fromBox.rest : typed)).trim();
    if (fromBox.url) {
      await get().importUrl(fromBox.url);
      if (!get().sourceId) return;
      if (!prompt) set({ prompt: fromBox.rest });
    }
    const { sourceId, autoExport, captionsOn, exportAspect, exportPixels, autoLength, targetLength, autoFrame } = get();
    if (!sourceId) {
      get().toast("Paste a YouTube URL in the bar, or drop a video first", "err");
      return;
    }
    if (!text) text = DEFAULT_PROMPT;
    set({ prompt: text });
    try {
      const job = await api.analyze(sourceId, text, autoExport, captionsOn, {
        aspect: exportAspect,
        pixels: exportPixels,
        autoLength,
        targetLength,
        autoFrame,
      });
      set({ analyzeJob: job });
      watchAnalyze(job.id, (next) => {
        set({ analyzeJob: next });
        if (next.status === "done") {
          void get().selectSource(sourceId);
          get().toast(next.message);
          if (next.exportJobId) {
            watchExport(next.exportJobId, (exportJob) => set({ exportJob }));
          }
        }
        if (next.status === "error") get().toast(next.message, "err");
      });
    } catch (err) {
      get().toast(err instanceof Error ? err.message : "Analyze failed", "err");
    }
  },
}));
