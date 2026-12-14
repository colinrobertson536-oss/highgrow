import { isCreatorLike, type FitLead } from "./stocking-fit";

export const V2_HOT_LEAD_GOAL = 100;
export type V2Confirmation = {
  person: string;
  buyerGroup: string;
  nextStep: string;
  agreedOn: string;
  evidence: string;
};
export type V2ReviewLead = FitLead & {
  id: string;
  business_name: string;
  city?: string | null;
  state?: string | null;
  is_demo?: boolean | null;
  deleted_at?: string | null;
  notes?: string | null;
  priority?: string | null;
  org_id?: string | null;
  next_follow_up?: string | null;
  custom_fields?: unknown;
};

export const V2_CONFIRMATION_FIELD = "pinch_v2_confirmation";
const closed = new Set(["archived", "closed_lost", "bounced"]);
const optOut = new Set(["do-not-contact", "unsubscribed", "opted-out"]);
const objectRecord = (value: unknown): Record<string, unknown> | null =>
  value != null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
const tagsOf = (lead: FitLead) => (lead.tags ?? []).map((tag) => tag.trim().toLowerCase());
const useful = (value: unknown, limit: number) =>
  typeof value === "string" && value.trim().length <= limit && /[\p{L}\p{N}]/u.test(value);
const groupKey = (name: string) =>
  name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
export const localDate = (date = new Date()) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, i) => String(part).padStart(i === 0 ? 4 : 2, "0"))
    .join("-");

export function readV2Confirmation(value: unknown, today = localDate()): V2Confirmation | null {
  const row = objectRecord(objectRecord(value)?.[V2_CONFIRMATION_FIELD]);
  if (!row) return null;
  const { person, buyerGroup, nextStep, agreedOn, evidence } = row;
  if (
    !useful(person, 120) ||
    !useful(buyerGroup, 150) ||
    !useful(nextStep, 240) ||
    !useful(evidence, 500) ||
    typeof agreedOn !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(agreedOn) ||
    agreedOn > today
  )
    return null;
  const day = new Date(agreedOn + "T00:00:00Z");
  if (!Number.isFinite(+day) || day.toISOString().slice(0, 10) !== agreedOn) return null;
  return { person, buyerGroup, nextStep, agreedOn, evidence } as V2Confirmation;
}

export function v2Audience(lead: FitLead): "smokeShops" | "dispensaries" | "creators" | null {
  if (isCreatorLike({ ...lead, tags: tagsOf(lead) })) return "creators";
  if (lead.business_type === "smoke_shop") return "smokeShops";
  if (lead.business_type === "dispensary") return "dispensaries";
  return null;
}

export function canQualifyV2(lead: V2ReviewLead) {
  return (
    lead.is_demo === false &&
    !lead.deleted_at &&
    !closed.has(lead.status ?? "") &&
    !tagsOf(lead).some((tag) => optOut.has(tag)) &&
    v2Audience(lead) !== null
  );
}

export function countV2HotLeads(leads: readonly V2ReviewLead[], today = localDate()) {
  const counts = { smokeShops: 0, dispensaries: 0, creators: 0, total: 0 };
  const seen = new Set<string>();
  // If an organization has both shop and dispensary records, prefer the smoke-shop bucket.
  const buckets = { smokeShops: 0, dispensaries: 1, creators: 2 };
  const rows = leads
    .flatMap((lead) => {
      const lane = v2Audience(lead);
      const confirmation = readV2Confirmation(lead.custom_fields, today);
      return lane && confirmation && canQualifyV2(lead) ? [{ lead, lane, confirmation }] : [];
    })
    .sort((a, b) => buckets[a.lane] - buckets[b.lane]);
  for (const { lead, lane, confirmation } of rows) {
    const key = JSON.stringify([
      lead.org_id ?? "",
      lane === "creators" ? "creator" : "retail",
      groupKey(confirmation.buyerGroup),
    ]);
    if (seen.has(key)) continue;
    seen.add(key);
    counts[lane]++;
    counts.total++;
  }
  return counts;
}

function sourceUrl(input: string | null | undefined) {
  if (!input) return null;
  try {
    const u = new URL(input);
    return ["http:", "https:"].includes(u.protocol) && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}
export function v2ReviewSource(lead: V2ReviewLead) {
  const tags = tagsOf(lead);
  const url =
    sourceUrl(lead.notes?.match(/\bSource:\s*(https?:\/\/[^\s]+?)(?:\.(?:\s|$)|\s|$)/i)?.[1]) ??
    sourceUrl(lead.website);
  if (tags.includes("license-only") || tags.includes("supplier-listed") || !url) {
    return {
      url,
      label: tags.includes("license-only")
        ? "License record only"
        : tags.includes("supplier-listed")
          ? "Supplier directory only"
          : "No source recorded",
      needsVerification: true,
    };
  }
  return {
    url,
    label: tags.includes("retailer-site") ? "Retailer website" : "Public source on file",
    needsVerification: false,
  };
}

export function v2ResearchNote(lead: V2ReviewLead) {
  const match = lead.notes?.match(
    /^V2 research #\d+[^\n]*?\. (?:Retailer site|Glass supplier locator|State license record only|Creator profile \/ audience evidence):\s*(.*?)(?=\s+(?:Source checked|Source reviewed|License issue date):?\s)/i,
  );
  return match?.[1]?.slice(0, 260) ?? null;
}

export type V2ReviewLane = "shops" | "verify" | "creators";
export function v2ReviewQueue<T extends V2ReviewLead>(
  leads: readonly T[],
  lane: V2ReviewLane,
  now = new Date(),
) {
  const today = localDate(now);
  const rows = leads.filter((lead) => {
    if (!canQualifyV2(lead) || readV2Confirmation(lead.custom_fields, today)) return false;
    if (lead.next_follow_up && localDate(new Date(lead.next_follow_up)) > today) return false;
    const creator = v2Audience(lead) === "creators";
    if (lane === "creators") return creator;
    const verification = v2ReviewSource(lead).needsVerification;
    return !creator && (lane === "verify" ? verification : !verification);
  });
  const score = (lead: T) =>
    (lead.business_type === "smoke_shop" ? 40 : 0) +
    (lead.priority === "high" ? 15 : lead.priority === "medium" ? 5 : 0) +
    (lead.buyer_name ? 6 : 0) +
    (lead.status === "replied" || lead.status === "negotiating" ? 20 : 0);
  const used = new Set<string>();
  const ordered = rows
    .sort(
      (a, b) =>
        score(b) - score(a) ||
        a.business_name.localeCompare(b.business_name) ||
        a.id.localeCompare(b.id),
    )
    .filter((lead) => {
      const key = groupKey(lead.business_name) || lead.id;
      if (used.has(key)) return false;
      used.add(key);
      return true;
    });
  return { total: ordered.length, leads: ordered.slice(0, 5) };
}
