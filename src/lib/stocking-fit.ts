// Explainable "stocking fit" for retailer outreach ordering. It ranks how
// worthwhile a store is to pitch using evidence already on the lead. It does
// NOT claim the store wants the product: ratings, proximity and contactability
// say nothing about willingness to stock. Workflow stages/tags are "interest recorded";
// only explicit buyer evidence (customer, or a confirmation tag) is "confirmed".

export type Audience = "retailers" | "creators" | "all";

export type FitLead = {
  business_type?: string | null;
  status?: string | null;
  tags?: string[] | null;
  source?: string | null;
  website?: string | null;
  phone?: string | null;
  email?: string | null;
  rating?: number | null;
  review_count?: number | null;
  buyer_name?: string | null;
  owner_name?: string | null;
  manager_name?: string | null;
  products_sold?: string | null;
};

export type Fit = {
  score: number;
  reasons: string[];
  /** confirmed = explicit buyer evidence; recorded = workflow stage/tag only. */
  interest: "confirmed" | "recorded" | "unverified";
  interestEvidence: string | null;
};

export const isCreatorLike = (l: FitLead) =>
  l.source === "social" || (l.tags ?? []).includes("creator");

export function filterByAudience<T extends FitLead>(list: T[], audience: Audience): T[] {
  if (audience === "all") return list;
  return list.filter((l) => (audience === "creators" ? isCreatorLike(l) : !isCreatorLike(l)));
}

// Workflow evidence: a stage or tag someone recorded. It shows the
// conversation progressed, not that the buyer agreed to stock.
const RECORDED_STAGES: Record<string, string> = {
  interested: "Marked interested",
  meeting_scheduled: "Meeting scheduled",
  sample_sent: "Sample sent",
  negotiating: "Negotiating",
};
const RECORDED_TAGS = ["interested", "wants-samples", "sample-requested", "buyer-interest"];
// Explicit buyer evidence only: they bought, or a tag recording that the buyer
// said they will stock it.
const CONFIRMED_TAGS = ["buyer-confirmed", "will-stock", "ordered"];

const TYPE_POINTS: Record<string, [number, string]> = {
  smoke_shop: [35, "Smoke shop category"],
  dispensary: [25, "Dispensary — may carry accessories"],
  distributor: [20, "Distributor — can place with many shops"],
};

const ACCESSORY_RE =
  /\b(glass|pipes?|bongs?|accessor(y|ies)|papers|grinders?|head ?shop|vape|smoke)\b/i;

export function stockingFit(l: FitLead, distanceM?: number | null): Fit {
  const reasons: string[] = [];
  let score = 0;

  const t = l.business_type ? TYPE_POINTS[l.business_type] : undefined;
  if (t) {
    score += t[0];
    reasons.push(t[1]);
  }
  if (l.products_sold && ACCESSORY_RE.test(l.products_sold)) {
    score += 15;
    reasons.push("Lists accessory products");
  }
  if (l.buyer_name || l.manager_name || l.owner_name) {
    score += 10;
    reasons.push("Named contact on file — buying authority unverified");
  }
  if (l.email) {
    score += 10;
    reasons.push("Email on file");
  }
  if (l.phone) {
    score += 5;
    reasons.push("Phone on file");
  }
  if (l.website) {
    score += 5;
    reasons.push("Has a website");
  }
  if ((l.review_count ?? 0) >= 50 && (l.rating ?? 0) >= 4) {
    score += 10;
    reasons.push(`Established (${l.rating}★, ${l.review_count} reviews)`);
  }
  if (distanceM != null && Number.isFinite(distanceM) && distanceM <= 40_000) {
    score += 10;
    reasons.push("Within ~25 mi — visitable");
  }

  const tags = (l.tags ?? []).map((x) => x.toLowerCase());
  const confirmedTag = tags.find((x) => CONFIRMED_TAGS.includes(x));
  const recordedTag = tags.find((x) => RECORDED_TAGS.includes(x));
  let interest: Fit["interest"] = "unverified";
  let interestEvidence: string | null = null;
  if (l.status === "customer") {
    interest = "confirmed";
    interestEvidence = "Existing customer";
  } else if (confirmedTag) {
    interest = "confirmed";
    interestEvidence = `Tagged “${confirmedTag}”`;
  } else if (l.status && RECORDED_STAGES[l.status]) {
    interest = "recorded";
    interestEvidence = RECORDED_STAGES[l.status];
  } else if (recordedTag) {
    interest = "recorded";
    interestEvidence = `Tagged “${recordedTag}”`;
  }

  return {
    score: Math.min(100, score),
    reasons,
    interest,
    interestEvidence,
  };
}
