import { Clapperboard, FolderOpen, Scissors } from "lucide-react";
import { useEditor } from "../store/editor";

export type MobilePane = "library" | "cut" | "clips";

export function MobileNav({ pane, onPane }: { pane: MobilePane; onPane: (pane: MobilePane) => void }) {
  const clipCount = useEditor((s) => s.project?.clips.length ?? 0);
  const sourceCount = useEditor((s) => (Array.isArray(s.sources) ? s.sources.length : 0));

  const tabs: { id: MobilePane; label: string; icon: typeof FolderOpen; badge?: number }[] = [
    { id: "library", label: "Library", icon: FolderOpen, badge: sourceCount || undefined },
    { id: "cut", label: "Cut", icon: Scissors },
    { id: "clips", label: "Clips", icon: Clapperboard, badge: clipCount || undefined },
  ];

  return (
    <nav className="grid shrink-0 grid-cols-3 border-t border-line bg-ink-2 pb-[max(0.35rem,env(safe-area-inset-bottom))] lg:hidden">
      {tabs.map((tab) => {
        const active = pane === tab.id;
        const Icon = tab.icon;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onPane(tab.id)}
            className={`relative flex min-h-12 flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              active ? "text-gold" : "text-mute"
            }`}
          >
            <Icon className="h-5 w-5" />
            {tab.label}
            {tab.badge != null && (
              <span className="absolute right-[22%] top-1 rounded-full bg-gold px-1.5 text-[9px] font-semibold text-ink">
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
