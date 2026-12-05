import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Mail, ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { getSentEmails } from "@/lib/crm.functions";
import { relativeDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { Database } from "@/integrations/supabase/types";

type Lead = Database["public"]["Tables"]["leads"]["Row"];

const PAGE_SIZE = 25;

type TierMeta = { label: string; className: string } | null;
function tierBadge(status: string | undefined | null): TierMeta {
  switch (status) {
    case "meeting_scheduled":
      return { label: "Meeting", className: "bg-violet-500/15 text-violet-500" };
    case "negotiating":
      return { label: "Negotiating", className: "bg-amber-500/15 text-amber-600" };
    case "interested":
      return { label: "Interested", className: "bg-emerald/20 text-emerald" };
    case "replied":
      return { label: "Replied", className: "bg-emerald/15 text-emerald" };
    case "customer":
      return { label: "Customer", className: "bg-sky-500/15 text-sky-500" };
    case "bounced":
      return { label: "Bounced", className: "bg-muted text-muted-foreground" };
    case "closed_lost":
    case "lost":
      return { label: "Lost", className: "bg-muted text-muted-foreground" };
    default:
      return null;
  }
}

export function SentEmailsPanel({ onOpenLead }: { onOpenLead: (leadId: string) => void }) {
  const [page, setPage] = useState(0);
  const fetchSent = useServerFn(getSentEmails);
  const { data, isLoading } = useQuery({
    queryKey: ["sent-emails", page],
    queryFn: () => fetchSent({ data: { page, pageSize: PAGE_SIZE } }),
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const from = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const to = Math.min((page + 1) * PAGE_SIZE, total);

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-card">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
            <Mail className="h-4 w-4" />
          </span>
          <h2 className="font-display text-base font-semibold">Sent emails</h2>
        </div>
        <span className="text-xs text-muted-foreground">
          {total > 0 ? `${from}–${to} of ${total}` : "0"}
        </span>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-12 rounded-xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          No sent emails yet. When you send from Outreach they'll show up here.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((it) => {
            const lead = it.lead as Pick<Lead, "id" | "business_name" | "email" | "status"> | null;
            const [subject, target] = (it.detail ?? "").split(" → ");
            const recipient = target ?? lead?.email ?? "";
            const gmailUrl = recipient
              ? `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(
                  `to:${recipient}${subject ? ` subject:"${subject}"` : ""}`,
                )}`
              : null;
            return (
              <li key={it.id} className="py-2.5">
                <div className="flex items-start gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent">
                  <button
                    type="button"
                    onClick={() => lead && onOpenLead(lead.id)}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left"
                  >
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
                      <Mail className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate font-medium">
                          {lead?.business_name ?? target ?? "Unknown recipient"}
                        </span>
                        {(() => {
                          const b = tierBadge(lead?.status);
                          return b ? (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${b.className}`}
                            >
                              {b.label}
                            </span>
                          ) : null;
                        })()}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {subject ?? it.detail}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-muted-foreground/80">
                        {recipient} · sent {relativeDate(it.created_at)}
                      </span>
                    </span>
                  </button>
                  {gmailUrl && (
                    <a
                      href={gmailUrl}
                      target="_blank"
                      rel="noreferrer"
                      title="Open in Gmail"
                      className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-emerald/40 hover:text-emerald"
                    >
                      <ExternalLink className="h-3 w-3" /> Gmail
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {totalPages > 1 && (
        <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
          <Button
            variant="ghost"
            size="sm"
            disabled={page === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            <ChevronLeft className="h-4 w-4" /> Prev
          </Button>
          <span className="text-xs text-muted-foreground">
            Page {page + 1} of {totalPages}
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={page + 1 >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
