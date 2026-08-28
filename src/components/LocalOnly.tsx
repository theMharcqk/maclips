function isStaticPlaceholderHost() {
  const host = window.location.hostname.toLowerCase();
  return (
    host.endsWith(".workers.dev") ||
    host.endsWith(".pages.dev") ||
    host.endsWith(".netlify.app")
  );
}

export function isMaClipsLocal() {
  return !isStaticPlaceholderHost();
}

/** Shown on static hosts (Pages/Workers) where the clipping API cannot run. */
export function LocalOnly() {
  return (
    <div className="film-grain flex h-full flex-col items-center justify-center bg-ink px-6 text-center text-white">
      <div className="max-w-lg">
        <p className="font-sans text-4xl font-semibold tracking-tight text-gold sm:text-5xl">MaClips</p>
        <h1 className="mt-6 text-xl font-semibold sm:text-2xl">Runs on your computer or cloud server</h1>
        <p className="mt-3 text-sm leading-relaxed text-mute sm:text-base">
          Clipping needs ffmpeg, yt-dlp, and video storage. This static page is only a pointer — run the app on
          your machine or deploy to a cloud container host (e.g. Railway, Render, Fly.io).
        </p>
        <ol className="mt-8 space-y-3 text-left text-sm text-mute">
          <li>
            <span className="text-white">1.</span> On your PC, double-click <code className="text-gold">MaClips.cmd</code>{" "}
            (or run <code className="text-gold">npm run live</code>).
          </li>
          <li>
            <span className="text-white">2.</span> Open{" "}
            <a className="text-gold underline underline-offset-2" href="http://127.0.0.1:8787">
              http://127.0.0.1:8787
            </a>
          </li>
        </ol>
        <a
          className="mt-10 inline-flex rounded-xl bg-gold px-5 py-3 text-sm font-semibold text-ink transition hover:brightness-110"
          href="http://127.0.0.1:8787"
        >
          Open local MaClips
        </a>
      </div>
    </div>
  );
}
