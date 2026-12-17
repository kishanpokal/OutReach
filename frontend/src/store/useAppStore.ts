import { create } from "zustand";
import type { Lead, NavView, ServiceType } from "../types";

export interface ToastMessage {
  id: string;
  type: "success" | "error" | "info";
  title: string;
  description?: string;
}

interface AppState {
  activeView: NavView;
  sidebarCollapsed: boolean;
  theme: "dark" | "light";
  serviceMode: ServiceType;
  sidecarConnected: boolean;
  commandPaletteOpen: boolean;

  selectedLeadIds: string[];
  drawerLead: Lead | null;
  campaignInitialTab: "composer" | "gmail_queue" | "social_dm";

  toasts: ToastMessage[];

  setActiveView: (view: NavView) => void;
  toggleSidebar: () => void;
  toggleTheme: () => void;
  setTheme: (theme: "dark" | "light") => void;
  setServiceMode: (mode: ServiceType) => void;
  setSidecarConnected: (connected: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;

  setSelectedLeadIds: (ids: string[]) => void;
  toggleLeadSelection: (id: string) => void;
  clearSelectedLeads: () => void;
  setDrawerLead: (lead: Lead | null) => void;
  openOutreachWithLeads: (ids: string[], tab?: "composer" | "gmail_queue" | "social_dm") => void;
  setCampaignInitialTab: (tab: "composer" | "gmail_queue" | "social_dm") => void;

  pushToast: (toast: Omit<ToastMessage, "id">) => void;
  dismissToast: (id: string) => void;
}

const savedTheme = (localStorage.getItem("outreachforge_theme") as "dark" | "light") || "dark";
document.documentElement.setAttribute("data-theme", savedTheme);

export const useAppStore = create<AppState>((set) => ({
  activeView: "discover",
  sidebarCollapsed: false,
  theme: savedTheme,
  serviceMode: "VIDEO_EDITING",
  sidecarConnected: false,
  commandPaletteOpen: false,

  selectedLeadIds: [],
  drawerLead: null,
  campaignInitialTab: "composer",
  toasts: [],

  setActiveView: (activeView) => set({ activeView }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  toggleTheme: () =>
    set((s) => {
      const next = s.theme === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("outreachforge_theme", next);
      return { theme: next };
    }),
  setTheme: (theme) => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("outreachforge_theme", theme);
    set({ theme });
  },
  setServiceMode: (serviceMode) => set({ serviceMode }),
  setSidecarConnected: (sidecarConnected) => set({ sidecarConnected }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),

  setSelectedLeadIds: (selectedLeadIds) => set({ selectedLeadIds }),
  toggleLeadSelection: (id) =>
    set((s) => ({
      selectedLeadIds: s.selectedLeadIds.includes(id)
        ? s.selectedLeadIds.filter((item) => item !== id)
        : [...s.selectedLeadIds, id],
    })),
  clearSelectedLeads: () => set({ selectedLeadIds: [] }),
  setDrawerLead: (drawerLead) => set({ drawerLead }),
  openOutreachWithLeads: (ids, tab = "composer") =>
    set({
      selectedLeadIds: ids,
      campaignInitialTab: tab,
      activeView: "campaigns",
    }),
  setCampaignInitialTab: (campaignInitialTab) => set({ campaignInitialTab }),

  pushToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts, { ...toast, id }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 4200);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
