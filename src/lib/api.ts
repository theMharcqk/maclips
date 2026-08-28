import type {
  AnalyzeJob,
  Clip,
  ExportAspect,
  ExportJob,
  ExportMode,
  ExportPixels,
  Project,
  Source,
  Transcript,
  YoutubeJob,
} from "../types";

export const API_BASE = String(import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

export function apiUrl(path: string) {
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path}`;
}

async function parseJson<T>(resPromise: Promise<Response>): Promise<T> {
  try {
    const res = await resPromise;
    const ct = res.headers.get("content-type") ?? "";
    const text = await res.text();
    const trimmed = text.trim();
    const looksHtml = /text\/html/i.test(ct) || /^<!doctype html|^<html/i.test(trimmed);

    // Non-API hosts often return HTML (or 405) for /api/* — never treat that as JSON {}.
    if (looksHtml || res.status === 405) {
      throw new Error("Can't reach the MaClips server. Start it with MaClips.cmd or npm run live.");
    }

    let data: unknown = null;
    if (trimmed) {
      try {
        data = JSON.parse(trimmed);
      } catch {
        throw new Error(
          res.ok
            ? "Invalid JSON from MaClips server"
            : res.statusText?.trim() || `Request failed (${res.status})`,
        );
      }
    } else {
      data = {};
    }

    if (!res.ok) {
      const message =
        (data as { error?: string }).error ||
        res.statusText?.trim() ||
        `Request failed (${res.status})`;
      throw new Error(message);
    }
    return data as T;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Request failed";
    if (/failed to fetch|networkerror|load failed|econnrefused/i.test(message)) {
      throw new Error("Can't reach the MaClips server. Start it with MaClips.cmd or npm run live.");
    }
    throw err instanceof Error ? err : new Error(message);
  }
}

async function requestJson<T>(input: string, init?: RequestInit, retries = 4): Promise<T> {
  let last: Error | null = null;
  for (let i = 0; i < retries; i++) {
    try {
      return await parseJson<T>(fetch(apiUrl(input), init));
    } catch (err) {
      last = err instanceof Error ? err : new Error("Request failed");
      const retryable = /Can't reach|502|restarting/i.test(last.message);
      if (!retryable || i === retries - 1) throw last;
      await new Promise((resolve) => setTimeout(resolve, 280 * (i + 1)));
    }
  }
  throw last ?? new Error("Request failed");
}

export const api = {
  health() {
    return requestJson<{
      ok: boolean;
      mediaDir: string;
      exportsDir: string;
      engines?: { asr: string; whisperx: boolean; ollama: boolean };
    }>("/api/health");
  },
  sources() {
    return requestJson<Source[]>("/api/sources");
  },
  source(id: string) {
    return requestJson<Source>(`/api/sources/${id}`);
  },
  scan() {
    return requestJson<Source[]>("/api/sources/scan", { method: "POST" });
  },
  importPath(filePath: string) {
    return requestJson<Source>("/api/sources/import-path", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: filePath }),
    });
  },
  importYoutube(url: string) {
    return requestJson<YoutubeJob>("/api/sources/youtube", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
  },
  youtube(id: string) {
    return requestJson<YoutubeJob>(`/api/youtube/${id}`);
  },
  analyzeJob(id: string) {
    return requestJson<AnalyzeJob>(`/api/analyze/${id}`);
  },
  exportJob(id: string) {
    return requestJson<ExportJob>(`/api/export/${id}`);
  },
  deleteSource(id: string) {
    return requestJson<{ ok: boolean }>(`/api/sources/${id}`, { method: "DELETE" });
  },
  project(sourceId: string) {
    return requestJson<Project>(`/api/projects/${sourceId}`);
  },
  saveProject(project: Project) {
    return requestJson<Project>(`/api/projects/${project.sourceId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(project),
    });
  },
  openFolder(which: "media" | "exports") {
    return requestJson<{ ok: boolean; path: string }>("/api/folders/open", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ which }),
    });
  },
  export(
    sourceId: string,
    clipIds: string[],
    mode: ExportMode,
    aspect: ExportAspect = "vertical",
    captions = true,
    pixels: ExportPixels = 1080,
    autoFrame = true,
  ) {
    return requestJson<ExportJob>("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceId, clipIds, mode, aspect, captions, pixels, autoFrame }),
    });
  },
  analyze(
    sourceId: string,
    prompt: string,
    autoExport: boolean,
    captions = true,
    opts?: {
      aspect?: ExportAspect;
      pixels?: ExportPixels;
      autoLength?: boolean;
      targetLength?: number;
      autoFrame?: boolean;
    },
  ) {
    return requestJson<AnalyzeJob>("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceId,
        prompt,
        autoExport,
        captions,
        aspect: opts?.aspect ?? "vertical",
        pixels: opts?.pixels ?? 1080,
        autoLength: opts?.autoLength !== false,
        targetLength: opts?.targetLength ?? 20,
        autoFrame: opts?.autoFrame !== false,
      }),
    });
  },
  transcript(sourceId: string) {
    return requestJson<Transcript>(`/api/transcript/${sourceId}`);
  },
};

