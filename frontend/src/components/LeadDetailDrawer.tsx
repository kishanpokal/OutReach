import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { api } from "../lib/api";
import { copyText, openExternalUrl } from "../lib/desktop";
import { cn, formatExactNumber, formatRelativeTime, parseAuditSummary } from "../lib/utils";
import { useAppStore } from "../store/useAppStore";
import type { LeadStatus } from "../types";
import { LeadStatusBadge, PlatformBadge, ScorePill } from "./StatusBadge";

const STATUS_OPTIONS: LeadStatus[] = ["NEW", "QUEUED", "CONTACTED", "REPLIED", "DNC"];

export function LeadDetailDrawer({ onLeadUpdated }: { onLeadUpdated?: () => void }) {
  const { drawerLead, setDrawerLead, openOutreachWithLeads, pushToast } = useAppStore();
  const [auditing, setAuditing] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);

  if (!drawerLead) return null;

  const audit = parseAuditSummary(drawerLead.audit_summary);
  let extra: Record<string, unknown> = {};
  try {
    extra = drawerLead.extra_json ? JSON.parse(drawerLead.extra_json) : {};
  } catch {
    extra = {};
  }

  const handleStatusChange = async (nextStatus: LeadStatus) => {
    setUpdatingStatus(true);
    try {
      const res = await api.updateLead(drawerLead.id, { status: nextStatus });
      setDrawerLead(res.lead);
      onLeadUpdated?.();
      pushToast({ type: "success", title: `Status updated to ${nextStatus}` });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Failed to update status",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleReaudit = async () => {
    setAuditing(true);
    try {
      const res = await api.auditLead(drawerLead.id);
      setDrawerLead(res.lead);
      onLeadUpdated?.();
      pushToast({
        type: "success",
        title: `Website audited: ${res.lead.website_score ?? "—"}/100`,
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Audit failed",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setAuditing(false);
    }
  };

  const handleCopyEmail = async () => {
    if (!drawerLead.email) return;
    await copyText(drawerLead.email);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-[var(--scrim)] backdrop-blur-[1px]"
      onClick={() => setDrawerLead(null)}
    >
      <aside
        className="flex h-full w-full max-w-[460px] flex-col border-l border-borderStrong bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-borderSubtle px-5 py-4">
          <div className="min-w-0">
            <div className="mb-1.5 flex items-center gap-2">
              <PlatformBadge platform={drawerLead.platform} />
              <LeadStatusBadge status={drawerLead.status} />
            </div>
            <h2 className="truncate text-[16px] font-semibold text-textPrimary">
              {drawerLead.name}
            </h2>
            <p className="truncate font-mono text-[11.5px] text-textSecondary">
              {drawerLead.niche}
              {drawerLead.location ? ` · ${drawerLead.location}` : ""}
            </p>
          </div>
          <button
            onClick={() => setDrawerLead(null)}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-textSecondary hover:bg-hover hover:text-textPrimary"
            aria-label="Close drawer"
          >
            <X className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Status Selector */}
          <section>
            <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-textMuted">
              Outreach Status
            </label>
            <div className="flex flex-wrap gap-1.5">
              {STATUS_OPTIONS.map((st) => (
                <button
                  key={st}
                  disabled={updatingStatus}
                  onClick={() => handleStatusChange(st)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors duration-100",
                    drawerLead.status === st
                      ? "border-accent bg-[var(--accent-soft)] text-accent"
                      : "border-borderSubtle bg-elevated text-textSecondary hover:border-borderStrong hover:text-textPrimary"
                  )}
                >
                  {st}
                </button>
              ))}
            </div>
          </section>

          {/* Key Metrics & Contact */}
          <section className="rounded-lg border border-borderSubtle bg-elevated/50 p-3.5 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] text-textMuted">Audience</div>
                <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[14px] font-semibold tabular-nums text-textPrimary">
                  <Users className="h-3.5 w-3.5 text-textMuted" />
                  {formatExactNumber(drawerLead.audience_count)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-textMuted">Last Contacted</div>
                <div className="mt-0.5 font-mono text-[12.5px] text-textSecondary">
                  {formatRelativeTime(drawerLead.last_contacted_at)}
                </div>
              </div>
            </div>

            <div className="space-y-2 border-t border-borderSubtle pt-3">
              <div className="flex items-center justify-between gap-2 text-[12.5px]">
                <span className="flex items-center gap-2 text-textSecondary truncate">
                  <Mail className="h-3.5 w-3.5 shrink-0 text-textMuted" />
                  <span className="truncate font-mono text-[12px]">
                    {drawerLead.email || "No email extracted"}
                  </span>
                </span>
                {drawerLead.email && (
                  <button
                    onClick={handleCopyEmail}
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-textSecondary hover:bg-hover hover:text-textPrimary"
                  >
                    {copiedEmail ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedEmail ? "Copied" : "Copy"}
                  </button>
                )}
              </div>

              {drawerLead.phone && (
                <div className="flex items-center gap-2 text-[12.5px] text-textSecondary">
                  <Phone className="h-3.5 w-3.5 shrink-0 text-textMuted" />
                  <span className="font-mono text-[12px]">{drawerLead.phone}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 text-[12.5px]">
                <span className="flex items-center gap-2 text-textSecondary truncate">
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-textMuted" />
                  <span className="truncate font-mono text-[11.5px]">{drawerLead.handle_or_url}</span>
                </span>
                <button
                  onClick={() => openExternalUrl(drawerLead.handle_or_url)}
                  className="shrink-0 rounded px-2 py-0.5 text-[11px] font-medium text-accent hover:bg-[var(--accent-soft)]"
                >
                  Open
                </button>
              </div>

              {drawerLead.website_url && drawerLead.website_url !== drawerLead.handle_or_url && (
                <div className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="flex items-center gap-2 text-textSecondary truncate">
                    <Globe className="h-3.5 w-3.5 shrink-0 text-textMuted" />
                    <span className="truncate font-mono text-[11.5px]">{drawerLead.website_url}</span>
                  </span>
                  <button
                    onClick={() => openExternalUrl(drawerLead.website_url!)}
                    className="shrink-0 rounded px-2 py-0.5 text-[11px] font-medium text-accent hover:bg-[var(--accent-soft)]"
                  >
                    Visit
                  </button>
                </div>
              )}

              {drawerLead.location && (
                <div className="flex items-center gap-2 text-[12px] text-textSecondary">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-textMuted" />
                  <span>{drawerLead.location}</span>
                </div>
              )}
            </div>
          </section>

          {/* Website Technical Audit Breakdown */}
          <section className="rounded-lg border border-borderSubtle bg-elevated/40 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-semibold text-textPrimary">Website Audit</span>
                <ScorePill score={drawerLead.website_score} />
              </div>
              {(drawerLead.website_url || drawerLead.platform === "WEBSITE") && (
                <button
                  onClick={handleReaudit}
                  disabled={auditing}
                  className="inline-flex items-center gap-1.5 rounded-md border border-borderSubtle bg-surface px-2.5 py-1 text-[11px] font-medium text-textPrimary transition-colors hover:bg-hover disabled:opacity-50"
                >
                  <RefreshCw className={cn("h-3 w-3", auditing && "animate-spin")} />
                  {auditing ? "Auditing..." : "Run Live Audit"}
                </button>
              )}
            </div>

            {audit ? (
              <>
                <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                  <div className="flex items-center gap-1.5 rounded border border-borderSubtle bg-surface px-2.5 py-1.5">
                    {audit.checks?.ssl ? (
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                    )}
                    <span className="text-textSecondary">
                      SSL: {audit.checks?.ssl ? "Valid HTTPS" : "Missing"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded border border-borderSubtle bg-surface px-2.5 py-1.5">
                    <Smartphone
                      className={cn(
                        "h-3.5 w-3.5",
                        audit.checks?.mobile_friendly ? "text-emerald-400" : "text-rose-400"
                      )}
                    />
                    <span className="text-textSecondary">
                      Mobile: {audit.checks?.mobile_friendly ? "Responsive" : "Not Optimized"}
                    </span>
                  </div>
                  <div className="rounded border border-borderSubtle bg-surface px-2.5 py-1.5 font-mono text-textSecondary">
                    TTFB: {audit.checks?.ttfb_ms ? `${audit.checks.ttfb_ms}ms` : "—"}
                  </div>
                  <div className="rounded border border-borderSubtle bg-surface px-2.5 py-1.5 font-mono text-textSecondary">
                    CMS: {audit.checks?.cms || "Unknown"}
                  </div>
                </div>

                {audit.issues && audit.issues.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-textMuted">Detected Pitch Hooks</div>
                    {audit.issues.map((issue, i) => (
                      <div
                        key={i}
                        className="flex items-start gap-2 rounded-md border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[12px] text-amber-500"
                      >
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{issue}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-[12px] text-emerald-400">
                    No critical technical issues flagged.
                  </div>
                )}
              </>
            ) : (
              <div className="text-[12px] text-textMuted">
                {drawerLead.website_url
                  ? "Click 'Run Live Audit' to check SSL, TTFB speed, viewport, and CMS."
                  : "No website URL attached to this lead."}
              </div>
            )}
          </section>

          {/* Extra Platform Metadata */}
          {Object.keys(extra).length > 0 && (
            <section className="rounded-lg border border-borderSubtle bg-elevated/40 p-3.5 space-y-2">
              <div className="text-[11px] font-medium uppercase tracking-wider text-textMuted">
                Platform Metadata
              </div>
              {typeof extra.video_count === "number" && (
                <div className="text-[12px] text-textSecondary">
                  Videos published: <span className="font-mono text-textPrimary">{extra.video_count}</span>
                </div>
              )}
              {typeof extra.last_upload_date === "string" && (
                <div className="text-[12px] text-textSecondary">
                  Last upload: <span className="font-mono text-textPrimary">{extra.last_upload_date}</span>
                </div>
              )}
              {typeof extra.bio === "string" && extra.bio && (
                <p className="text-[12px] leading-relaxed text-textSecondary">{extra.bio}</p>
              )}
            </section>
          )}
        </div>

        {/* Drawer Footer CTA */}
        <div className="flex items-center gap-2 border-t border-borderSubtle px-5 py-3.5">
          <button
            onClick={() => {
              const id = drawerLead.id;
              setDrawerLead(null);
              openOutreachWithLeads([id], "composer");
            }}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2 text-[13px] font-medium text-white transition-colors duration-100 hover:bg-accentHover"
          >
            <Send className="h-3.5 w-3.5" />
            Launch Outreach for This Lead
          </button>
        </div>
      </aside>
    </div>
  );
}
