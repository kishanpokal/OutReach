export interface SessionConfig {
  apiBaseUrl: string;
  wsBaseUrl: string;
  token: string;
  platform: string;
  isElectron: boolean;
}

interface ElectronBridge {
  getSessionConfig: () => Promise<SessionConfig>;
  copyToClipboard: (text: string) => Promise<boolean>;
  openExternal: (url: string) => Promise<boolean>;
  saveSecret: (key: string, value: string | null) => Promise<boolean>;
  getSecretKeys: () => Promise<string[]>;
}

declare global {
  interface Window {
    outreachForge?: ElectronBridge;
  }
}

let cachedSession: SessionConfig | null = null;

export async function getSessionConfig(): Promise<SessionConfig> {
  if (cachedSession) return cachedSession;
  if (window.outreachForge?.getSessionConfig) {
    cachedSession = await window.outreachForge.getSessionConfig();
    return cachedSession;
  }
  cachedSession = {
    apiBaseUrl: "http://127.0.0.1:8765",
    wsBaseUrl: "ws://127.0.0.1:8765",
    token: "outreachforge-dev-token",
    platform: navigator.platform || "web",
    isElectron: false,
  };
  return cachedSession;
}

export async function copyText(text: string): Promise<boolean> {
  if (window.outreachForge?.copyToClipboard) {
    return window.outreachForge.copyToClipboard(text);
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!url) return;
  if (window.outreachForge?.openExternal) {
    await window.outreachForge.openExternal(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export async function saveOsKeychainSecret(key: string, value: string | null): Promise<void> {
  if (window.outreachForge?.saveSecret) {
    await window.outreachForge.saveSecret(key, value);
  }
}

export function isMacPlatform(): boolean {
  return /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || "");
}
