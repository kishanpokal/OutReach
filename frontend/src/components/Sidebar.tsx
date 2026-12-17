import {
  BarChart3,
  CheckCircle2,
  Compass,
  Film,
  Globe,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Send,
  Settings,
  Sun,
  Users,
  WifiOff,
} from "lucide-react";
import { isMacPlatform } from "../lib/desktop";
import { cn } from "../lib/utils";
import { useAppStore } from "../store/useAppStore";
import type { NavView } from "../types";

const NAV_ITEMS: { id: NavView; label: string; shortcut: string; icon: typeof Compass }[] = [
  { id: "discover", label: "Discover", shortcut: "1", icon: Compass },
  { id: "leads", label: "Leads CRM", shortcut: "2", icon: Users },
  { id: "campaigns", label: "Campaigns", shortcut: "3", icon: Send },
  { id: "analytics", label: "Analytics & Logs", shortcut: "4", icon: BarChart3 },
  { id: "settings", label: "Settings", shortcut: "5", icon: Settings },
];

export function Sidebar() {
  const {
    activeView,
    setActiveView,
    sidebarCollapsed,
    toggleSidebar,
    theme,
    toggleTheme,
    serviceMode,
    setServiceMode,
    sidecarConnected,
    setCommandPaletteOpen,
  } = useAppStore();

  const modKey = isMacPlatform() ? "⌘" : "Ctrl+";

  return (
    <aside
      className={cn(
        "flex h-full shrink-0 flex-col border-r border-borderSubtle bg-surface transition-[width] duration-150 ease-out select-none",
        sidebarCollapsed ? "w-[60px]" : "w-[228px]"
      )}
    >
      {/* Top Brand + Collapse */}
      <div className="flex h-12 items-center justify-between border-b border-borderSubtle px-3">
        {!sidebarCollapsed && (
          <div className="flex items-center gap-2 overflow-hidden">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent text-white shadow-sm">
              <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
            </div>
            <div className="truncate">
              <span className="text-[13px] font-semibold tracking-tight text-textPrimary">
                OutreachForge
              </span>
            </div>
          </div>
        )}
        <button
          onClick={toggleSidebar}
          title={sidebarCollapsed ? "Expand sidebar (Ctrl+/)" : "Collapse sidebar (Ctrl+/)"}
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-md text-textSecondary transition-colors duration-100 hover:bg-hover hover:text-textPrimary",
            sidebarCollapsed && "mx-auto"
          )}
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} />
          ) : (
            <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} />
          )}
        </button>
      </div>

      {/* Quick Command Trigger */}
      <div className="px-2.5 pt-2.5">
        <button
          onClick={() => setCommandPaletteOpen(true)}
          title={`Command Palette (${modKey}K)`}
          className={cn(
            "flex w-full items-center gap-2 rounded-md border border-borderSubtle bg-elevated/70 px-2.5 py-1.5 text-[12px] text-textSecondary transition-colors duration-100 hover:border-borderStrong hover:bg-hover hover:text-textPrimary",
            sidebarCollapsed && "justify-center px-0"
          )}
        >
          <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
          {!sidebarCollapsed && (
            <>
              <span className="flex-1 text-left">Jump to...</span>
              <kbd className="rounded border border-borderSubtle bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-textMuted">
                {modKey}K
              </kbd>
            </>
          )}
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 space-y-0.5 px-2 py-3" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveView(item.id)}
              title={sidebarCollapsed ? `${item.label} (${modKey}${item.shortcut})` : undefined}
              className={cn(
                "group flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors duration-100",
                active
                  ? "bg-[var(--accent-soft)] text-textPrimary"
                  : "text-textSecondary hover:bg-hover hover:text-textPrimary",
                sidebarCollapsed && "justify-center px-0"
              )}
            >
              <Icon
                className={cn(
                  "h-4 w-4 shrink-0 transition-colors",
                  active ? "text-accent" : "text-textMuted group-hover:text-textPrimary"
                )}
                strokeWidth={1.6}
              />
              {!sidebarCollapsed && (
                <>
                  <span className="flex-1 truncate text-left">{item.label}</span>
                  <span className="font-mono text-[10px] text-textMuted opacity-0 transition-opacity group-hover:opacity-100">
                    {modKey}
                    {item.shortcut}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Utility Rail */}
      <div className="space-y-2 border-t border-borderSubtle p-2.5">
        {/* Service Mode Switcher */}
        {!sidebarCollapsed ? (
          <div className="rounded-lg border border-borderSubtle bg-elevated/60 p-1">
            <div className="mb-1 px-1.5 text-[10px] font-medium uppercase tracking-wider text-textMuted">
              Service Mode
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                onClick={() => setServiceMode("VIDEO_EDITING")}
                className={cn(
                  "flex items-center justify-center gap-1 rounded py-1 text-[11px] font-medium transition-colors duration-100",
                  serviceMode === "VIDEO_EDITING"
                    ? "bg-accent text-white shadow-sm"
                    : "text-textSecondary hover:bg-hover hover:text-textPrimary"
                )}
              >
                <Film className="h-3 w-3" strokeWidth={1.5} />
                Video
              </button>
              <button
                onClick={() => setServiceMode("WEB_EDITING")}
                className={cn(
                  "flex items-center justify-center gap-1 rounded py-1 text-[11px] font-medium transition-colors duration-100",
                  serviceMode === "WEB_EDITING"
                    ? "bg-accent text-white shadow-sm"
                    : "text-textSecondary hover:bg-hover hover:text-textPrimary"
                )}
              >
                <Globe className="h-3 w-3" strokeWidth={1.5} />
                Web
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={() =>
              setServiceMode(serviceMode === "VIDEO_EDITING" ? "WEB_EDITING" : "VIDEO_EDITING")
            }
            title={`Service Mode: ${serviceMode === "VIDEO_EDITING" ? "Video Editing" : "Web Editing"}`}
            className="mx-auto flex h-8 w-8 items-center justify-center rounded-md border border-borderSubtle bg-elevated text-accent hover:bg-hover"
          >
            {serviceMode === "VIDEO_EDITING" ? (
              <Film className="h-4 w-4" strokeWidth={1.5} />
            ) : (
              <Globe className="h-4 w-4" strokeWidth={1.5} />
            )}
          </button>
        )}

        {/* Sidecar Status + Theme Toggle */}
        <div
          className={cn(
            "flex items-center justify-between gap-2 px-1",
            sidebarCollapsed && "flex-col"
          )}
        >
          <div
            className="flex items-center gap-1.5"
            title={sidecarConnected ? "Python FastAPI Sidecar Online (127.0.0.1:8765)" : "Sidecar Offline"}
          >
            {sidecarConnected ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" strokeWidth={1.75} />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-rose-500" strokeWidth={1.75} />
            )}
            {!sidebarCollapsed && (
              <span className="text-[11px] text-textSecondary">
                {sidecarConnected ? "Sidecar Ready" : "Reconnecting..."}
              </span>
            )}
          </div>

          <button
            onClick={toggleTheme}
            title={`Switch to ${theme === "dark" ? "Light" : "Dark"} Mode`}
            className="flex h-7 w-7 items-center justify-center rounded-md text-textSecondary transition-colors duration-100 hover:bg-hover hover:text-textPrimary"
          >
            {theme === "dark" ? (
              <Sun className="h-3.5 w-3.5" strokeWidth={1.5} />
            ) : (
              <Moon className="h-3.5 w-3.5" strokeWidth={1.5} />
            )}
          </button>
        </div>
      </div>
    </aside>
  );
}
