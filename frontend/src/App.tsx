import { useEffect } from "react";
import { CommandPalette } from "./components/CommandPalette";
import { Sidebar } from "./components/Sidebar";
import { ToastContainer } from "./components/ToastContainer";
import { api } from "./lib/api";
import { useAppStore } from "./store/useAppStore";
import { AnalyticsView } from "./views/AnalyticsView";
import { CampaignsView } from "./views/CampaignsView";
import { DiscoverView } from "./views/DiscoverView";
import { LeadsView } from "./views/LeadsView";
import { SettingsView } from "./views/SettingsView";

export function App() {
  const {
    activeView,
    setActiveView,
    toggleSidebar,
    setSidecarConnected,
    setCommandPaletteOpen,
    commandPaletteOpen,
    setDrawerLead,
  } = useAppStore();

  // Poll local Python FastAPI Sidecar health
  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        await api.health();
        if (active) setSidecarConnected(true);
      } catch {
        if (active) setSidecarConnected(false);
      }
    };
    check();
    const timer = setInterval(check, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [setSidecarConnected]);

  // First-class desktop keyboard shortcuts (Ctrl/Cmd + K, 1..5, /, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
        return;
      }
      if (mod && e.key === "/") {
        e.preventDefault();
        toggleSidebar();
        return;
      }
      if (mod && e.key === "1") {
        e.preventDefault();
        setActiveView("discover");
        return;
      }
      if (mod && e.key === "2") {
        e.preventDefault();
        setActiveView("leads");
        return;
      }
      if (mod && e.key === "3") {
        e.preventDefault();
        setActiveView("campaigns");
        return;
      }
      if (mod && e.key === "4") {
        e.preventDefault();
        setActiveView("analytics");
        return;
      }
      if (mod && e.key === "5") {
        e.preventDefault();
        setActiveView("settings");
        return;
      }
      if (e.key === "Escape") {
        setCommandPaletteOpen(false);
        setDrawerLead(null);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commandPaletteOpen, setActiveView, setCommandPaletteOpen, setDrawerLead, toggleSidebar]);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas text-textPrimary">
      <Sidebar />

      <main className="relative flex-1 overflow-hidden">
        {activeView === "discover" && <DiscoverView />}
        {activeView === "leads" && <LeadsView />}
        {activeView === "campaigns" && <CampaignsView />}
        {activeView === "analytics" && <AnalyticsView />}
        {activeView === "settings" && <SettingsView />}
      </main>

      <CommandPalette />
      <ToastContainer />
    </div>
  );
}

export default App;
