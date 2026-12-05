// Cold-outreach send health, split into two independent checks:
//   provider — can the sending service (Mailgun, per project rule) accept mail?
//   capacity — do the account-protection caps and pacing allow a send?
// "Healthy" is only reported when BOTH are known-good.

export type ProviderState = "ok" | "unknown" | "not_configured" | "unauthorized" | "rate_limited";
export type CapacityState = "ok" | "pacing" | "blocked" | "unknown";

export type SendHealthInput = {
  now: number;
  statusLoaded: boolean;
  statusError: boolean;
  mailgunConnected: boolean | undefined;
  activeIdentities: number;
  /** Set after a provider 401/403 during this session. */
  unauthorized: boolean;
  /** Epoch ms until which the provider told us to back off (429). */
  rateLimitedUntil: number;
  guardError: boolean;
  guard: { blocked: boolean; remaining_today: number; next_send_in_ms: number } | undefined;
};

export type SendHealth = {
  provider: ProviderState;
  capacity: CapacityState;
  healthy: boolean;
  canSend: boolean;
  providerLabel: string;
};

const PROVIDER_LABEL: Record<ProviderState, string> = {
  ok: "Mailgun connected",
  unknown: "Sending service status unknown",
  not_configured: "No active Mailgun sending identity",
  unauthorized: "Mailgun rejected the credentials",
  rate_limited: "Mailgun is rate limiting — waiting",
};

export function computeSendHealth(i: SendHealthInput): SendHealth {
  let provider: ProviderState;
  if (!i.statusLoaded || i.statusError || i.mailgunConnected === undefined) provider = "unknown";
  else if (!i.mailgunConnected || i.activeIdentities === 0) provider = "not_configured";
  else if (i.unauthorized) provider = "unauthorized";
  else if (i.rateLimitedUntil > i.now) provider = "rate_limited";
  else provider = "ok";

  let capacity: CapacityState;
  if (i.guardError || !i.guard) capacity = "unknown";
  else if (i.guard.blocked || i.guard.remaining_today <= 0) capacity = "blocked";
  else if (i.guard.next_send_in_ms > 0) capacity = "pacing";
  else capacity = "ok";

  return {
    provider,
    capacity,
    healthy: provider === "ok" && capacity === "ok",
    // Pacing is fine: the batch loop waits out the gap itself.
    canSend: provider === "ok" && (capacity === "ok" || capacity === "pacing"),
    providerLabel: PROVIDER_LABEL[provider],
  };
}

/** Provider auth failures (bad/revoked key) — stop the batch, don't retry. */
export function isProviderUnauthorized(e: unknown): boolean {
  const m = (e as Error | null)?.message ?? String(e ?? "");
  return /\b(401|403)\b|unauthori[sz]ed|forbidden|invalid api key/i.test(m);
}
