import { afterEach, describe, expect, it, vi } from "vitest";
import { assertCanSend, evaluateSendGuard, MIN_SEND_GAP_MS } from "./send-guard.server";
import { isHardStop, pacingWaitSec } from "../lib/send-pacing";

function db(fail?: string, recent = false, events?: unknown[], activities?: unknown[]) {
  return {
    from(table: string) {
      const data =
        table === "send_guard"
          ? null
          : table === "email_events"
            ? (events ?? (recent ? [{ occurred_at: new Date().toISOString() }] : []))
            : (activities ?? []);
      const result = {
        data,
        error: fail === table ? { message: "database unavailable" } : null,
      };
      type Query = Record<"select" | "eq" | "gte" | "limit", () => Query> & {
        maybeSingle: () => Promise<unknown>;
        then: Promise<unknown>["then"];
      };
      const promise: Promise<unknown> = Promise.resolve(result);
      const q: Query = {
        select: () => q,
        eq: () => q,
        gte: () => q,
        limit: () => q,
        maybeSingle: () => Promise.resolve(result),
        then: promise.then.bind(promise),
      };
      return q;
    },
  };
}
afterEach(() => vi.useRealTimers());

describe("sending checks fail closed", () => {
  it("counts a proven Mailgun event/activity pair once while keeping the pacing gap", async () => {
    const occurred_at = new Date().toISOString();
    const guard = await evaluateSendGuard(
      db(
        undefined,
        false,
        [{ occurred_at, provider_message_id: "m1" }],
        [{ created_at: occurred_at, metadata: { provider: "mailgun", provider_message_id: "m1" } }],
      ),
      "org",
    );
    expect(guard.sent_24h).toBe(1);
    expect(guard.sent_7d).toBe(1);
    expect(guard.remaining_today).toBe(24);
    expect(guard.next_send_in_ms).toBeGreaterThan(0);
    expect(guard.min_gap_ms).toBe(MIN_SEND_GAP_MS);
  });
  it.each(["send_guard", "email_events", "activity_logs"])(
    "blocks when %s cannot be read",
    async (table) => {
      await expect(assertCanSend(db(table), "org")).rejects.toThrow("Sending checks unavailable");
    },
  );
  it("uses default caps only when settings are genuinely absent", async () => {
    expect(await evaluateSendGuard(db(), "org")).toMatchObject({
      blocked: false,
      daily_cap: 25,
      weekly_cap: 100,
      sent_24h: 0,
    });
  });
  it("exposes an actionable pacing wait rather than skipping subsequent recipients", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-08T12:00:00Z"));
    try {
      await assertCanSend(db(undefined, true), "org");
      throw new Error("expected pacing");
    } catch (error) {
      expect(pacingWaitSec(error)).toBe(MIN_SEND_GAP_MS / 1000);
      expect(isHardStop(error)).toBe(false);
    }
  });
  it.each([
    "401 Unauthorized",
    "403 Forbidden",
    "429 rate limit",
    "Sending checks unavailable",
    "Weekly send cap reached",
  ])("stops a batch on %s", (message) => {
    expect(isHardStop(new Error(message))).toBe(true);
  });
});
