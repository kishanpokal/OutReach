from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field

ServiceType = Literal["VIDEO_EDITING", "WEB_EDITING"]
PlatformType = Literal["YOUTUBE", "INSTAGRAM", "FACEBOOK", "WEBSITE"]
LeadStatus = Literal["NEW", "QUEUED", "CONTACTED", "REPLIED", "DNC"]
TemplateChannel = Literal["EMAIL", "SOCIAL_DM"]
OutreachChannel = Literal["GMAIL", "INSTAGRAM_DM", "FACEBOOK_DM"]
QueueStatus = Literal["PENDING", "SENDING", "SENT", "FAILED", "SKIPPED"]


class ScrapeJobCreate(BaseModel):
    service_type: ServiceType = "VIDEO_EDITING"
    niche: str = Field(..., min_length=1, max_length=120)
    location: str = Field(default="", max_length=120)
    platforms: List[PlatformType] = Field(..., min_length=1)
    max_leads: int = Field(default=25, ge=1, le=250)
    use_demo_fallback: bool = True


class LeadUpdate(BaseModel):
    status: Optional[LeadStatus] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    website_url: Optional[str] = None
    name: Optional[str] = None


class BulkLeadStatusRequest(BaseModel):
    lead_ids: List[str] = Field(..., min_length=1)
    status: LeadStatus


class LeadAuditRequest(BaseModel):
    lead_id: Optional[str] = None
    url: Optional[str] = None


class TemplateCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    channel: TemplateChannel
    subject: Optional[str] = None
    body: str = Field(..., min_length=1)


class TemplateUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    channel: Optional[TemplateChannel] = None
    subject: Optional[str] = None
    body: Optional[str] = None


class OutreachLaunchRequest(BaseModel):
    lead_ids: List[str] = Field(..., min_length=1)
    channel: OutreachChannel
    template_id: Optional[str] = None
    subject: Optional[str] = None
    body: str = Field(..., min_length=1)
    sender_email: Optional[str] = None
    skip_dnc_and_contacted: bool = True


class OutreachStatusPatch(BaseModel):
    status: QueueStatus
    error_message: Optional[str] = None


class OutreachPreviewRequest(BaseModel):
    lead_ids: List[str] = Field(..., min_length=1)
    subject: Optional[str] = None
    body: str = ""


class SettingsUpdate(BaseModel):
    daily_send_limit: Optional[int] = Field(default=None, ge=1, le=500)
    min_delay_seconds: Optional[int] = Field(default=None, ge=5, le=600)
    max_delay_seconds: Optional[int] = Field(default=None, ge=5, le=900)
    proxy_url: Optional[str] = None
    demo_mode_fallback: Optional[bool] = None
    default_service_type: Optional[ServiceType] = None
    youtube_api_key: Optional[str] = None
    apify_api_token: Optional[str] = None
    google_places_api_key: Optional[str] = None
    google_oauth_client_id: Optional[str] = None
    google_oauth_client_secret: Optional[str] = None


class SecretSyncRequest(BaseModel):
    secrets: Dict[str, Optional[str]]
