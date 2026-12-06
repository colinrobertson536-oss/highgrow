import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  send: vi.fn(async () => ({ messageId: "test-message" })),
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const b = {
      middleware: () => b,
      inputValidator: () => b,
      handler: (...args: unknown[]) => args.at(-1),
    };
    return b;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({
  requireSupabaseAuth: {},
}));
vi.mock("@/lib/activity", () => ({ logActivity: vi.fn() }));
vi.mock("@/lib/blocklist", () => ({ isBlockedEmail: () => false }));
vi.mock("@/server/send-guard.server", () => ({ assertCanSend: vi.fn() }));
vi.mock("@/server/transports.server", () => ({
  sendOutreachEmail: mocks.send,
  outreachTransport: async () => "provider",
  providerReadiness: async () => ({
    mailgun: { byo_key: true, gateway: false },
    resend: { byo_key: false, gateway: false },
  }),
}));
vi.mock("@/server/mailgun.server", () => ({
  textWithFooter: (body: string) => body,
  normEmail: (v: string) => v.trim().toLowerCase(),
  makeUnsubToken: () => "test",
  appOrigin: () => "https://example.com",
  isRoleAddress: () => false,
  warmupCap: () => 25,
  pacingGapMs: () => 300000,
  unsubscribeUrl: () => "https://example.com/unsubscribe?token=test",
}));
import { getSendingStatus, sendColdEmail } from "./mailgun.functions";
import { logActivity } from "@/lib/activity";

const ok = (data: unknown) => ({ data, error: null });
const error = { data: null, error: { message: "offline" } };
const identity = {
  id: "sender",
  from_email: "colin@example.com",
  is_active: true,
};
function db(overrides: Record<string, unknown[]> = {}) {
  const results: Record<string, unknown[]> = {
    email_suppressions: [ok(null)],
    email_events: [ok([]), ok([])],
    sending_identities: [ok([identity])],
    ...overrides,
  };
  return {
    from(table: string) {
      const result = results[table]?.shift() ?? ok([]);
      type Query = Record<"select" | "eq" | "gte" | "limit" | "order" | "insert", () => Query> & {
        maybeSingle: () => Promise<unknown>;
        then: Promise<unknown>["then"];
      };
      const promise: Promise<unknown> = Promise.resolve(result);
      const q: Query = {
        select: () => q,
        eq: () => q,
        gte: () => q,
        limit: () => q,
        order: () => q,
        insert: () => q,
        maybeSingle: () => Promise.resolve(result),
        then: promise.then.bind(promise),
      };
      return q;
    },
  };
}
const invoke = (fn: unknown, supabase: unknown, extra = {}) =>
  (fn as (input: unknown) => Promise<unknown>)({
    data: {
      org_id: "org",
      to: "buyer@shop.com",
      subject: "Hello",
      body: "A reviewed draft",
      ...extra,
    },
    context: { supabase, userId: "user" },
  });
beforeEach(() => mocks.send.mockClear());

describe("Mailgun preflight", () => {
  it.each([
    ["suppressions", { email_suppressions: [error] }],
    ["duplicate history", { email_events: [error] }],
    ["sending identity", { sending_identities: [error] }],
    ["sender usage", { email_events: [ok([]), error] }],
  ])("never reaches the transport when %s lookup fails", async (_, overrides) => {
    await expect(invoke(sendColdEmail, db(overrides as Record<string, unknown[]>))).rejects.toThrow(
      "Sending checks unavailable",
    );
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("resending never bypasses suppression verification", async () => {
    await expect(
      invoke(sendColdEmail, db({ email_suppressions: [error] }), {
        force_resend: true,
      }),
    ).rejects.toThrow("Sending checks unavailable");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("still permits a verified send through the mocked transport", async () => {
    await expect(invoke(sendColdEmail, db())).resolves.toMatchObject({
      ok: true,
    });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(logActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        metadata: expect.objectContaining({
          provider: "mailgun",
          provider_message_id: "test-message",
        }),
      }),
    );
  });
  it.each(["sending_identities", "email_events"])(
    "reports unknown health when %s fails",
    async (table) => {
      await expect(invoke(getSendingStatus, db({ [table]: [error] }))).rejects.toThrow(
        "Sending checks unavailable",
      );
    },
  );
});
