import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { getLeadEvidence } from "@/lib/lead-evidence.functions";
import { leadEvidenceSummary } from "@/lib/lead-evidence";
import type { FitLead } from "@/lib/stocking-fit";

export function LeadEvidence({ lead }: { lead: FitLead & { id: string; org_id: string } }) {
  const { user } = useAuth();
  const fetchEvidence = useServerFn(getLeadEvidence);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["lead-evidence", user?.id, lead.org_id, lead.id, lead.email],
    queryFn: () => fetchEvidence({ data: { org_id: lead.org_id, lead_id: lead.id } }),
    enabled: !!user,
  });
  const summary = leadEvidenceSummary(lead);
  const contactChanged =
    !!data &&
    (data.forEmail ?? "").trim().toLowerCase() !== (lead.email ?? "").trim().toLowerCase();
  return (
    <section aria-label="Lead evidence" className="border-t border-border p-5">
      <h3 className="text-xs font-semibold">Before you reach out</h3>
      <dl className="mt-3 grid gap-3 text-xs leading-relaxed">
        <div>
          <dt className="font-medium text-muted-foreground">Contactability</dt>
          <dd>{summary.contact}</dd>
        </div>
        <div>
          <dt className="font-medium text-muted-foreground">Buying authority</dt>
          <dd className="break-words">{summary.authority}</dd>
        </div>
        <div>
          <dt className="font-medium text-muted-foreground">Interest recorded</dt>
          <dd>{summary.interest}</dd>
        </div>
        <div>
          <dt className="font-medium text-muted-foreground">
            Product fit · {summary.fit.score}/100
          </dt>
          <dd>
            {summary.fit.reasons[0] ?? "No fit evidence on file"}. Fit is a heuristic, not stocking
            intent.
          </dd>
        </div>
      </dl>
      <div className="mt-4 rounded-lg bg-muted/50 p-3 text-xs leading-relaxed">
        <p className="font-medium">Email source</p>
        {isError ? (
          <>
            <p className="mt-1 text-muted-foreground">
              Source history unavailable. Verification is unknown.
            </p>
            <button
              type="button"
              className="mt-1 min-h-11 rounded-md px-2 font-medium text-emerald focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => void refetch()}
            >
              Retry source history
            </button>
          </>
        ) : isPending ? (
          <p className="mt-1 text-muted-foreground">Loading source history…</p>
        ) : contactChanged ? (
          <p className="mt-1 text-muted-foreground">
            The saved email changed. Reopen this lead to review its current contact and source.
          </p>
        ) : data?.email ? (
          <>
            <a
              href={data.email.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex min-h-11 items-center gap-1.5 break-all rounded-md font-medium text-emerald focus-visible:ring-2 focus-visible:ring-ring"
            >
              View observed source{" "}
              <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            </a>
            <p className="text-muted-foreground">
              Observed {data.email.observedAt.slice(0, 10)} ·{" "}
              {data.email.method === "mailto" ? "Email link" : "Page text"}. This does not verify
              delivery or buying authority.
            </p>
          </>
        ) : (
          <p className="mt-1 text-muted-foreground">
            No source observation on file for this email. A scan date alone is not verification.
          </p>
        )}
      </div>
    </section>
  );
}
