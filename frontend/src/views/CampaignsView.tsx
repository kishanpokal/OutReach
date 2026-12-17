import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Instagram,
  Mail,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Save,
  Share2,
  SkipForward,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PlatformBadge, QueueStatusBadge } from "../components/StatusBadge";
import { api } from "../lib/api";
import { copyText, openExternalUrl } from "../lib/desktop";
import { cn, formatNumber, formatRelativeTime } from "../lib/utils";
import { useAppStore } from "../store/useAppStore";
import type {
  GmailWorkerStatus,
  OutreachChannel,
  OutreachPreview,
  QueueItem,
  TemplateItem,
} from "../types";

const VARIABLES = [
  "{{first_name}}",
  "{{channel_name}}",
  "{{subscriber_count}}",
  "{{website_url}}",
  "{{audit_issue}}",
  "{{niche}}",
];

export function CampaignsView() {
  const {
    selectedLeadIds,
    setSelectedLeadIds,
    campaignInitialTab,
    setCampaignInitialTab,
    setActiveView,
    pushToast,
  } = useAppStore();

  const [tab, setTab] = useState<"composer" | "gmail_queue" | "social_dm">(campaignInitialTab);
  useEffect(() => {
    setTab(campaignInitialTab);
  }, [campaignInitialTab]);

  // Composer state
  const [channel, setChannel] = useState<OutreachChannel>("GMAIL");
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [templateName, setTemplateName] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [skipAlreadyContacted, setSkipAlreadyContacted] = useState(true);
  const [previews, setPreviews] = useState<OutreachPreview[]>([]);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [launching, setLaunching] = useState(false);

  // Queue state
  const [gmailQueue, setGmailQueue] = useState<QueueItem[]>([]);
  const [dmQueue, setDmQueue] = useState<QueueItem[]>([]);
  const [worker, setWorker] = useState<GmailWorkerStatus>({
    running: true,
    paused: false,
    limit_reached: false,
    next_send_eta_seconds: null,
    current_item_id: null,
  });
  const [quota, setQuota] = useState({ sent: 0, limit: 40 });
  const [copiedAndOpenedId, setCopiedAndOpenedId] = useState<string | null>(null);

  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const loadTemplates = useCallback(async () => {
    try {
      const res = await api.listTemplates();
      setTemplates(res.templates);
      if (res.templates.length > 0 && !selectedTemplateId) {
        const first = res.templates[0];
        setSelectedTemplateId(first.id);
        setTemplateName(first.name);
        setSubject(first.subject || "");
        setBody(first.body);
      }
    } catch {
      // ignore
    }
  }, [selectedTemplateId]);

  const loadQueues = useCallback(async () => {
    try {
      const [gRes, dmRes] = await Promise.all([
        api.getQueue("GMAIL"),
        api.getQueue("SOCIAL_DM"),
      ]);
      setGmailQueue(gRes.items);
      setWorker(gRes.worker);
      setQuota({ sent: gRes.sent_last_24h, limit: gRes.daily_limit });
      setDmQueue(dmRes.items);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadTemplates();
    loadQueues();
  }, [loadTemplates, loadQueues]);

  useEffect(() => {
    if (tab !== "gmail_queue") return;
    const interval = setInterval(loadQueues, 2000);
    return () => clearInterval(interval);
  }, [tab, loadQueues]);

  // Auto-render live previews when selectedLeadIds / subject / body change
  useEffect(() => {
    if (selectedLeadIds.length === 0 || !body.trim()) {
      setPreviews([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await api.previewOutreach({
          lead_ids: selectedLeadIds.slice(0, 50),
          subject: channel === "GMAIL" ? subject : undefined,
          body,
        });
        setPreviews(res.previews);
        setPreviewIdx((idx) => Math.min(idx, Math.max(0, res.previews.length - 1)));
      } catch {
        // ignore
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [body, channel, selectedLeadIds, subject]);

  const handleSelectTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setTemplateName(tpl.name);
    setSubject(tpl.subject || "");
    setBody(tpl.body);
    if (tpl.channel === "EMAIL") {
      setChannel("GMAIL");
    } else if (channel === "GMAIL") {
      setChannel("INSTAGRAM_DM");
    }
  };

  const insertVariable = (token: string) => {
    const el = bodyRef.current;
    if (!el) {
      setBody((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    }, 0);
  };

  const handleSaveTemplate = async (asNew = false) => {
    const tplChannel = channel === "GMAIL" ? "EMAIL" : "SOCIAL_DM";
    if (!body.trim()) return;
    try {
      if (asNew || !selectedTemplateId) {
        const name = templateName.trim() || `Custom ${tplChannel} Pitch`;
        const res = await api.createTemplate({
          name,
          channel: tplChannel,
          subject: tplChannel === "EMAIL" ? subject : null,
          body,
        });
        await loadTemplates();
        setSelectedTemplateId(res.template.id);
        pushToast({ type: "success", title: `Saved template "${res.template.name}"` });
      } else {
        const res = await api.updateTemplate(selectedTemplateId, {
          name: templateName.trim() || "Updated Template",
          channel: tplChannel,
          subject: tplChannel === "EMAIL" ? subject : null,
          body,
        });
        await loadTemplates();
        pushToast({ type: "success", title: `Updated template "${res.template.name}"` });
      }
    } catch (err) {
      pushToast({
        type: "error",
        title: "Template save failed",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleDeleteTemplate = async () => {
    if (!selectedTemplateId) return;
    try {
      await api.deleteTemplate(selectedTemplateId);
      setSelectedTemplateId("");
      await loadTemplates();
      pushToast({ type: "info", title: "Template deleted" });
    } catch {
      // ignore
    }
  };

  const handleQuickLoadEligibleLeads = async () => {
    try {
      const params =
        channel === "GMAIL"
          ? { status: "NEW", has_email: true, limit: 25 }
          : {
              status: "NEW",
              platform: channel === "INSTAGRAM_DM" ? "INSTAGRAM" : "FACEBOOK",
              limit: 25,
            };
      const res = await api.listLeads(params);
      if (res.leads.length === 0) {
        pushToast({
          type: "info",
          title: "No eligible NEW leads found",
          description: "Run a Discover job first or select leads in the CRM table.",
        });
        return;
      }
      setSelectedLeadIds(res.leads.map((l) => l.id));
      pushToast({
        type: "success",
        title: `Loaded ${res.leads.length} eligible leads`,
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not load leads",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleLaunchCampaign = async () => {
    if (selectedLeadIds.length === 0) {
      pushToast({ type: "error", title: "Select at least 1 lead first" });
      return;
    }
    setLaunching(true);
    try {
      const res = await api.launchOutreach({
        lead_ids: selectedLeadIds,
        channel,
        template_id: selectedTemplateId || null,
        subject: channel === "GMAIL" ? subject : null,
        body,
        skip_dnc_and_contacted: skipAlreadyContacted,
      });
      await loadQueues();
      pushToast({
        type: "success",
        title: `Queued ${res.queued_count} ${channel === "GMAIL" ? "emails" : "DMs"}`,
        description:
          res.skipped_count > 0
            ? `${res.skipped_count} skipped (duplicate, missing email, or DNC)`
            : undefined,
      });
      const nextTab = channel === "GMAIL" ? "gmail_queue" : "social_dm";
      setTab(nextTab);
      setCampaignInitialTab(nextTab);
    } catch (err) {
      pushToast({
        type: "error",
        title: "Failed to launch campaign",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLaunching(false);
    }
  };

  const activePreview = previews[previewIdx];

  // Social DM Runner current item (first PENDING item)
  const pendingDms = useMemo(() => dmQueue.filter((i) => i.status === "PENDING"), [dmQueue]);
  const completedDmsCount = useMemo(
    () => dmQueue.filter((i) => i.status === "SENT").length,
    [dmQueue]
  );
  const currentDm = pendingDms[0] || null;

  const handleOpenAndCopyDm = async (item: QueueItem) => {
    await copyText(item.rendered_body);
    await openExternalUrl(item.lead_handle_or_url);
    setCopiedAndOpenedId(item.id);
    pushToast({
      type: "info",
      title: "Copied DM & opened profile",
      description: "Paste (Ctrl+V / Cmd+V), review, send, then click Mark Sent & Next.",
    });
  };

  const handleDmDecision = async (itemId: string, status: "SENT" | "SKIPPED") => {
    try {
      await api.patchOutreachStatus(itemId, status);
      setCopiedAndOpenedId(null);
      await loadQueues();
      pushToast({
        type: "success",
        title: status === "SENT" ? "Logged as Contacted" : "Skipped lead",
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Failed to update DM status",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Top Sub-navigation Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borderSubtle bg-surface px-5 py-3">
        <div>
          <h1 className="text-[17px] font-semibold tracking-tight text-textPrimary">
            Campaigns & Outreach Runner
          </h1>
        </div>

        <div className="flex items-center rounded-lg border border-borderSubtle bg-elevated p-1">
          <button
            onClick={() => {
              setTab("composer");
              setCampaignInitialTab("composer");
            }}
            className={cn(
              "rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
              tab === "composer"
                ? "bg-surface text-textPrimary shadow-sm"
                : "text-textSecondary hover:text-textPrimary"
            )}
          >
            Split Composer
          </button>
          <button
            onClick={() => {
              setTab("gmail_queue");
              setCampaignInitialTab("gmail_queue");
            }}
            className={cn(
              "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
              tab === "gmail_queue"
                ? "bg-surface text-textPrimary shadow-sm"
                : "text-textSecondary hover:text-textPrimary"
            )}
          >
            Gmail Queue
            <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px]">
              {gmailQueue.filter((q) => q.status === "PENDING").length}
            </span>
          </button>
          <button
            onClick={() => {
              setTab("social_dm");
              setCampaignInitialTab("social_dm");
            }}
            className={cn(
              "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
              tab === "social_dm"
                ? "bg-surface text-textPrimary shadow-sm"
                : "text-textSecondary hover:text-textPrimary"
            )}
          >
            Social DM Rapid-Fire
            <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px]">
              {pendingDms.length}
            </span>
          </button>
        </div>
      </div>

      {/* TAB 1: SPLIT-SCREEN COMPOSER */}
      {tab === "composer" && (
        <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
          {/* Left Pane: Template + Variables + Channel */}
          <div className="flex flex-col gap-4 overflow-y-auto border-r border-borderSubtle p-5 lg:col-span-6">
            {/* Target Selection Banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-borderSubtle bg-surface px-3.5 py-2.5">
              <div>
                <div className="text-[12.5px] font-medium text-textPrimary">
                  Target Leads:{" "}
                  <span className="font-mono text-accent">{selectedLeadIds.length} selected</span>
                </div>
                <div className="text-[11px] text-textMuted">
                  Duplicate & DNC leads are automatically protected
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleQuickLoadEligibleLeads}
                  className="rounded-md border border-borderSubtle bg-elevated px-2.5 py-1 text-[11.5px] font-medium text-textPrimary hover:bg-hover"
                >
                  Auto-Pick Top 25
                </button>
                <button
                  onClick={() => setActiveView("leads")}
                  className="rounded-md border border-borderSubtle bg-elevated px-2.5 py-1 text-[11.5px] text-textSecondary hover:bg-hover hover:text-textPrimary"
                >
                  Pick in CRM
                </button>
              </div>
            </div>

            {/* Channel Selector */}
            <div>
              <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-textMuted">
                Outreach Channel
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "GMAIL", label: "Gmail (Auto)", icon: Mail },
                    { id: "INSTAGRAM_DM", label: "Instagram DM", icon: Instagram },
                    { id: "FACEBOOK_DM", label: "Facebook DM", icon: Share2 },
                  ] as const
                ).map((ch) => {
                  const Icon = ch.icon;
                  const active = channel === ch.id;
                  return (
                    <button
                      key={ch.id}
                      onClick={() => {
                        setChannel(ch.id);
                        const wantTplChannel = ch.id === "GMAIL" ? "EMAIL" : "SOCIAL_DM";
                        const currentTpl = templates.find((t) => t.id === selectedTemplateId);
                        if (!currentTpl || currentTpl.channel !== wantTplChannel) {
                          const match =
                            templates.find(
                              (t) =>
                                t.channel === wantTplChannel &&
                                (ch.id === "INSTAGRAM_DM"
                                  ? t.name.toLowerCase().includes("instagram")
                                  : ch.id === "FACEBOOK_DM"
                                    ? t.name.toLowerCase().includes("facebook")
                                    : true)
                            ) || templates.find((t) => t.channel === wantTplChannel);
                          if (match) {
                            setSelectedTemplateId(match.id);
                            setTemplateName(match.name);
                            setSubject(match.subject || "");
                            setBody(match.body);
                          }
                        }
                      }}
                      className={cn(
                        "flex items-center justify-center gap-1.5 rounded-lg border py-2 text-[12px] font-medium transition-colors",
                        active
                          ? "border-accent bg-[var(--accent-soft)] text-accent"
                          : "border-borderSubtle bg-surface text-textSecondary hover:bg-hover hover:text-textPrimary"
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {ch.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Template Library Bar */}
            <div className="space-y-2 rounded-lg border border-borderSubtle bg-surface p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-textMuted">
                  Template Library
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleSaveTemplate(false)}
                    title="Update selected template"
                    className="inline-flex items-center gap-1 rounded border border-borderSubtle bg-elevated px-2 py-1 text-[11px] text-textSecondary hover:text-textPrimary"
                  >
                    <Save className="h-3 w-3" /> Save
                  </button>
                  <button
                    onClick={() => handleSaveTemplate(true)}
                    title="Save as new template"
                    className="inline-flex items-center gap-1 rounded border border-borderSubtle bg-elevated px-2 py-1 text-[11px] text-textSecondary hover:text-textPrimary"
                  >
                    <Plus className="h-3 w-3" /> Save As New
                  </button>
                  {selectedTemplateId && (
                    <button
                      onClick={handleDeleteTemplate}
                      title="Delete template"
                      className="rounded border border-borderSubtle bg-elevated p-1 text-textMuted hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select
                  value={selectedTemplateId}
                  onChange={(e) => handleSelectTemplate(e.target.value)}
                  className="w-full truncate rounded-md border border-borderSubtle bg-elevated px-2.5 py-1.5 text-[12px] text-textPrimary focus:border-accent focus:outline-none"
                >
                  <option value="">-- Choose Saved Template --</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      [{t.channel}] {t.name}
                    </option>
                  ))}
                </select>
                <input
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  placeholder="Template name..."
                  className="rounded-md border border-borderSubtle bg-elevated px-2.5 py-1.5 text-[12px] text-textPrimary placeholder:text-textMuted focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            {/* Subject & Variables */}
            {channel === "GMAIL" && (
              <div>
                <label className="mb-1 block text-[11.5px] font-medium text-textSecondary">
                  Email Subject
                </label>
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Quick idea for {{channel_name}}"
                  className="w-full rounded-lg border border-borderSubtle bg-surface px-3 py-2 text-[13px] text-textPrimary focus:border-accent focus:outline-none"
                />
              </div>
            )}

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11.5px] font-medium text-textSecondary">
                  Message Body
                </label>
                <div className="flex flex-wrap gap-1">
                  {VARIABLES.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => insertVariable(v)}
                      className="rounded border border-borderSubtle bg-elevated px-1.5 py-0.5 font-mono text-[10.5px] text-accent hover:border-accent"
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                ref={bodyRef}
                rows={9}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write your personalized pitch..."
                className="w-full rounded-lg border border-borderSubtle bg-surface p-3 font-sans text-[13px] leading-relaxed text-textPrimary focus:border-accent focus:outline-none"
              />
            </div>

            {/* Launch Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-borderSubtle pt-3">
              <label className="flex items-center gap-2 text-[12px] text-textSecondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={skipAlreadyContacted}
                  onChange={(e) => setSkipAlreadyContacted(e.target.checked)}
                  className="h-3.5 w-3.5 accent-indigo-500"
                />
                Skip Contacted / Replied / DNC leads
              </label>

              <button
                onClick={handleLaunchCampaign}
                disabled={launching || selectedLeadIds.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-[13px] font-medium text-white shadow-sm transition-colors hover:bg-accentHover disabled:opacity-50"
              >
                <Rocket className="h-4 w-4" />
                {launching
                  ? "Queuing..."
                  : channel === "GMAIL"
                    ? "Launch Gmail Queue"
                    : "Queue & Open DM Runner"}
              </button>
            </div>
          </div>

          {/* Right Pane: Live Preview per Lead */}
          <div className="flex flex-col overflow-y-auto bg-canvas p-5 lg:col-span-6">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-[13.5px] font-semibold text-textPrimary">
                  Live Personalized Preview
                </h2>
                <p className="text-[11.5px] text-textMuted">
                  Inspect exact rendered variables and missing fields before sending
                </p>
              </div>
              {previews.length > 0 && (
                <div className="flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-surface px-2 py-1">
                  <button
                    onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
                    disabled={previewIdx === 0}
                    className="rounded p-1 text-textSecondary hover:bg-hover disabled:opacity-30"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono text-[11.5px] tabular-nums text-textPrimary">
                    {previewIdx + 1} / {previews.length}
                  </span>
                  <button
                    onClick={() => setPreviewIdx((i) => Math.min(previews.length - 1, i + 1))}
                    disabled={previewIdx >= previews.length - 1}
                    className="rounded p-1 text-textSecondary hover:bg-hover disabled:opacity-30"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            {!activePreview ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-borderStrong bg-surface/40 p-8 text-center">
                <p className="text-[13px] font-medium text-textSecondary">
                  No leads selected for preview
                </p>
                <p className="mt-1 text-[12px] text-textMuted">
                  Click "Auto-Pick Top 25" or select leads from the Leads CRM table.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {activePreview.missing_variables.length > 0 && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[12px] text-amber-500">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <span className="font-semibold">Missing variables for this lead: </span>
                      <span className="font-mono">
                        {activePreview.missing_variables.join(", ")}
                      </span>
                    </div>
                  </div>
                )}

                {channel === "GMAIL" && !activePreview.email && (
                  <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-[12px] text-rose-400">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      This lead has no extracted email address and will be skipped on Gmail launch.
                    </span>
                  </div>
                )}

                <div className="rounded-xl border border-borderSubtle bg-surface p-5 shadow-sm space-y-3">
                  <div className="flex items-center justify-between border-b border-borderSubtle pb-3">
                    <div>
                      <div className="text-[13.5px] font-semibold text-textPrimary">
                        {activePreview.lead_name}
                      </div>
                      <div className="font-mono text-[11.5px] text-textSecondary">
                        {channel === "GMAIL"
                          ? activePreview.email || "No email"
                          : activePreview.handle_or_url}
                      </div>
                    </div>
                    <PlatformBadge platform={activePreview.platform} />
                  </div>

                  {channel === "GMAIL" && (
                    <div className="border-b border-borderSubtle pb-2.5 text-[12.5px]">
                      <span className="text-textMuted">Subject: </span>
                      <span className="font-medium text-textPrimary">
                        {activePreview.rendered_subject || "(No subject)"}
                      </span>
                    </div>
                  )}

                  <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-textPrimary">
                    {activePreview.rendered_body}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: GMAIL BACKGROUND QUEUE */}
      {tab === "gmail_queue" && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-[1100px] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-borderSubtle bg-surface p-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <span className="text-[14px] font-semibold text-textPrimary">
                    Automated Gmail Sender
                  </span>
                  <span
                    className={cn(
                      "rounded-md border px-2 py-0.5 font-mono text-[10.5px]",
                      worker.limit_reached
                        ? "border-amber-500/30 bg-amber-500/15 text-amber-400"
                        : worker.paused
                          ? "border-slate-500/30 bg-slate-500/15 text-textSecondary"
                          : "border-emerald-500/30 bg-emerald-500/15 text-emerald-400"
                    )}
                  >
                    {worker.limit_reached
                      ? "DAILY LIMIT REACHED"
                      : worker.paused
                        ? "PAUSED"
                        : "ACTIVE"}
                  </span>
                  {worker.next_send_eta_seconds !== null && !worker.paused && (
                    <span className="font-mono text-[11.5px] tabular-nums text-accent">
                      Next send in {worker.next_send_eta_seconds}s (jitter delay)
                    </span>
                  )}
                </div>
                <div className="font-mono text-[12px] tabular-nums text-textSecondary">
                  Daily safeguard quota: {quota.sent} / {quota.limit} emails sent in last 24h
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={loadQueues}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-elevated px-3 py-1.5 text-[12px] font-medium text-textSecondary hover:text-textPrimary"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </button>
                <button
                  onClick={async () => {
                    const r = await api.retryFailed();
                    await loadQueues();
                    pushToast({ type: "info", title: `Re-queued ${r.retried} failed emails` });
                  }}
                  className="rounded-lg border border-borderSubtle bg-elevated px-3 py-1.5 text-[12px] font-medium text-textSecondary hover:text-textPrimary"
                >
                  Retry Failed
                </button>
                {worker.paused ? (
                  <button
                    onClick={async () => {
                      const r = await api.resumeGmail();
                      setWorker(r.worker);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-accentHover"
                  >
                    <Play className="h-3.5 w-3.5" /> Resume Queue
                  </button>
                ) : (
                  <button
                    onClick={async () => {
                      const r = await api.pauseGmail();
                      setWorker(r.worker);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 py-1.5 text-[12px] font-medium text-amber-400 hover:bg-amber-500/25"
                  >
                    <Pause className="h-3.5 w-3.5" /> Pause Queue
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-borderSubtle bg-surface">
              <table className="w-full border-collapse text-left text-[12.5px]">
                <thead className="border-b border-borderSubtle bg-elevated text-[11px] font-medium uppercase tracking-wider text-textMuted">
                  <tr>
                    <th className="px-4 py-2.5">Lead</th>
                    <th className="px-3 py-2.5">Recipient</th>
                    <th className="px-3 py-2.5">Subject</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Details / Sent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderSubtle">
                  {gmailQueue.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-textMuted">
                        Gmail outreach queue is empty. Launch a campaign from Split Composer.
                      </td>
                    </tr>
                  ) : (
                    gmailQueue.map((item) => (
                      <tr key={item.id} className="hover:bg-hover/60">
                        <td className="px-4 py-2.5 font-medium text-textPrimary">
                          {item.lead_name}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11.5px] text-textSecondary">
                          {item.lead_email || "—"}
                        </td>
                        <td className="max-w-[260px] truncate px-3 py-2.5 text-textSecondary">
                          {item.rendered_subject || "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          <QueueStatusBadge status={item.status} />
                        </td>
                        <td className="max-w-[280px] truncate px-3 py-2.5 font-mono text-[11px] text-textMuted">
                          {item.error_message ? (
                            <span className="text-rose-400">{item.error_message}</span>
                          ) : item.sent_at ? (
                            `Sent ${formatRelativeTime(item.sent_at)}`
                          ) : (
                            "Waiting in throttled queue"
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: BAN-SAFE SOCIAL DM RAPID-FIRE RUNNER */}
      {tab === "social_dm" && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-[780px] space-y-5">
            <div className="flex items-center justify-between rounded-xl border border-borderSubtle bg-surface px-4 py-3">
              <div>
                <div className="text-[13px] font-semibold text-textPrimary">
                  Ban-Safe Rapid-Fire DM Workflow
                </div>
                <div className="text-[11.5px] text-textSecondary">
                  Human-in-the-loop: 1-click Copy & Open Profile → Paste & Send → Mark Sent & Next
                </div>
              </div>
              <div className="font-mono text-[12px] tabular-nums text-textPrimary">
                {completedDmsCount} sent · {pendingDms.length} remaining
              </div>
            </div>

            {!currentDm ? (
              <div className="rounded-xl border border-borderSubtle bg-surface p-10 text-center space-y-2">
                <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" />
                <div className="text-[15px] font-semibold text-textPrimary">
                  Social DM Queue Clear
                </div>
                <p className="text-[12.5px] text-textSecondary">
                  All queued Instagram and Facebook DMs have been processed. Select leads and choose
                  Instagram DM or Facebook DM in Split Composer to start another rapid-fire batch.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-borderStrong bg-surface p-6 shadow-lg space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-borderSubtle pb-4">
                  <div>
                    <div className="mb-1.5 flex items-center gap-2">
                      <PlatformBadge platform={currentDm.lead_platform} />
                      <span className="font-mono text-[11px] text-textMuted">
                        {formatNumber(currentDm.lead_audience_count)} followers · {currentDm.lead_niche}
                      </span>
                    </div>
                    <h2 className="text-[18px] font-semibold text-textPrimary">
                      {currentDm.lead_name}
                    </h2>
                    <div className="font-mono text-[12px] text-textSecondary">
                      {currentDm.lead_handle_or_url}
                    </div>
                  </div>
                  <button
                    onClick={() => openExternalUrl(currentDm.lead_handle_or_url)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-borderSubtle bg-elevated px-2.5 py-1.5 text-[11.5px] text-textSecondary hover:text-textPrimary"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Profile Link
                  </button>
                </div>

                <div>
                  <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-textMuted">
                    Ready-to-Paste Personalized DM
                  </div>
                  <div className="rounded-lg border border-borderSubtle bg-canvas p-4 text-[13.5px] leading-relaxed text-textPrimary">
                    {currentDm.rendered_body}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    onClick={() => handleOpenAndCopyDm(currentDm)}
                    className={cn(
                      "inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-[13px] font-semibold transition-colors",
                      copiedAndOpenedId === currentDm.id
                        ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                        : "bg-accent text-white hover:bg-accentHover"
                    )}
                  >
                    {copiedAndOpenedId === currentDm.id ? (
                      <>
                        <Check className="h-4 w-4" /> Copied & Profile Opened
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" /> 1. Open & Copy DM
                      </>
                    )}
                  </button>

                  <button
                    onClick={() => handleDmDecision(currentDm.id, "SENT")}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-[13px] font-semibold text-emerald-400 transition-colors hover:bg-emerald-500/25"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    2. Mark Sent & Next
                  </button>

                  <button
                    onClick={() => handleDmDecision(currentDm.id, "SKIPPED")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-elevated px-3 py-2.5 text-[12.5px] font-medium text-textSecondary hover:bg-hover hover:text-textPrimary"
                  >
                    <SkipForward className="h-4 w-4" />
                    Skip
                  </button>
                </div>
              </div>
            )}

            {/* Up Next List */}
            {pendingDms.length > 1 && (
              <div className="rounded-xl border border-borderSubtle bg-surface p-4">
                <div className="mb-2 text-[11.5px] font-semibold uppercase tracking-wider text-textMuted">
                  Up Next ({pendingDms.length - 1})
                </div>
                <div className="space-y-1.5">
                  {pendingDms.slice(1, 6).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between rounded-lg border border-borderSubtle bg-elevated/40 px-3 py-2 text-[12px]"
                    >
                      <span className="font-medium text-textPrimary">{item.lead_name}</span>
                      <span className="font-mono text-[11px] text-textMuted">
                        {item.channel}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
