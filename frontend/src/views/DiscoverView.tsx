import {
  ArrowRight,
  Film,
  Globe,
  Instagram,
  Loader2,
  MapPin,
  Play,
  Share2,
  Square,
  Youtube,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PlatformBadge, ScorePill } from "../components/StatusBadge";
import { api } from "../lib/api";
import { cn, formatNumber } from "../lib/utils";
import { useAppStore } from "../store/useAppStore";
import type { Lead, PlatformType, ScrapeEvent, SettingsResponse } from "../types";

const PRESET_NICHES = [
  "Doctors",
  "Dentists",
  "Gyms",
  "Real Estate",
  "Coaches",
  "Restaurants",
];

const PLATFORM_META: {
  id: PlatformType;
  label: string;
  desc: string;
  secretKey: string;
  icon: typeof Youtube;
}[] = [
  {
    id: "YOUTUBE",
    label: "YouTube",
    desc: "Channels, subs, upload cadence & emails",
    secretKey: "youtube_api_key",
    icon: Youtube,
  },
  {
    id: "INSTAGRAM",
    label: "Instagram",
    desc: "Creator handles, followers, bios & links",
    secretKey: "apify_api_token",
    icon: Instagram,
  },
  {
    id: "FACEBOOK",
    label: "Facebook",
    desc: "Business pages, followers & contact info",
    secretKey: "apify_api_token",
    icon: Share2,
  },
  {
    id: "WEBSITE",
    label: "Websites / Maps",
    desc: "Local businesses + SSL, TTFB & Mobile audit",
    secretKey: "google_places_api_key",
    icon: Globe,
  },
];

