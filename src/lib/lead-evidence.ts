import { isCleanEmail } from "@/lib/email-sanitize";
import { stockingFit, type FitLead } from "@/lib/stocking-fit";

export type EmailObservation = {
  sourceUrl: string;
  observedAt: string;
  method: "mailto" | "page_text";
};
export function safeSourceUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}
export function emailObservation(
  metadata: unknown,
  currentEmail: string | null,
  now = Date.now(),
): EmailObservation | null {
  if (!metadata || typeof metadata !== "object" || !isCleanEmail(currentEmail?.trim())) return null;
  const m = metadata as Record<string, unknown>;
  if (
    typeof m.email !== "string" ||
    m.email.trim().toLowerCase() !== currentEmail!.trim().toLowerCase()
  )
    return null;
  const sourceUrl = safeSourceUrl(m.source_url);
  const timestamp = typeof m.observed_at === "string" ? Date.parse(m.observed_at) : NaN;
  if (
    !sourceUrl ||
    !Number.isFinite(timestamp) ||
    timestamp > now ||
    !["mailto", "page_text"].includes(String(m.method))
  )
    return null;
  return {
    sourceUrl,
    observedAt: new Date(timestamp).toISOString(),
    method: m.method as EmailObservation["method"],
  };
}
export function leadEvidenceSummary(lead: FitLead) {
  const fit = stockingFit(lead);
  return {
    fit,
    contact: isCleanEmail(lead.email?.trim())
      ? "Email on file · delivery unverified"
      : "No usable email on file",
    authority: lead.buyer_name
      ? `Buyer named: ${lead.buyer_name}. Purchasing authority unverified.`
      : lead.owner_name || lead.manager_name
        ? "Named contact on file · purchasing authority unverified"
        : "Purchasing contact unknown",
    interest: fit.interestEvidence ?? "No stocking-interest evidence on file",
  };
}
