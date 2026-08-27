export function EmptyState({ onPick }: { onPick: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center overflow-y-auto px-4 py-8 text-center lg:px-8">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gold text-ink lg:mb-6 lg:h-16 lg:w-16">
        <span className="font-semibold">Ma</span>
      </div>
      <h1 className="mb-2 text-2xl font-semibold tracking-tight lg:text-3xl">Tell it what to clip</h1>
      <p className="mb-6 max-w-md text-sm leading-6 text-mute lg:mb-8">
        Use the bar above: paste a YouTube URL, then tap Funny, Educational, Viral, or Topics — or type your own prompt and
        hit Find clips.
      </p>
      <button
        type="button"
        onClick={onPick}
        className="min-h-11 rounded-lg border border-line px-4 py-2 text-sm text-mute hover:border-gold/50 hover:text-paper"
      >
        Or open a video file
      </button>
    </div>
  );
}
