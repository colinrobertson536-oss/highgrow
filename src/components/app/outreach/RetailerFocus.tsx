import { useId, useMemo, useState } from "react";
import { ArrowUpRight, ChevronDown, Target } from "lucide-react";
import { retailerFocus, type FocusLead } from "@/lib/retailer-focus";

export function RetailerFocus<T extends FocusLead>({
  leads,
  orgId,
  contactedIds,
  onOpenLead,
}: {
  leads: T[];
  orgId: string | null | undefined;
  contactedIds: ReadonlySet<string>;
  onOpenLead: (lead: T) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const shortlist = useMemo(
    () => retailerFocus(leads, orgId, Date.now(), contactedIds),
    [leads, orgId, contactedIds],
  );
  if (!shortlist.length) return null;
  const visible = expanded ? shortlist : shortlist.slice(0, 3);
  return (
    <section
      aria-label="Retailer focus"
      className="overflow-hidden rounded-2xl border border-emerald/25 bg-card shadow-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-4 sm:p-5">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 font-display text-base font-semibold">
            <Target aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald" />
            Your next conversations
          </h2>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-muted-foreground">
            Recorded interest and due follow-ups first, then product fit. One lead per inbox. Review
            before contacting.
          </p>
        </div>
        {shortlist.length > 3 && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={listId}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-emerald hover:bg-emerald/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? "Show fewer" : `View all ${shortlist.length}`}
            <ChevronDown
              aria-hidden="true"
              className={"h-4 w-4 transition-transform " + (expanded ? "rotate-180" : "")}
            />
          </button>
        )}
      </div>
      <ol id={listId} className="grid gap-3 p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-3">
        {visible.map(({ lead, fit, due, action }, index) => (
          <li
            key={lead.id}
            className={
              "flex min-w-0 flex-col rounded-xl border bg-background/50 p-4 " +
              (due ? "border-gold/35" : "border-border")
            }
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                #{String(index + 1).padStart(2, "0")}
              </span>
              <span
                className={
                  "rounded-md px-2 py-1 text-[11px] font-medium " +
                  (due ? "bg-gold/10 text-gold" : "bg-muted text-muted-foreground")
                }
              >
                {due
                  ? "Follow-up due"
                  : fit.interest === "confirmed"
                    ? "Buyer evidence on file"
                    : fit.interest === "recorded"
                      ? "Interest recorded"
                      : "Research next"}
              </span>
            </div>
            <h3 className="break-words font-display text-sm font-semibold leading-snug">
              {lead.business_name}
            </h3>
            <p className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Next action
            </p>
            <p className="mt-1 text-sm font-medium leading-snug">{action}</p>
            <dl className="my-4 space-y-3 border-t border-border pt-3 text-xs leading-relaxed">
              <div>
                <dt className="font-medium text-muted-foreground">Interest on file</dt>
                <dd className="mt-0.5 break-words">
                  {fit.interestEvidence ?? "Stocking interest unverified"}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-muted-foreground">Product fit · {fit.score}/100</dt>
                <dd className="mt-0.5">{fit.reasons[0] ?? "No product-fit evidence on file"}</dd>
              </div>
            </dl>
            <button
              type="button"
              aria-label={`Review ${lead.business_name}`}
              onClick={() => onOpenLead(lead)}
              className="mt-auto inline-flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 text-xs font-semibold hover:border-emerald/40 hover:bg-emerald/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Review lead{" "}
              <ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald" />
            </button>
          </li>
        ))}
      </ol>
      <p className="border-t border-border px-4 py-3 text-[11px] leading-relaxed text-muted-foreground">
        Product fit is a heuristic. Buyer interest and stocking intent require separate evidence.
      </p>
    </section>
  );
}
