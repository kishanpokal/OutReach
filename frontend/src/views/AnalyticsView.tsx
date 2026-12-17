import { Activity, AlertTriangle, CheckCircle2, Mail, RefreshCw, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import { cn, formatRelativeTime } from "../lib/utils";
import type { AnalyticsResponse } from "../types";

export function AnalyticsView() {
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [levelFilter, setLevelFilter] = useState<string>("ALL");

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAnalytics();
      setData(res);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const kpis = data?.kpis;
  const dailyPct = kpis
    ? Math.min(100, Math.round((kpis.sent_today / Math.max(1, kpis.daily_limit)) * 100))
    : 0;

  const filteredLogs = (data?.logs || []).filter((l) =>
    levelFilter === "ALL" ? true : l.level === levelFilter
  );

  const maxDailyTotal = Math.max(
    1,
    ...(data?.daily_series || []).map((d) => d.gmail_sent + d.dm_sent)
  );

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-[1160px] space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[19px] font-semibold tracking-tight text-textPrimary">
              Analytics & Activity Logs
            </h1>
            <p className="text-[12.5px] text-textSecondary">
              Monitor daily Gmail sending limits, campaign throughput, and local background events.
            </p>
          </div>
          <button
            onClick={loadAnalytics}
            className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-surface px-3 py-1.5 text-[12px] font-medium text-textSecondary hover:bg-hover hover:text-textPrimary"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            Refresh
          </button>
        </div>

        {/* Daily Send Limit Meter */}
        <div className="rounded-xl border border-borderSubtle bg-surface p-5">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-accent" />
              <span className="text-[13px] font-semibold text-textPrimary">
                24-Hour Gmail Deliverability Safeguard Meter
              </span>
            </div>
            <span className="font-mono text-[13px] font-semibold tabular-nums text-textPrimary">
              {kpis?.sent_today ?? 0} / {kpis?.daily_limit ?? 40} sent today ({dailyPct}%)
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-elevated">
            <div
              className={cn(
                "h-full rounded-full transition-[width] duration-200",
                dailyPct >= 90 ? "bg-rose-500" : dailyPct >= 70 ? "bg-amber-500" : "bg-emerald-500"
              )}
              style={{ width: `${dailyPct}%` }}
            />
          </div>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[
            {
              label: "Total CRM Leads",
              value: kpis?.total_leads ?? 0,
              sub: `${kpis?.leads_with_email ?? 0} with verified email`,
              icon: Users,
            },
            {
              label: "Total Outreach Sent",
              value: kpis?.total_sent ?? 0,
              sub: `${kpis?.total_pending ?? 0} currently queued`,
              icon: CheckCircle2,
            },
            {
              label: "Contacted / Replied",
              value: `${kpis?.contacted_leads ?? 0}`,
              sub: `${kpis?.reply_rate ?? 0}% reply rate`,
              icon: Activity,
            },
            {
              label: "Failed Deliveries",
              value: kpis?.total_failed ?? 0,
              sub: "Auto-retried up to 3x",
              icon: AlertTriangle,
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="rounded-xl border border-borderSubtle bg-surface p-4"
              >
                <div className="flex items-center justify-between text-[11.5px] font-medium text-textMuted">
                  <span>{card.label}</span>
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <div className="mt-2 font-mono text-[22px] font-semibold tabular-nums text-textPrimary">
                  {card.value}
                </div>
                <div className="mt-0.5 text-[11.5px] text-textSecondary">{card.sub}</div>
              </div>
            );
          })}
        </div>

        {/* Charts Row */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="rounded-xl border border-borderSubtle bg-surface p-5 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between">
              <span className="text-[13px] font-semibold text-textPrimary">
                7-Day Outreach Volume
              </span>
              <div className="flex items-center gap-3 text-[11px] text-textSecondary">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" /> Gmail
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Social DM
                </span>
              </div>
            </div>
            {(data?.daily_series || []).length === 0 ? (
              <div className="py-10 text-center text-[12px] text-textMuted">
                Send your first campaign to visualize daily outreach volume.
              </div>
            ) : (
              <div className="flex h-[150px] items-end gap-3 pt-4">
                {data!.daily_series.map((d) => {
                  const gH = Math.round((d.gmail_sent / maxDailyTotal) * 110);
                  const dmH = Math.round((d.dm_sent / maxDailyTotal) * 110);
                  return (
                    <div key={d.day} className="flex flex-1 flex-col items-center gap-1.5">
                      <div className="flex w-full max-w-[44px] items-end justify-center gap-1">
                        <div
                          className="w-4 rounded-t bg-indigo-500"
                          style={{ height: `${Math.max(4, gH)}px` }}
                          title={`Gmail: ${d.gmail_sent}`}
                        />
                        <div
                          className="w-4 rounded-t bg-emerald-500"
                          style={{ height: `${Math.max(4, dmH)}px` }}
                          title={`Social DM: ${d.dm_sent}`}
                        />
                      </div>
                      <span className="font-mono text-[10px] text-textMuted">
                        {d.day.slice(5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-borderSubtle bg-surface p-5 lg:col-span-5">
            <div className="mb-3 text-[13px] font-semibold text-textPrimary">
              Leads by Platform
            </div>
            {(data?.platforms || []).length === 0 ? (
              <div className="py-10 text-center text-[12px] text-textMuted">
                No platform metrics yet.
              </div>
            ) : (
              <div className="space-y-3">
                {data!.platforms.map((p) => {
                  const pct = Math.round(
                    (p.count / Math.max(1, kpis?.total_leads || 1)) * 100
                  );
                  return (
                    <div key={p.platform} className="space-y-1">
                      <div className="flex justify-between text-[12px]">
                        <span className="font-medium text-textPrimary">{p.platform}</span>
                        <span className="font-mono tabular-nums text-textSecondary">
                          {p.count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Activity Logs */}
        <div className="overflow-hidden rounded-xl border border-borderSubtle bg-surface">
          <div className="flex items-center justify-between border-b border-borderSubtle px-4 py-3">
            <span className="text-[13px] font-semibold text-textPrimary">System Activity Logs</span>
            <div className="flex gap-1">
              {["ALL", "INFO", "WARN", "ERROR"].map((lvl) => (
                <button
                  key={lvl}
                  onClick={() => setLevelFilter(lvl)}
                  className={cn(
                    "rounded px-2 py-0.5 font-mono text-[10.5px] transition-colors",
                    levelFilter === lvl
                      ? "bg-[var(--accent-soft)] text-accent"
                      : "text-textMuted hover:text-textPrimary"
                  )}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>
          <div className="max-h-[280px] overflow-y-auto divide-y divide-borderSubtle">
            {filteredLogs.length === 0 ? (
              <div className="py-10 text-center text-[12px] text-textMuted">
                No activity logs recorded yet.
              </div>
            ) : (
              filteredLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between gap-4 px-4 py-2 text-[12px]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={cn(
                        "w-12 shrink-0 rounded px-1.5 py-0.5 text-center font-mono text-[10px]",
                        log.level === "ERROR"
                          ? "bg-rose-500/15 text-rose-400"
                          : log.level === "WARN"
                            ? "bg-amber-500/15 text-amber-400"
                            : "bg-slate-500/15 text-textSecondary"
                      )}
                    >
                      {log.level}
                    </span>
                    <span className="min-w-[112px] shrink-0 rounded bg-elevated px-2 py-0.5 text-center font-mono text-[10.5px] text-textSecondary">
                      {log.category}
                    </span>
                    <span className="truncate text-textPrimary">{log.message}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-textMuted">
                    {formatRelativeTime(log.created_at)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
