import { isCleanEmail } from "./email-sanitize";
import { inboxKey } from "./shared-inbox";
import { isCreatorLike, stockingFit, type FitLead } from "./stocking-fit";

export type FocusLead = FitLead & {
  id: string;
  org_id?: string | null;
  business_name: string;
  last_contact_at?: string | null;
  next_follow_up?: string | null;
};

const CLOSED = new Set(["customer", "closed_lost", "archived", "bounced"]);
const NO_CONTACT = new Set(["do-not-contact", "unsubscribed", "opted-out"]);

/** A bounded review list, never a send queue or a prediction of buyer willingness. */
export function retailerFocus<T extends FocusLead>(
  leads: readonly T[],
  orgId: string | null | undefined,
  now: number,
  contactedIds: ReadonlySet<string> = new Set(),
) {
  if (!orgId) return [];
  const candidates = leads.flatMap((lead) => {
    if (
      lead.org_id !== orgId ||
      isCreatorLike(lead) ||
      CLOSED.has(lead.status ?? "") ||
      !isCleanEmail(lead.email) ||
      (lead.tags ?? []).some((tag) => NO_CONTACT.has(tag.trim().toLowerCase()))
    )
      return [];
    const followUp = lead.next_follow_up
      ? Date.parse(lead.next_follow_up)
      : NaN;
    // Respect a saved future follow-up; don't suggest contacting early.
    if (Number.isFinite(followUp) && followUp > now) return [];
    const due = Number.isFinite(followUp) && followUp <= now;
    const fit = stockingFit(lead);
    const interest = fit.interest !== "unverified";
    const replied = lead.status === "replied";
    const fresh =
      !lead.last_contact_at &&
      !contactedIds.has(lead.id) &&
      ["new_lead", "researching", "ready_to_contact"].includes(
        lead.status ?? "",
      );
    if (!due && !interest && !replied && !fresh) return [];
    const priority =
      due && interest ? 0 : interest ? 1 : due ? 2 : replied ? 3 : 4;
    const action =
      lead.status === "sample_sent"
        ? "Review the sample decision"
        : lead.status === "meeting_scheduled"
          ? "Review meeting details"
          : lead.status === "negotiating"
            ? "Review the buyer's next decision"
            : due
              ? "Review the follow-up due"
              : replied
                ? "Review the reply"
                : interest
                  ? "Review recorded buyer interest"
                  : "Check the buyer and product fit";
    return [{ lead, fit, due, followUp, priority, action }];
  });
  candidates.sort(
    (a, b) =>
      a.priority - b.priority ||
      (a.due && b.due ? a.followUp - b.followUp : 0) ||
      b.fit.score - a.fit.score ||
      a.lead.id.localeCompare(b.lead.id),
  );
  const seen = new Set<string>();
  return candidates
    .filter(({ lead }) => {
      const key = inboxKey(lead.email, lead.org_id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 10);
}
