// Cold-outreach send health, split into two independent checks:
//   provider — is a sender ready (Mailgun/Resend, or the user's Gmail)?
//   capacity — do the account-protection caps and pacing allow a send?
// "Healthy" is only reported when BOTH are known-good.

export type ProviderState = "ok" | "unknown" | "not_configured" | "unauthorized" | "rate_limited";
export type CapacityState = "ok" | "pacing" | "blocked" | "unknown";

export type SendHealthInput = {
  now: number;
  statusLoaded: boolean;
  statusError: boolean;
  /** How outreach goes out; undefined while loading. */
  via: "mailgun" | "gmail" | "none" | undefined;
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

function providerLabel(state: ProviderState, via: SendHealthInput["via"]): string {
  const name = via === "gmail" ? "Gmail" : "Mailgun";
  switch (state) {
    case "ok":
      return via === "gmail" ? "Sending through Gmail" : "Mailgun connected";
    case "unknown":
      return "Sending service status unknown";
    case "not_configured":
      return "No way to send yet — connect a Gmail inbox in Settings";
    case "unauthorized":
      return `${name} rejected the credentials`;
    case "rate_limited":
      return `${name} is rate limiting — waiting`;
  }
}

export function computeSendHealth(i: SendHealthInput): SendHealth {
  let provider: ProviderState;
  if (!i.statusLoaded || i.statusError || i.via === undefined) provider = "unknown";
  else if (i.via === "none") provider = "not_configured";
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
    providerLabel: providerLabel(provider, i.via),
  };
}

/** Provider auth failures (bad/revoked key) — stop the batch, don't retry. */
export function isProviderUnauthorized(e: unknown): boolean {
  const m = (e as Error | null)?.message ?? String(e ?? "");
  return /\b(401|403)\b|unauthori[sz]ed|forbidden|invalid api key/i.test(m);
}
