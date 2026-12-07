// Shared CRM constants (client-safe — no server imports).

export type BusinessType =
  | "dispensary"
  | "smoke_shop"
  | "cultivator"
  | "processor"
  | "manufacturer"
  | "distributor"
  | "other";

// Full DB enum union (includes legacy values kept for backwards compatibility).
export type LeadStatus =
  | "new_lead"
  | "researching"
  | "ready_to_contact"
  | "contacted"
  | "replied"
  | "meeting_scheduled"
  | "negotiating"
  | "customer"
  | "closed_lost"
  | "bounced"
  | "archived"
  // legacy (migrated away, kept so old rows still type-check)
  | "waiting"
  | "interested"
  | "sample_sent";

export type LeadPriority = "low" | "medium" | "high";

export const BUSINESS_TYPES: { value: BusinessType; label: string }[] = [
  { value: "dispensary", label: "Dispensary" },
  { value: "smoke_shop", label: "Smoke Shop" },
  { value: "cultivator", label: "Cultivator" },
  { value: "processor", label: "Processor" },
  { value: "manufacturer", label: "Manufacturer" },
  { value: "distributor", label: "Distributor" },
  { value: "other", label: "Other" },
];

export const BUSINESS_TYPE_LABEL: Record<BusinessType, string> = Object.fromEntries(
  BUSINESS_TYPES.map((b) => [b.value, b.label]),
) as Record<BusinessType, string>;

// Active pipeline stages shown in the Kanban / selects (order matters).
export const PIPELINE_STAGES: { value: LeadStatus; label: string }[] = [
  { value: "new_lead", label: "New" },
  { value: "researching", label: "Researching" },
  { value: "ready_to_contact", label: "Ready to Contact" },
  { value: "contacted", label: "Contacted" },
  { value: "replied", label: "Replied" },
  { value: "meeting_scheduled", label: "Meeting Scheduled" },
  { value: "negotiating", label: "Negotiating" },
  { value: "customer", label: "Customer" },
  { value: "closed_lost", label: "Lost" },
  { value: "bounced", label: "Bounced" },
];

// Labels for every status value including legacy ones.
export const STATUS_LABEL: Record<string, string> = {
  ...Object.fromEntries(PIPELINE_STAGES.map((s) => [s.value, s.label])),
  waiting: "Contacted",
  interested: "Replied",
  sample_sent: "Negotiating",
};

export const PRIORITIES: { value: LeadPriority; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

// Analytics groupings.
export const WON_STATUS: LeadStatus = "customer";
export const LOST_STATUS: LeadStatus = "closed_lost";
export const ACTIVE_STATUSES: LeadStatus[] = [
  "new_lead",
  "researching",
  "ready_to_contact",
  "contacted",
  "replied",
  "meeting_scheduled",
  "negotiating",
];
export const CONTACTED_STATUSES: LeadStatus[] = [
  "contacted",
  "replied",
  "meeting_scheduled",
  "negotiating",
  "customer",
];

// Common tag suggestions surfaced in the tag picker.
export const TAG_SUGGESTIONS: string[] = [
  "Hot Lead",
  "Warm Lead",
  "Cold Lead",
  "Interested",
  "Follow-up",
  "Wholesale",
  "Distributor",
  "Manufacturer",
  "Glass",
  "Trade Show",
];

/** Creators (social accounts) are kept as leads tagged "creator". */
export function isCreator(l: { tags?: string[] | null; source?: string | null }): boolean {
  return l.source === "social" || (l.tags ?? []).includes("creator");
}

const CREATOR_PLATFORMS: Record<string, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  twitter: "X",
  x: "X",
  facebook: "Facebook",
};

/** "Dispensary", "Smoke Shop"…, or "Creator · TikTok" for creators. */
export function leadTypeLabel(l: {
  business_type: string;
  tags?: string[] | null;
  source?: string | null;
}): string {
  if (isCreator(l)) {
    const platform = (l.tags ?? []).map((t) => CREATOR_PLATFORMS[t]).find(Boolean);
    return platform ? `Creator · ${platform}` : "Creator";
  }
  return BUSINESS_TYPE_LABEL[l.business_type as BusinessType] ?? "Other";
}
