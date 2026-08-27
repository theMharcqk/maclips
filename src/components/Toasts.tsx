import { useEditor } from "../store/editor";

export function Toasts() {
  const toasts = useEditor((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 z-50 flex w-[min(24rem,calc(100%-1.5rem))] -translate-x-1/2 flex-col items-center gap-2 lg:bottom-6">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`max-w-full rounded-full px-4 py-2 text-center text-sm shadow-lg ${
            toast.tone === "err" ? "bg-coral text-ink" : "bg-gold text-ink"
          }`}
        >
          {toast.text}
        </div>
      ))}
    </div>
  );
}
