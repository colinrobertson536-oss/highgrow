import { isProviderUnauthorized } from "./send-health";

// Shared rules for every bulk-send loop so they all behave the same.
// A 429 / rate-limit means the inbox is throttled — the whole batch must stop.
export const isRateLimited = (e: unknown) => /429|rate.?limit/i.test((e as Error)?.message ?? "");
// Send guard pacing gap: returns seconds to wait, or null if it's another error.
export function pacingWaitSec(e: unknown): number | null {
  const m = ((e as Error)?.message ?? "").match(/next send available in (\d+)s/);
  return m ? +m[1] : null;
}
// Caps / blocks / limits: stop the batch rather than retry.
export const isHardStop = (e: unknown) =>
  isRateLimited(e) ||
  isProviderUnauthorized(e) ||
  /cap|limit|block|sending checks unavailable/i.test((e as Error)?.message ?? "");
