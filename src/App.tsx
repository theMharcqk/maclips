import { useCallback, useEffect, useRef, useState } from "react";
import { ClipDock } from "./components/ClipDock";
import { EmptyState } from "./components/EmptyState";
import { ExportDialog } from "./components/ExportDialog";
import { Library } from "./components/Library";
import { isMaClipsLocal, LocalOnly } from "./components/LocalOnly";
import { MobileNav, type MobilePane } from "./components/MobileNav";
import { Player } from "./components/Player";
import { ProcessingOverlay } from "./components/ProcessingOverlay";
import { PromptBar } from "./components/PromptBar";
import { Shortcuts } from "./components/Shortcuts";
import { StatusBar } from "./components/StatusBar";
import { Timeline } from "./components/Timeline";
import { Toasts } from "./components/Toasts";
import { TopBar } from "./components/TopBar";
import { useHotkeys } from "./hooks/useHotkeys";
import { mediaUrl } from "./lib/api";
import { useEditor } from "./store/editor";

export default function App() {
  if (!isMaClipsLocal()) return <LocalOnly />;
  return <AppLocal />;
}

function AppLocal() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const source = useEditor((s) => s.source);
  const loadSources = useEditor((s) => s.loadSources);
  const selectSource = useEditor((s) => s.selectSource);
  const importFiles = useEditor((s) => s.importFiles);
  const [dragging, setDragging] = useState(false);
  const [pane, setPane] = useState<MobilePane>("cut");

  const getTime = useCallback(() => videoRef.current?.currentTime ?? 0, []);
  useHotkeys({ videoRef, getTime });

  useEffect(() => {
    void (async () => {
      try {
        const ok = await loadSources();
        if (!ok) {
          useEditor.getState().toast(
            "Can't reach the MaClips server. Start it with MaClips.cmd or npm run live.",
            "err",
          );
          return;
        }
        const last = localStorage.getItem("maclips:lastSource");
        const sources = useEditor.getState().sources;
        if (!Array.isArray(sources) || sources.length === 0) return;
        const id = last && sources.some((s) => s.id === last) ? last : sources[0]?.id;
        if (id) await selectSource(id);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Can't reach the MaClips server yet.";
        useEditor.getState().toast(message, "err");
      }
    })();
  }, [loadSources, selectSource]);

  useEffect(() => {
    if (!source?.id || (source.thumbsReady && source.waveformReady)) return;
    const t = setInterval(() => void loadSources(), 1200);
    return () => clearInterval(t);
  }, [loadSources, source?.id, source?.thumbsReady, source?.waveformReady]);

  return (
    <div
      className="film-grain flex h-full flex-col pt-[env(safe-area-inset-top)]"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files.length) void importFiles(e.dataTransfer.files);
      }}
    >
      <TopBar />
      <div className={pane === "cut" ? "contents" : "hidden lg:contents"}>
        <PromptBar />
      </div>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Library
          className={pane === "library" ? "flex min-h-0 w-full flex-1 lg:flex lg:w-72 lg:flex-none" : "hidden lg:flex"}
          onPicked={() => setPane("cut")}
        />
        <div className={`relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${pane === "cut" ? "flex" : "hidden lg:flex"}`}>
          {source ? (
            <>
              <Player videoRef={videoRef} src={mediaUrl(source.id)} />
              <Timeline videoRef={videoRef} />
            </>
          ) : (
            <EmptyState onPick={() => fileRef.current?.click()} />
          )}
          <ProcessingOverlay />
        </div>
        <ClipDock
          className={pane === "clips" ? "flex min-h-0 w-full flex-1 lg:flex lg:w-80 lg:flex-none" : "hidden lg:flex"}
        />
      </div>
      <StatusBar />
      <MobileNav pane={pane} onPane={setPane} />
      <ExportDialog />
      <Shortcuts />
      <Toasts />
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
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-ink/70 p-6">
          <div className="rounded-2xl border border-gold bg-panel px-8 py-6 text-center">
            <div className="text-lg font-semibold">Drop to import</div>
            <div className="mt-1 text-sm text-mute">The file is copied into your MaClips library</div>
          </div>
        </div>
      )}
    </div>
  );
}
