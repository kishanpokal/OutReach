import type {
  AnalyticsResponse,
  GmailAccount,
  GmailWorkerStatus,
  Lead,
  LeadStatus,
  OutreachChannel,
  OutreachPreview,
  PlatformType,
  QueueItem,
  QueueStatus,
  ServiceType,
  SettingsResponse,
  TemplateChannel,
  TemplateItem,
} from "../types";
import { getSessionConfig } from "./desktop";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const session = await getSessionConfig();
  const headers = new Headers(init.headers || {});
  headers.set("Authorization", `Bearer ${session.token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${session.apiBaseUrl}${path}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      detail = errBody.detail || detail;
    } catch {
      // ignore json parse failure
    }
    throw new Error(detail);
  }

  return res.json() as Promise<T>;
}

export const api = {
  async health(): Promise<{ status: string; version: string }> {
    const session = await getSessionConfig();
    const res = await fetch(`${session.apiBaseUrl}/api/health`);
    if (!res.ok) throw new Error("Sidecar offline");
    return res.json();
  },

  async startScrape(payload: {
    service_type: ServiceType;
    niche: string;
    location: string;
    platforms: PlatformType[];
    max_leads: number;
    use_demo_fallback: boolean;
  }): Promise<{ job_id: string; status: string }> {
    return request("/api/jobs/scrape", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async cancelScrape(jobId: string): Promise<void> {
    await request(`/api/jobs/${jobId}/cancel`, { method: "POST" });
  },

  async listScrapeJobs(): Promise<{
    jobs: { id: string; niche: string; platforms: string[]; status: string; leads_found: number; created_at: string }[];
  }> {
    return request("/api/jobs");
  },

  async openJobSocket(jobId: string): Promise<WebSocket> {
    const session = await getSessionConfig();
    return new WebSocket(`${session.wsBaseUrl}/ws/jobs/${jobId}?token=${encodeURIComponent(session.token)}`);
  },

  async listLeads(params: {
    service_type?: string;
    platform?: string;
    status?: string;
    has_email?: boolean;
    min_audience?: number;
    max_audience?: number;
    max_website_score?: number;
    search?: string;
    sort_by?: string;
    sort_dir?: string;
    limit?: number;
  } = {}): Promise<{ leads: Lead[]; total: number; status_counts: Record<string, number> }> {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") {
        qs.set(k, String(v));
      }
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request(`/api/leads${suffix}`);
  },

  async exportLeadsCsv(params: Record<string, string | number | boolean | undefined>): Promise<string> {
    const session = await getSessionConfig();
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    });
    const res = await fetch(`${session.apiBaseUrl}/api/leads/export?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    if (!res.ok) throw new Error("Failed to export CSV");
    return res.text();
  },

  async updateLead(leadId: string, payload: Partial<Lead>): Promise<{ lead: Lead }> {
    return request(`/api/leads/${leadId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  async bulkUpdateStatus(lead_ids: string[], status: LeadStatus): Promise<{ updated: number }> {
    return request("/api/leads/bulk-status", {
      method: "POST",
      body: JSON.stringify({ lead_ids, status }),
    });
  },

  async auditLead(lead_id: string): Promise<{ lead: Lead }> {
    return request("/api/leads/audit", {
      method: "POST",
      body: JSON.stringify({ lead_id }),
    });
  },

  async listTemplates(): Promise<{ templates: TemplateItem[] }> {
    return request("/api/templates");
  },

  async createTemplate(payload: {
    name: string;
    channel: TemplateChannel;
    subject: string | null;
    body: string;
  }): Promise<{ template: TemplateItem }> {
    return request("/api/templates", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateTemplate(
    id: string,
    payload: { name?: string; channel?: TemplateChannel; subject?: string | null; body?: string }
  ): Promise<{ template: TemplateItem }> {
    return request(`/api/templates/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async deleteTemplate(id: string): Promise<void> {
    await request(`/api/templates/${id}`, { method: "DELETE" });
  },

  async previewOutreach(payload: {
    lead_ids: string[];
    subject?: string;
    body: string;
  }): Promise<{ previews: OutreachPreview[] }> {
    return request("/api/outreach/preview", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async launchOutreach(payload: {
    lead_ids: string[];
    channel: OutreachChannel;
    template_id?: string | null;
    subject?: string | null;
    body: string;
    skip_dnc_and_contacted?: boolean;
  }): Promise<{
    queued_count: number;
    skipped_count: number;
    skipped: { lead_id: string; name: string; reason: string }[];
  }> {
    return request("/api/outreach/launch", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async getQueue(channel?: string): Promise<{
    items: QueueItem[];
    worker: GmailWorkerStatus;
    daily_limit: number;
    sent_last_24h: number;
    counts: Record<string, number>;
  }> {
    const qs = channel ? `?channel=${encodeURIComponent(channel)}` : "";
    return request(`/api/outreach/queue${qs}`);
  },

  async pauseGmail(): Promise<{ worker: GmailWorkerStatus }> {
    return request("/api/outreach/pause", { method: "POST" });
  },

  async resumeGmail(): Promise<{ worker: GmailWorkerStatus }> {
    return request("/api/outreach/resume", { method: "POST" });
  },

  async retryFailed(): Promise<{ retried: number }> {
    return request("/api/outreach/retry-failed", { method: "POST" });
  },

  async patchOutreachStatus(itemId: string, status: QueueStatus): Promise<{ item: QueueItem }> {
    return request(`/api/outreach/${itemId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
  },

  async startGoogleOAuth(): Promise<{ auth_url: string; redirect_uri: string }> {
    return request("/api/auth/google/start");
  },

  async connectSandboxGmail(): Promise<{ email: string; status: string }> {
    return request("/api/auth/google/sandbox", { method: "POST" });
  },

  async listGmailAccounts(): Promise<{ accounts: GmailAccount[] }> {
    return request("/api/auth/google/accounts");
  },

  async disconnectGmailAccount(email: string): Promise<void> {
    await request(`/api/auth/google/accounts/${encodeURIComponent(email)}`, {
      method: "DELETE",
    });
  },

  async getSettings(): Promise<SettingsResponse> {
    return request("/api/settings");
  },

  async updateSettings(payload: Record<string, unknown>): Promise<SettingsResponse> {
    return request("/api/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async getAnalytics(): Promise<AnalyticsResponse> {
    return request("/api/analytics");
  },
};
