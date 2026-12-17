export type ServiceType = "VIDEO_EDITING" | "WEB_EDITING";
export type PlatformType = "YOUTUBE" | "INSTAGRAM" | "FACEBOOK" | "WEBSITE";
export type LeadStatus = "NEW" | "QUEUED" | "CONTACTED" | "REPLIED" | "DNC";
export type TemplateChannel = "EMAIL" | "SOCIAL_DM";
export type OutreachChannel = "GMAIL" | "INSTAGRAM_DM" | "FACEBOOK_DM";
export type QueueStatus = "PENDING" | "SENDING" | "SENT" | "FAILED" | "SKIPPED";
export type NavView = "discover" | "leads" | "campaigns" | "analytics" | "settings";

export interface AuditChecks {
  ssl?: boolean;
  ttfb_ms?: number | null;
  mobile_friendly?: boolean | null;
  copyright_year?: number | null;
  cms?: string;
  reachable?: boolean;
}

export interface AuditSummary {
  score: number;
  issues: string[];
  primary_issue: string;
  checks: AuditChecks;
}

export interface Lead {
  id: string;
  service_type: ServiceType;
  niche: string;
  platform: PlatformType;
  name: string;
  handle_or_url: string;
  email: string | null;
  phone: string | null;
  website_url: string | null;
  audience_count: number;
  website_score: number | null;
  audit_summary: string | null;
  status: LeadStatus;
  last_contacted_at: string | null;
  created_at: string;
  location: string;
  extra_json: string;
}

export interface TemplateItem {
  id: string;
  name: string;
  channel: TemplateChannel;
  subject: string | null;
  body: string;
  created_at: string;
}

export interface OutreachPreview {
  lead_id: string;
  lead_name: string;
  platform: PlatformType;
  email: string | null;
  handle_or_url: string;
  rendered_subject: string;
  rendered_body: string;
  missing_variables: string[];
}

export interface QueueItem {
  id: string;
  lead_id: string;
  channel: OutreachChannel;
  rendered_subject: string | null;
  rendered_body: string;
  status: QueueStatus;
  error_message: string | null;
  scheduled_for: string | null;
  sent_at: string | null;
  created_at: string;
  lead_name: string;
  lead_handle_or_url: string;
  lead_email: string | null;
  lead_platform: PlatformType;
  lead_audience_count: number;
  lead_niche: string;
  lead_website_url: string | null;
  lead_website_score: number | null;
}

export interface GmailWorkerStatus {
  running: boolean;
  paused: boolean;
  limit_reached: boolean;
  next_send_eta_seconds: number | null;
  current_item_id: string | null;
}

export interface GmailAccount {
  email: string;
  display_name: string | null;
  status: string;
  created_at: string;
}

export interface AppSettings {
  daily_send_limit: number;
  min_delay_seconds: number;
  max_delay_seconds: number;
  proxy_url: string;
  demo_mode_fallback: boolean;
  default_service_type: ServiceType;
  google_oauth_redirect_uri: string;
}

export interface SecretStatus {
  configured: boolean;
  masked: string;
}

export interface SettingsResponse {
  settings: AppSettings;
  secrets: Record<string, SecretStatus>;
  gmail_accounts: GmailAccount[];
}

export interface AnalyticsResponse {
  kpis: {
    total_leads: number;
    leads_with_email: number;
    contacted_leads: number;
    replied_leads: number;
    reply_rate: number;
    sent_today: number;
    daily_limit: number;
    total_sent: number;
    total_failed: number;
    total_pending: number;
  };
  platforms: { platform: PlatformType; count: number }[];
  channels: { channel: OutreachChannel; status: QueueStatus; count: number }[];
  daily_series: { day: string; gmail_sent: number; dm_sent: number }[];
  logs: {
    id: string;
    level: string;
    category: string;
    message: string;
    meta_json: string;
    created_at: string;
  }[];
}

export interface ScrapeEvent {
  type: "progress" | "lead" | "completed" | "cancelled" | "error";
  job_id: string;
  stage?: string;
  progress?: number;
  leads_found?: number;
  deduplicated_count?: number;
  deduplicated?: boolean;
  mode?: string;
  lead?: Lead;
  error?: string;
  status?: string;
}
