import { countV2HotLeads, V2_HOT_LEAD_GOAL } from "@/lib/v2-review";

export function V2HotLeadProgress({
  leads,
  failed,
}: {
  leads: Parameters<typeof countV2HotLeads>[0] | undefined;
  failed: boolean;
}) {
  const counts = leads && !failed ? countV2HotLeads(leads) : null;
  return (
    <section aria-labelledby="v2-hot-goal" className="rounded-2xl border border-border bg-card p-4">
      <h2 id="v2-hot-goal" className="font-display font-semibold">
        V2 prelaunch hot leads
      </h2>
      {counts ? (
        <>
          <p className="mt-2 text-2xl font-bold tabular-nums">
            {counts.total} / {V2_HOT_LEAD_GOAL}
          </p>
          <progress
            aria-label="V2 hot lead goal"
            value={Math.min(counts.total, V2_HOT_LEAD_GOAL)}
            max={V2_HOT_LEAD_GOAL}
            className="mt-1 h-2 w-full accent-emerald"
          />
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <div>
              <dt>Smoke shops</dt>
              <dd className="font-semibold">{counts.smokeShops}</dd>
            </div>
            <div>
              <dt>Dispensaries</dt>
              <dd className="font-semibold">{counts.dispensaries}</dd>
            </div>
            <div>
              <dt>Creators</dt>
              <dd className="font-semibold">{counts.creators}</dd>
            </div>
          </dl>
        </>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground" role="status">
          {failed ? "Lead totals are unavailable." : "Loading lead totals…"}
        </p>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Record a buyer’s or creator’s agreed next step on their lead. Confirmations with the same
        buying organization count once. Demo leads and ordinary replies do not count.
      </p>
    </section>
  );
}
