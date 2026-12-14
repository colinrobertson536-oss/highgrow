import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  v2ResearchNote,
  v2ReviewQueue,
  v2ReviewSource,
  type V2ReviewLane,
  type V2ReviewLead,
} from "@/lib/v2-review";

export function V2ReviewQueue({ leads }: { leads: readonly V2ReviewLead[] | undefined }) {
  const [lane, setLane] = useState<V2ReviewLane>("shops");
  const queue = leads && v2ReviewQueue(leads, lane);
  return (
    <section
      aria-labelledby="v2-review-heading"
      className="rounded-2xl border border-border bg-card p-4"
    >
      <h2 id="v2-review-heading" className="font-display font-semibold">
        Your next five
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        V2 is in development. Ask about a preview or feedback, not an order.
      </p>
      <Tabs value={lane} onValueChange={(value) => setLane(value as V2ReviewLane)} className="mt-3">
        <TabsList className="flex h-auto flex-wrap justify-start" aria-label="V2 review lanes">
          <TabsTrigger value="shops" className="min-h-11">
            Retailers
          </TabsTrigger>
          <TabsTrigger value="verify" className="min-h-11">
            Needs verification
          </TabsTrigger>
          <TabsTrigger value="creators" className="min-h-11">
            Creators
          </TabsTrigger>
        </TabsList>
        <TabsContent value={lane}>
          {!queue ? (
            <p role="status" className="text-sm text-muted-foreground">
              Lead list unavailable or loading.
            </p>
          ) : !queue.total ? (
            <p className="text-sm text-muted-foreground">
              No prospects ready for review in this lane.
            </p>
          ) : (
            <>
              <p className="mb-2 text-xs text-muted-foreground">
                Showing {queue.leads.length} of {queue.total} prospects. None are contacted from
                here.
              </p>
              <ul className="divide-y divide-border">
                {queue.leads.map((lead) => {
                  const source = v2ReviewSource(lead);
                  const evidence = v2ResearchNote(lead);
                  const action =
                    lane === "verify" || source.needsVerification
                      ? "Verify the shop or profile and relevant accessories first."
                      : lane === "creators"
                        ? "Check recent reviews and ask whether they want to give feedback."
                        : lead.buyer_name
                          ? "Confirm their buying role and whether they want a preview."
                          : "Find the accessories buyer and ask whether they want a preview.";
                  return (
                    <li key={lead.id} className="py-2">
                      <Link
                        to="/leads/$leadId"
                        params={{ leadId: lead.id }}
                        className="inline-flex min-h-11 items-center rounded font-medium text-emerald focus-visible:outline-2 focus-visible:outline-offset-4"
                      >
                        {lead.business_name}
                      </Link>
                      <p className="text-sm text-muted-foreground">
                        {lane === "creators"
                          ? "Creator"
                          : lead.business_type === "smoke_shop"
                            ? "Smoke shop"
                            : "Dispensary"}
                        {lead.city ? " · " + lead.city : ""} ·{" "}
                        {source.url ? (
                          <a
                            className="underline"
                            href={source.url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {source.label}
                          </a>
                        ) : (
                          source.label
                        )}
                      </p>
                      {evidence && <p className="mt-1 text-sm text-muted-foreground">{evidence}</p>}
                      <p className="mt-1 text-sm">
                        {lane === "creators"
                          ? "Collaboration contact unverified"
                          : lead.buyer_name
                            ? "Buyer on file: " + lead.buyer_name + " (role unverified)"
                            : "Buyer unknown"}
                        . {action}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </TabsContent>
      </Tabs>
    </section>
  );
}