export function DiscoverView() {
  const { serviceMode, setServiceMode, setActiveView, setDrawerLead, pushToast } = useAppStore();

  const [niche, setNiche] = useState("Doctors");
  const [location, setLocation] = useState("Austin, TX");
  const [platforms, setPlatforms] = useState<PlatformType[]>(
    serviceMode === "VIDEO_EDITING"
      ? ["YOUTUBE", "INSTAGRAM", "FACEBOOK"]
      : ["WEBSITE", "FACEBOOK", "INSTAGRAM"]
  );
  const [maxLeads, setMaxLeads] = useState(25);
  const [settingsInfo, setSettingsInfo] = useState<SettingsResponse | null>(null);

  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [stageText, setStageText] = useState("Ready to discover and enrich leads");
  const [modeBadge, setModeBadge] = useState<string | null>(null);
  const [streamedLeads, setStreamedLeads] = useState<Lead[]>([]);
  const [stats, setStats] = useState({ found: 0, merged: 0 });
  const [recentJobs, setRecentJobs] = useState<
    { id: string; niche: string; platforms: string[]; status: string; leads_found: number; created_at: string }[]
  >([]);

  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    setPlatforms(
      serviceMode === "VIDEO_EDITING"
        ? ["YOUTUBE", "INSTAGRAM", "FACEBOOK"]
        : ["WEBSITE", "FACEBOOK", "INSTAGRAM"]
    );
  }, [serviceMode]);

  const loadMetadata = async () => {
    try {
      const [s, j] = await Promise.all([api.getSettings(), api.listScrapeJobs()]);
      setSettingsInfo(s);
      setRecentJobs(j.jobs);
    } catch {
      // Sidecar may still be booting
    }
  };

  useEffect(() => {
    loadMetadata();
    return () => {
      wsRef.current?.close();
    };
  }, []);

  const togglePlatform = (p: PlatformType) => {
    setPlatforms((prev) =>
      prev.includes(p) ? (prev.length > 1 ? prev.filter((x) => x !== p) : prev) : [...prev, p]
    );
  };

  const handleStartScrape = async () => {
    if (!niche.trim()) {
      pushToast({ type: "error", title: "Enter a target niche first" });
      return;
    }
    setStreamedLeads([]);
    setProgress(5);
    setStats({ found: 0, merged: 0 });
    setModeBadge(null);
    setStageText(`Initializing discovery job for "${niche}"...`);

    try {
      const res = await api.startScrape({
        service_type: serviceMode,
        niche: niche.trim(),
        location: location.trim(),
        platforms,
        max_leads: maxLeads,
        use_demo_fallback: settingsInfo?.settings.demo_mode_fallback ?? true,
      });
      setRunningJobId(res.job_id);

      const ws = await api.openJobSocket(res.job_id);
      wsRef.current = ws;

      ws.onmessage = (msg) => {
        const event = JSON.parse(msg.data) as ScrapeEvent;
        if (event.stage) setStageText(event.stage);
        if (typeof event.progress === "number") setProgress(event.progress);
        if (event.mode) setModeBadge(event.mode);

        if (event.type === "lead" && event.lead) {
          setStreamedLeads((prev) => {
            const exists = prev.some((l) => l.id === event.lead!.id);
            return exists
              ? prev.map((l) => (l.id === event.lead!.id ? event.lead! : l))
              : [event.lead!, ...prev];
          });
          setStats({
            found: event.leads_found ?? 0,
            merged: event.deduplicated_count ?? 0,
          });
        } else if (event.type === "completed") {
          setRunningJobId(null);
          setProgress(100);
          loadMetadata();
          pushToast({
            type: "success",
            title: `Discovery complete: ${event.leads_found ?? 0} new leads`,
            description:
              event.deduplicated_count && event.deduplicated_count > 0
                ? `${event.deduplicated_count} duplicate leads merged automatically`
                : undefined,
          });
        } else if (event.type === "cancelled") {
          setRunningJobId(null);
          loadMetadata();
          pushToast({ type: "info", title: "Scraping job cancelled" });
        } else if (event.type === "error") {
          setRunningJobId(null);
          loadMetadata();
          pushToast({
            type: "error",
            title: "Scraping job failed",
            description: event.error,
          });
        }
      };
    } catch (err) {
      setRunningJobId(null);
      pushToast({
        type: "error",
        title: "Could not start scrape job",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleCancel = async () => {
    if (!runningJobId) return;
    await api.cancelScrape(runningJobId);
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto p-6">
      <div className="mx-auto w-full max-w-[1160px] space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[19px] font-semibold tracking-tight text-textPrimary">
              Lead Discovery Engine
            </h1>
            <p className="text-[12.5px] text-textSecondary">
              Aggregate & enrich creators or local businesses with automated deduplication and website auditing.
            </p>
          </div>

          {/* Service Mode Selector */}
          <div className="flex items-center rounded-lg border border-borderSubtle bg-surface p-1">
            <button
              onClick={() => setServiceMode("VIDEO_EDITING")}
              className={cn(
                "flex items-center gap-2 rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors duration-100",
                serviceMode === "VIDEO_EDITING"
                  ? "bg-accent text-white shadow-sm"
                  : "text-textSecondary hover:bg-hover hover:text-textPrimary"
              )}
            >
              <Film className="h-3.5 w-3.5" />
              Video Editing Mode
            </button>
            <button
              onClick={() => setServiceMode("WEB_EDITING")}
              className={cn(
                "flex items-center gap-2 rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors duration-100",
                serviceMode === "WEB_EDITING"
                  ? "bg-accent text-white shadow-sm"
                  : "text-textSecondary hover:bg-hover hover:text-textPrimary"
              )}
            >
              <Globe className="h-3.5 w-3.5" />
              Website Editing Mode
            </button>
          </div>
        </div>

        {/* Main Configuration Card */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-4 rounded-xl border border-borderSubtle bg-surface p-5 lg:col-span-7">
            {/* Niche + Location */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[11.5px] font-medium text-textSecondary">
                  Target Niche / Keyword
                </label>
                <input
                  value={niche}
                  onChange={(e) => setNiche(e.target.value)}
                  placeholder="e.g. Doctors, SaaS Founders..."
                  className="w-full rounded-lg border border-borderSubtle bg-elevated px-3 py-2 text-[13px] text-textPrimary placeholder:text-textMuted focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11.5px] font-medium text-textSecondary">
                  Location (Optional)
                </label>
                <div className="relative">
                  <MapPin className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-textMuted" />
                  <input
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="City or Country (e.g. Austin, TX)"
                    className="w-full rounded-lg border border-borderSubtle bg-elevated py-2 pl-8 pr-3 text-[13px] text-textPrimary placeholder:text-textMuted focus:border-accent focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Preset Category Chips */}
            <div>
              <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-textMuted">
                Preset Niches
              </div>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_NICHES.map((preset) => (
                  <button
                    key={preset}
                    onClick={() => setNiche(preset)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-[12px] font-medium transition-colors duration-100",
                      niche.toLowerCase() === preset.toLowerCase()
                        ? "border-accent bg-[var(--accent-soft)] text-accent"
                        : "border-borderSubtle bg-elevated/70 text-textSecondary hover:border-borderStrong hover:text-textPrimary"
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Platform Toggles */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-textMuted">
                  Target Platforms
                </span>
                <span className="text-[11px] text-textMuted">
                  Prioritized for {serviceMode === "VIDEO_EDITING" ? "Video Creators" : "Local Websites"}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {PLATFORM_META.map((p) => {
                  const Icon = p.icon;
                  const active = platforms.includes(p.id);
                  const hasKey = settingsInfo?.secrets?.[p.secretKey]?.configured;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => togglePlatform(p.id)}
                      className={cn(
                        "flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors duration-100",
                        active
                          ? "border-accent bg-[var(--accent-soft)]"
                          : "border-borderSubtle bg-elevated/40 hover:border-borderStrong hover:bg-hover"
                      )}
                    >
                      <Icon
                        className={cn(
                          "mt-0.5 h-4 w-4 shrink-0",
                          active ? "text-accent" : "text-textMuted"
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12.5px] font-medium text-textPrimary">
                            {p.label}
                          </span>
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 font-mono text-[9.5px]",
                              hasKey
                                ? "bg-emerald-500/15 text-emerald-400"
                                : "bg-slate-500/15 text-textMuted"
                            )}
                          >
                            {hasKey ? "LIVE KEY" : "DEMO READY"}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-textSecondary">{p.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Max Leads & Launch */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-borderSubtle pt-4">
              <div className="flex items-center gap-3">
                <span className="text-[12px] font-medium text-textSecondary">Max Leads:</span>
                {[10, 25, 50, 100].map((val) => (
                  <button
                    key={val}
                    onClick={() => setMaxLeads(val)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 font-mono text-[11.5px] tabular-nums transition-colors",
                      maxLeads === val
                        ? "border-accent bg-[var(--accent-soft)] text-accent"
                        : "border-borderSubtle bg-elevated text-textSecondary hover:text-textPrimary"
                    )}
                  >
                    {val}
                  </button>
                ))}
              </div>

              {runningJobId ? (
                <button
                  onClick={handleCancel}
                  className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-[13px] font-medium text-rose-400 transition-colors hover:bg-rose-500/25"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop Scraping
                </button>
              ) : (
                <button
                  onClick={handleStartScrape}
                  className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-[13px] font-medium text-white shadow-sm transition-colors duration-100 hover:bg-accentHover"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Start Discovery Job
                </button>
              )}
            </div>
          </div>

          {/* Right Column: Live Progress & Recent Jobs */}
          <div className="flex flex-col gap-4 lg:col-span-5">
            <div className="rounded-xl border border-borderSubtle bg-surface p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-textPrimary">
                  Live Pipeline Status
                </span>
                {modeBadge && (
                  <span className="rounded border border-borderSubtle bg-elevated px-2 py-0.5 font-mono text-[10px] text-textSecondary">
                    {modeBadge}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 text-[12px] text-textSecondary">
                {runningJobId && <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />}
                <span className="truncate">{stageText}</span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-elevated">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-200 ease-out"
                  style={{ width: `${progress}%` }}
                />
              </div>

              <div className="flex items-center justify-between font-mono text-[11.5px] tabular-nums text-textSecondary">
                <span>
                  New leads: <strong className="text-textPrimary">{stats.found}</strong> · Merged:{" "}
                  <strong className="text-textPrimary">{stats.merged}</strong>
                </span>
                <span>{progress}%</span>
              </div>
            </div>

            <div className="flex-1 rounded-xl border border-borderSubtle bg-surface p-4">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-[12px] font-semibold text-textPrimary">Recent Jobs</span>
                <button
                  onClick={() => setActiveView("leads")}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-accent hover:underline"
                >
                  Open Leads CRM <ArrowRight className="h-3 w-3" />
                </button>
              </div>
              {recentJobs.length === 0 ? (
                <p className="py-4 text-center text-[12px] text-textMuted">
                  No scraping jobs run yet.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {recentJobs.slice(0, 5).map((job) => (
                    <div
                      key={job.id}
                      className="flex items-center justify-between rounded-lg border border-borderSubtle bg-elevated/40 px-3 py-2 text-[12px]"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-textPrimary">{job.niche}</div>
                        <div className="truncate font-mono text-[10.5px] text-textMuted">
                          {job.platforms.join(", ")}
                        </div>
                      </div>
                      <div className="text-right font-mono text-[11px] tabular-nums">
                        <div className="text-textPrimary">{job.leads_found} leads</div>
                        <div className="text-[10px] text-textMuted">{job.status}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Live Streamed Leads Table */}
        {streamedLeads.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-borderSubtle bg-surface">
            <div className="flex items-center justify-between border-b border-borderSubtle px-4 py-2.5">
              <span className="text-[12.5px] font-semibold text-textPrimary">
                Discovered Leads Stream ({streamedLeads.length})
              </span>
              <button
                onClick={() => setActiveView("leads")}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-soft)] px-2.5 py-1 text-[11.5px] font-medium text-accent hover:bg-accent hover:text-white transition-colors"
              >
                Filter & Launch Outreach <ArrowRight className="h-3 w-3" />
              </button>
            </div>
            <div className="max-h-[320px] overflow-y-auto">
              <table className="w-full border-collapse text-left text-[12.5px]">
                <thead className="sticky top-0 bg-elevated text-[11px] font-medium uppercase tracking-wider text-textMuted">
                  <tr>
                    <th className="px-4 py-2">Name / Business</th>
                    <th className="px-3 py-2">Platform</th>
                    <th className="px-3 py-2">Email</th>
                    <th className="px-3 py-2 text-right">Audience</th>
                    <th className="px-3 py-2 text-right">Audit Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderSubtle">
                  {streamedLeads.map((lead) => (
                    <tr
                      key={lead.id}
                      onClick={() => setDrawerLead(lead)}
                      className="cursor-pointer transition-colors hover:bg-hover"
                    >
                      <td className="px-4 py-2 font-medium text-textPrimary">{lead.name}</td>
                      <td className="px-3 py-2">
                        <PlatformBadge platform={lead.platform} />
                      </td>
                      <td className="px-3 py-2 font-mono text-[11.5px] text-textSecondary">
                        {lead.email || "—"}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-textSecondary">
                        {formatNumber(lead.audience_count)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <ScorePill score={lead.website_score} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
