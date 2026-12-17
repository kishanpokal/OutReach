import { Globe, Instagram, Youtube, Share2 } from "lucide-react";
import { cn } from "../lib/utils";
import type { LeadStatus, PlatformType, QueueStatus } from "../types";

const LEAD_STATUS_STYLES: Record<LeadStatus, string> = {
  NEW: "bg-slate-500/15 text-textSecondary border-slate-500/30",
  QUEUED: "bg-indigo-500/15 text-indigo-400 border-indigo-500/30",
  CONTACTED: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  REPLIED: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  DNC: "bg-rose-500/15 text-rose-500 border-rose-500/30",
};

const QUEUE_STATUS_STYLES: Record<QueueStatus, string> = {
  PENDING: "bg-slate-500/15 text-slate-400 border-slate-500/30",
  SENDING: "bg-indigo-500/15 text-indigo-400 border-indigo-500/30",
  SENT: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  FAILED: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  SKIPPED: "bg-amber-500/15 text-amber-400 border-amber-500/30",
};

export function LeadStatusBadge({ status }: { status: LeadStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-medium tracking-wide",
        LEAD_STATUS_STYLES[status] || LEAD_STATUS_STYLES.NEW
      )}
    >
      {status}
    </span>
  );
}

export function QueueStatusBadge({ status }: { status: QueueStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-medium tracking-wide",
        QUEUE_STATUS_STYLES[status] || QUEUE_STATUS_STYLES.PENDING
      )}
    >
      {status}
    </span>
  );
}

export function PlatformBadge({ platform }: { platform: PlatformType }) {
  const meta: Record<PlatformType, { label: string; cls: string; icon: typeof Globe }> = {
    YOUTUBE: {
      label: "YouTube",
      cls: "bg-rose-500/12 text-rose-400 border-rose-500/25",
      icon: Youtube,
    },
    INSTAGRAM: {
      label: "Instagram",
      cls: "bg-fuchsia-500/12 text-fuchsia-400 border-fuchsia-500/25",
      icon: Instagram,
    },
    FACEBOOK: {
      label: "Facebook",
      cls: "bg-blue-500/12 text-blue-400 border-blue-500/25",
      icon: Share2,
    },
    WEBSITE: {
      label: "Website",
      cls: "bg-emerald-500/12 text-emerald-400 border-emerald-500/25",
      icon: Globe,
    },
  };
  const cfg = meta[platform] || meta.WEBSITE;
  const Icon = cfg.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium",
        cfg.cls
      )}
    >
      <Icon className="h-3 w-3" strokeWidth={1.6} />
      {cfg.label}
    </span>
  );
}

export function ScorePill({ score }: { score: number | null }) {
  if (score === null || score === undefined) {
    return <span className="font-mono text-[11px] text-textMuted">—</span>;
  }
  const color =
    score < 50
      ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
      : score < 75
        ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
        : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums",
        color
      )}
    >
      {score}/100
    </span>
  );
}
