import { useMemo } from "react";
import { ShieldAlert, ShieldCheck, Clock } from "lucide-react";
import { Countdown } from "@/components/app/Countdown";
import type { SendHealth } from "@/lib/send-health";

type Guard = {
  blocked: boolean;
  reason: string | null;
  resume_at: string | null;
  resume_in_ms: number;
  sent_24h: number;
  sent_7d: number;
  daily_cap: number;
  weekly_cap: number;
  remaining_today: number;
  remaining_week: number;
  allowance: number;
  next_send_in_ms: number;
  min_gap_ms: number;
};

/** Provider access and account capacity are separate, independently readable states. */
export function SendGuardBanner({ guard, health }: { guard: Guard; health?: SendHealth }) {
  const resumeAtTs = useMemo(() => Date.now() + guard.resume_in_ms, [guard.resume_in_ms]);
  const nextSendTs = useMemo(() => Date.now() + guard.next_send_in_ms, [guard.next_send_in_ms]);
  const healthy = !guard.blocked && health?.healthy === true;
  const providerUnavailable = !health || health.provider !== "ok";
  const status = guard.blocked
    ? "Sending paused"
    : healthy
      ? "Ready for paced outreach"
      : providerUnavailable
        ? "Sending unavailable"
        : health.capacity === "pacing"
          ? "Waiting between sends"
          : "Sending checks incomplete";
  const tone =
    guard.blocked || health?.provider === "unauthorized" || health?.provider === "not_configured"
      ? "text-destructive"
      : healthy
        ? "text-emerald"
        : "text-gold";
  const Icon = healthy ? ShieldCheck : ShieldAlert;
  return (
    <section
      aria-label="Sending status"
      className="overflow-hidden rounded-2xl border border-border bg-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span
            className={
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted " + tone
            }
          >
            <Icon aria-hidden="true" className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className={"text-sm font-semibold " + tone}>{status}</h2>
            <p className="mt-1 break-words text-xs leading-relaxed text-muted-foreground">
              {health?.providerLabel ?? "Provider status unverified"}
              {guard.blocked && guard.reason ? ` · ${guard.reason}` : ""}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-muted px-2.5 py-2 text-[11px] font-medium text-muted-foreground">
          <Clock aria-hidden="true" className="h-3.5 w-3.5" /> 5 min between sends
        </span>
      </div>
      <div className="grid grid-cols-1 divide-y divide-border border-t border-border sm:grid-cols-2 sm:divide-x sm:divide-y-0">
        {[
          {
            label: "24-hour capacity",
            remaining: guard.remaining_today,
            sent: guard.sent_24h,
            cap: guard.daily_cap,
          },
          {
            label: "7-day capacity",
            remaining: guard.remaining_week,
            sent: guard.sent_7d,
            cap: guard.weekly_cap,
          },
        ].map((item) => (
          <div key={item.label} className="flex items-center justify-between gap-3 px-4 py-3">
            <div>
              <p className="text-[11px] font-medium text-muted-foreground">{item.label}</p>
              <p className="mt-0.5 text-xs tabular-nums">
                {item.sent} / {item.cap} sent
              </p>
            </div>
            <p className="shrink-0 text-right text-xs text-muted-foreground">
              <span className="font-display text-xl font-semibold tabular-nums text-foreground">
                {item.remaining}
              </span>{" "}
              left
            </p>
          </div>
        ))}
      </div>
      {(guard.blocked || guard.next_send_in_ms > 0) && (
        <div className="border-t border-border bg-muted/30 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
          {guard.blocked ? (
            guard.resume_in_ms > 0 ? (
              <>
                Limit reset in{" "}
                <span className="font-mono font-medium text-foreground">
                  <Countdown until={resumeAtTs} />
                </span>
                . Provider checks must also pass.
              </>
            ) : (
              <>Review the sending restriction before restarting. A reset time is not available.</>
            )
          ) : (
            <>
              Next send in{" "}
              <span className="font-mono font-medium text-foreground">
                <Countdown until={nextSendTs} />
              </span>
              . Remaining emails stay selected while the batch waits.
            </>
          )}
        </div>
      )}
    </section>
  );
}