export function mediaUrl(id: string) {
  return apiUrl(`/api/sources/${id}/media`);
}

export function waveformUrl(id: string) {
  return apiUrl(`/api/sources/${id}/waveform?v=1`);
}

export function thumbUrl(id: string, n: number) {
  return apiUrl(`/api/sources/${id}/thumbs/${String(n).padStart(3, "0")}`);
}

export function uploadSource(file: File, onProgress: (ratio: number) => void) {
  return new Promise<Source>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl("/api/sources/upload"));
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      const text = xhr.responseText?.trim() ?? "";
      const looksHtml = /^<!doctype html|^<html/i.test(text);
      if (looksHtml || xhr.status === 405) {
        reject(new Error("Can't reach the MaClips server. Start it with MaClips.cmd or npm run live."));
        return;
      }
      try {
        const data = text ? JSON.parse(text) : {};
        if (xhr.status >= 200 && xhr.status < 300) resolve(data as Source);
        else reject(new Error((data as { error?: string }).error || `Upload failed (${xhr.status})`));
      } catch {
        reject(new Error(xhr.status ? `Upload failed (${xhr.status})` : "Upload failed"));
      }
    };
    xhr.onerror = () =>
      reject(new Error("Can't reach the MaClips server. Start it with MaClips.cmd or npm run live."));
    const body = new FormData();
    body.append("file", file);
    xhr.send(body);
  });
}

function watchJob<T extends { status: string }>(
  streamPath: string,
  poll: () => Promise<T>,
  onJob: (job: T) => void,
) {
  const es = new EventSource(apiUrl(streamPath));
  let stopped = false;
  const finish = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    es.close();
  };
  const apply = (job: T) => {
    onJob(job);
    if (job.status === "done" || job.status === "error") finish();
  };
  es.onmessage = (ev) => {
    try {
      apply(JSON.parse(ev.data) as T);
    } catch {
      /* ignore malformed frames */
    }
  };
  const timer = setInterval(() => {
    if (stopped) return;
    void poll().then(apply).catch(() => undefined);
  }, 1400);
  return finish;
}

export function watchExport(jobId: string, onJob: (job: ExportJob) => void) {
  return watchJob(`/api/export/${jobId}/stream`, () => api.exportJob(jobId), onJob);
}

export function watchAnalyze(jobId: string, onJob: (job: AnalyzeJob) => void) {
  return watchJob(`/api/analyze/${jobId}/stream`, () => api.analyzeJob(jobId), onJob);
}

export function watchYoutube(jobId: string, onJob: (job: YoutubeJob) => void) {
  return watchJob(`/api/youtube/${jobId}/stream`, () => api.youtube(jobId), onJob);
}

export function newClip(partial: Partial<Clip> & Pick<Clip, "inPoint" | "outPoint">): Clip {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    title: partial.title ?? "",
    notes: partial.notes ?? "",
    tags: partial.tags ?? [],
    inPoint: partial.inPoint,
    outPoint: partial.outPoint,
    createdAt: now,
    updatedAt: now,
    origin: partial.origin ?? "manual",
    score: partial.score,
    reason: partial.reason,
    quote: partial.quote,
    hashtags: partial.hashtags,
    reframeX: partial.reframeX,
    reframeY: partial.reframeY,
    track: partial.track,
    trackLocked: partial.trackLocked,
    captioned: partial.captioned,
  };
}
