import { CheckCircle2, KeyRound, Mail, Moon, Plus, Save, Shield, Sun, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import { openExternalUrl, saveOsKeychainSecret } from "../lib/desktop";
import { cn } from "../lib/utils";
import { useAppStore } from "../store/useAppStore";
import type { SettingsResponse } from "../types";

export function SettingsView() {
  const { theme, setTheme, pushToast } = useAppStore();
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [saving, setSaving] = useState(false);

  // Editable form state
  const [dailyLimit, setDailyLimit] = useState(40);
  const [minDelay, setMinDelay] = useState(45);
  const [maxDelay, setMaxDelay] = useState(120);
  const [proxyUrl, setProxyUrl] = useState("");
  const [demoFallback, setDemoFallback] = useState(true);

  const [youtubeKey, setYoutubeKey] = useState("");
  const [apifyToken, setApifyToken] = useState("");
  const [placesKey, setPlacesKey] = useState("");
  const [googleClientId, setGoogleClientId] = useState("");
  const [googleClientSecret, setGoogleClientSecret] = useState("");

  const loadSettings = useCallback(async () => {
    try {
      const res = await api.getSettings();
      setData(res);
      setDailyLimit(res.settings.daily_send_limit);
      setMinDelay(res.settings.min_delay_seconds);
      setMaxDelay(res.settings.max_delay_seconds);
      setProxyUrl(res.settings.proxy_url || "");
      setDemoFallback(res.settings.demo_mode_fallback);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        daily_send_limit: dailyLimit,
        min_delay_seconds: minDelay,
        max_delay_seconds: Math.max(minDelay, maxDelay),
        proxy_url: proxyUrl.trim(),
        demo_mode_fallback: demoFallback,
      };
      if (youtubeKey.trim()) {
        payload.youtube_api_key = youtubeKey.trim();
        await saveOsKeychainSecret("youtube_api_key", youtubeKey.trim());
      }
      if (apifyToken.trim()) {
        payload.apify_api_token = apifyToken.trim();
        await saveOsKeychainSecret("apify_api_token", apifyToken.trim());
      }
      if (placesKey.trim()) {
        payload.google_places_api_key = placesKey.trim();
        await saveOsKeychainSecret("google_places_api_key", placesKey.trim());
      }
      if (googleClientId.trim()) {
        payload.google_oauth_client_id = googleClientId.trim();
        await saveOsKeychainSecret("google_oauth_client_id", googleClientId.trim());
      }
      if (googleClientSecret.trim()) {
        payload.google_oauth_client_secret = googleClientSecret.trim();
        await saveOsKeychainSecret("google_oauth_client_secret", googleClientSecret.trim());
      }

      const res = await api.updateSettings(payload);
      setData(res);
      setYoutubeKey("");
      setApifyToken("");
      setPlacesKey("");
      setGoogleClientId("");
      setGoogleClientSecret("");
      pushToast({ type: "success", title: "Settings & encrypted secrets saved" });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Failed to save settings",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConnectGmail = async () => {
    try {
      const res = await api.startGoogleOAuth();
      await openExternalUrl(res.auth_url);
      pushToast({
        type: "info",
        title: "Google OAuth opened in browser",
        description: "Complete consent and return here, then refresh accounts.",
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Cannot start Gmail OAuth",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleConnectSandbox = async () => {
    try {
      const res = await api.connectSandboxGmail();
      await loadSettings();
      pushToast({
        type: "success",
        title: `Connected ${res.email}`,
        description: "Safe local sandbox sender enabled for testing.",
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Failed to connect sandbox sender",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleDisconnect = async (email: string) => {
    await api.disconnectGmailAccount(email);
    await loadSettings();
    pushToast({ type: "info", title: `Disconnected ${email}` });
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-[920px] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[19px] font-semibold tracking-tight text-textPrimary">
              Settings & Credentials
            </h1>
            <p className="text-[12.5px] text-textSecondary">
              API keys and OAuth tokens are encrypted at rest via OS Keychain (<code className="font-mono text-[11.5px]">safeStorage</code>).
            </p>
          </div>
          <button
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-[13px] font-medium text-white hover:bg-accentHover disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>

        {/* Connected Gmail Accounts */}
        <section className="rounded-xl border border-borderSubtle bg-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-[14px] font-semibold text-textPrimary">
                <Mail className="h-4 w-4 text-accent" />
                Connected Gmail Accounts (OAuth2)
              </h2>
              <p className="text-[12px] text-textSecondary">
                Loopback OAuth2 consent with <code className="font-mono text-[11px]">gmail.send</code> scope — zero app passwords stored.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleConnectSandbox}
                className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-elevated px-3 py-1.5 text-[12px] font-medium text-textSecondary hover:bg-hover hover:text-textPrimary"
              >
                <Plus className="h-3.5 w-3.5" />
                Connect Local Sandbox
              </button>
              <button
                onClick={handleConnectGmail}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[12px] font-medium text-white hover:bg-accentHover"
              >
                <Mail className="h-3.5 w-3.5" />
                Connect Gmail OAuth2
              </button>
            </div>
          </div>

          {(data?.gmail_accounts || []).length === 0 ? (
            <div className="rounded-lg border border-dashed border-borderStrong bg-elevated/30 px-4 py-4 text-[12px] text-textMuted">
              No Gmail accounts connected yet. Add Google OAuth Client ID/Secret below or click
              "Connect Local Sandbox" to test the throttled queue immediately.
            </div>
          ) : (
            <div className="space-y-2">
              {data!.gmail_accounts.map((acc) => (
                <div
                  key={acc.email}
                  className="flex items-center justify-between rounded-lg border border-borderSubtle bg-elevated/50 px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <div>
                      <div className="font-mono text-[12.5px] font-medium text-textPrimary">
                        {acc.email}
                      </div>
                      <div className="text-[11px] text-textMuted">{acc.status}</div>
                    </div>
                  </div>
                  <button
                    onClick={() => handleDisconnect(acc.email)}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11.5px] text-rose-400 hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Disconnect
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Encrypted API Keys */}
        <section className="rounded-xl border border-borderSubtle bg-surface p-5 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-accent" />
            <h2 className="text-[14px] font-semibold text-textPrimary">
              Scraper & OAuth API Keys
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[
              {
                key: "youtube_api_key",
                label: "YouTube Data API v3 Key",
                value: youtubeKey,
                setter: setYoutubeKey,
                placeholder: "AIza...",
              },
              {
                key: "apify_api_token",
                label: "Apify API Token (Instagram / Facebook)",
                value: apifyToken,
                setter: setApifyToken,
                placeholder: "apify_api_...",
              },
              {
                key: "google_places_api_key",
                label: "Google Places API (New) Key",
                value: placesKey,
                setter: setPlacesKey,
                placeholder: "AIza...",
              },
              {
                key: "google_oauth_client_id",
                label: "Google OAuth2 Client ID",
                value: googleClientId,
                setter: setGoogleClientId,
                placeholder: "12345.apps.googleusercontent.com",
              },
              {
                key: "google_oauth_client_secret",
                label: "Google OAuth2 Client Secret",
                value: googleClientSecret,
                setter: setGoogleClientSecret,
                placeholder: "GOCSPX-...",
              },
            ].map((field) => {
              const status = data?.secrets?.[field.key];
              return (
                <div key={field.key}>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-[12px] font-medium text-textSecondary">
                      {field.label}
                    </label>
                    {status?.configured && (
                      <span className="font-mono text-[10.5px] text-emerald-400">
                        Configured ({status.masked})
                      </span>
                    )}
                  </div>
                  <input
                    type="password"
                    value={field.value}
                    onChange={(e) => field.setter(e.target.value)}
                    placeholder={
                      status?.configured ? "Enter new key to rotate..." : field.placeholder
                    }
                    className="w-full rounded-lg border border-borderSubtle bg-elevated px-3 py-2 font-mono text-[12px] text-textPrimary placeholder:text-textMuted focus:border-accent focus:outline-none"
                  />
                </div>
              );
            })}
          </div>
        </section>

        {/* Throttling Safeguards & Proxy */}
        <section className="rounded-xl border border-borderSubtle bg-surface p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-accent" />
            <h2 className="text-[14px] font-semibold text-textPrimary">
              Sending Limits, Jitter & Network
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-textSecondary">
                Daily Gmail Limit
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(Number(e.target.value) || 40)}
                className="w-full rounded-lg border border-borderSubtle bg-elevated px-3 py-2 font-mono text-[13px] text-textPrimary focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-textSecondary">
                Min Jitter Delay (sec)
              </label>
              <input
                type="number"
                min={5}
                max={600}
                value={minDelay}
                onChange={(e) => setMinDelay(Number(e.target.value) || 45)}
                className="w-full rounded-lg border border-borderSubtle bg-elevated px-3 py-2 font-mono text-[13px] text-textPrimary focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-textSecondary">
                Max Jitter Delay (sec)
              </label>
              <input
                type="number"
                min={5}
                max={900}
                value={maxDelay}
                onChange={(e) => setMaxDelay(Number(e.target.value) || 120)}
                className="w-full rounded-lg border border-borderSubtle bg-elevated px-3 py-2 font-mono text-[13px] text-textPrimary focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-textSecondary">
                HTTP / SOCKS Proxy URL (Optional)
              </label>
              <input
                value={proxyUrl}
                onChange={(e) => setProxyUrl(e.target.value)}
                placeholder="http://user:pass@host:port"
                className="w-full rounded-lg border border-borderSubtle bg-elevated px-3 py-2 font-mono text-[12px] text-textPrimary placeholder:text-textMuted focus:border-accent focus:outline-none"
              />
            </div>

            <div className="flex items-end">
              <label className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-borderSubtle bg-elevated px-3.5 py-2">
                <span className="text-[12.5px] text-textPrimary">
                  Use Demo Pipeline when API keys missing
                </span>
                <input
                  type="checkbox"
                  checked={demoFallback}
                  onChange={(e) => setDemoFallback(e.target.checked)}
                  className="h-4 w-4 accent-indigo-500"
                />
              </label>
            </div>
          </div>
        </section>

        {/* Appearance */}
        <section className="flex items-center justify-between rounded-xl border border-borderSubtle bg-surface p-5">
          <div>
            <h2 className="text-[14px] font-semibold text-textPrimary">Interface Theme</h2>
            <p className="text-[12px] text-textSecondary">
              Linear-inspired Dark Mode (default) or crisp Light Mode.
            </p>
          </div>
          <div className="flex rounded-lg border border-borderSubtle bg-elevated p-1">
            <button
              onClick={() => setTheme("dark")}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium",
                theme === "dark"
                  ? "bg-accent text-white"
                  : "text-textSecondary hover:text-textPrimary"
              )}
            >
              <Moon className="h-3.5 w-3.5" /> Dark
            </button>
            <button
              onClick={() => setTheme("light")}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium",
                theme === "light"
                  ? "bg-accent text-white"
                  : "text-textSecondary hover:text-textPrimary"
              )}
            >
              <Sun className="h-3.5 w-3.5" /> Light
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
