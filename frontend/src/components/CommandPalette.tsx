import {
  BarChart3,
  Compass,
  Film,
  Globe,
  Moon,
  Search,
  Send,
  Settings,
  Sun,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "../store/useAppStore";

interface ActionItem {
  id: string;
  label: string;
  hint: string;
  icon: typeof Compass;
  run: () => void;
}

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActiveView,
    toggleTheme,
    theme,
    setServiceMode,
    setCampaignInitialTab,
  } = useAppStore();
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!commandPaletteOpen) setQuery("");
  }, [commandPaletteOpen]);

  const actions: ActionItem[] = useMemo(
    () => [
      {
        id: "nav-discover",
        label: "Go to Discover (Lead Scraper)",
        hint: "Ctrl+1",
        icon: Compass,
        run: () => setActiveView("discover"),
      },
      {
        id: "nav-leads",
        label: "Go to Leads CRM Table",
        hint: "Ctrl+2",
        icon: Users,
        run: () => setActiveView("leads"),
      },
      {
        id: "nav-campaigns",
        label: "Go to Campaigns & Composer",
        hint: "Ctrl+3",
        icon: Send,
        run: () => {
          setCampaignInitialTab("composer");
          setActiveView("campaigns");
        },
      },
      {
        id: "nav-dm-runner",
        label: "Open Ban-Safe Social DM Runner",
        hint: "Rapid-Fire",
        icon: Send,
        run: () => {
          setCampaignInitialTab("social_dm");
          setActiveView("campaigns");
        },
      },
      {
        id: "nav-gmail-queue",
        label: "Open Gmail Background Queue",
        hint: "Throttled",
        icon: Send,
        run: () => {
          setCampaignInitialTab("gmail_queue");
          setActiveView("campaigns");
        },
      },
      {
        id: "nav-analytics",
        label: "Go to Analytics & Logs",
        hint: "Ctrl+4",
        icon: BarChart3,
        run: () => setActiveView("analytics"),
      },
      {
        id: "nav-settings",
        label: "Go to Settings & API Keys",
        hint: "Ctrl+5",
        icon: Settings,
        run: () => setActiveView("settings"),
      },
      {
        id: "mode-video",
        label: "Switch to Video Editing Mode",
        hint: "YT · IG · FB",
        icon: Film,
        run: () => setServiceMode("VIDEO_EDITING"),
      },
      {
        id: "mode-web",
        label: "Switch to Website Editing Mode",
        hint: "Maps · Audit",
        icon: Globe,
        run: () => setServiceMode("WEB_EDITING"),
      },
      {
        id: "toggle-theme",
        label: `Switch to ${theme === "dark" ? "Light" : "Dark"} Theme`,
        hint: "Appearance",
        icon: theme === "dark" ? Sun : Moon,
        run: () => toggleTheme(),
      },
    ],
    [setActiveView, setCampaignInitialTab, setServiceMode, theme, toggleTheme]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) => a.label.toLowerCase().includes(q) || a.hint.toLowerCase().includes(q)
    );
  }, [actions, query]);

  if (!commandPaletteOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--scrim)] pt-[14vh] backdrop-blur-[2px]"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="w-full max-w-[520px] overflow-hidden rounded-xl border border-borderStrong bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-borderSubtle px-3.5 py-2.5">
          <Search className="h-4 w-4 text-textMuted" strokeWidth={1.5} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setCommandPaletteOpen(false);
              if (e.key === "Enter" && filtered[0]) {
                filtered[0].run();
                setCommandPaletteOpen(false);
              }
            }}
            placeholder="Type a command or view name..."
            className="w-full bg-transparent text-[13px] text-textPrimary placeholder:text-textMuted focus:outline-none"
          />
          <kbd className="rounded border border-borderSubtle bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-textMuted">
            ESC
          </kbd>
        </div>

        <div className="max-h-[320px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-[12px] text-textMuted">
              No matching commands found.
            </div>
          ) : (
            filtered.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    item.run();
                    setCommandPaletteOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] text-textPrimary transition-colors duration-100 hover:bg-hover"
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-textSecondary" strokeWidth={1.5} />
                    <span>{item.label}</span>
                  </span>
                  <span className="font-mono text-[11px] text-textMuted">{item.hint}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
