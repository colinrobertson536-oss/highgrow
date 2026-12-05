import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      inputValidator: () => builder,
      handler: (fn: unknown) => fn,
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/server/ai-call.server", () => ({ callAi: mocks.call }));
import { draftReplyAnswer, draftReferralAsk, visitBrief } from "./field-ai.functions";
import { referralPrompt, replyPrompt, visitPrompt } from "./field-prompts";

const facts = {
  business_name: "Shop",
  personal: "Offer a product demo only",
  org_id: "org",
  lead_id: "lead",
  contact: null,
  products: null,
};
const invoke = (fn: unknown, data: Record<string, unknown> = facts, accessible = true) => {
  const query = {
    select: () => query,
    eq: () => query,
    is: () => query,
    maybeSingle: async () => ({
      data: accessible ? { id: "lead", org_id: "org" } : null,
      error: null,
    }),
  };
  return (fn as (input: unknown) => Promise<unknown>)({
    data,
    context: { supabase: { from: () => query }, userId: "user" },
  });
};
function respond(output: unknown) {
  mocks.call.mockImplementation(async (_options: unknown, parse: (json: unknown) => unknown) => ({
    output: parse({ output_text: JSON.stringify(output) }),
  }));
}
beforeEach(() => {
  vi.clearAllMocks();
  respond({
    subject: "Hello",
    body: "A valid draft",
    sells: "Invented inventory",
    ask_for: "Invented owner",
    opener: "Who handles new products?",
  });
});

describe("grounded field AI and measured reuse", () => {
  it("rejects a mismatched workspace before making a paid AI request", async () => {
    await expect(invoke(draftReplyAnswer, { ...facts, org_id: "other" })).rejects.toThrow(
      "No AI request was made",
    );
    expect(mocks.call).not.toHaveBeenCalled();
  });
  it("rejects an inaccessible lead before AI and resolves a missing org from an accessible lead", async () => {
    await expect(invoke(visitBrief, facts, false)).rejects.toThrow("No AI request was made");
    expect(mocks.call).not.toHaveBeenCalled();
    await invoke(visitBrief, { ...facts, org_id: null });
    expect(mocks.call.mock.calls[0][0]).toMatchObject({ orgId: "org", leadId: "lead" });
  });
  it.each([
    [draftReplyAnswer, "reply_answer", "reply-v2"],
    [draftReferralAsk, "referral_ask", "referral-v2"],
    [visitBrief, "visit_brief", "visit-v2"],
  ])(
    "scopes %s usage and reuse to the supplied org, user, lead and facts",
    async (fn, feature, promptVersion) => {
      await invoke(fn);
      const options = mocks.call.mock.calls[0][0];
      expect(options).toMatchObject({
        feature,
        promptVersion,
        orgId: "org",
        userId: "user",
        leadId: "lead",
        model: "openai/gpt-6-astra",
        cache: {
          style: null,
          context: { business_name: "Shop", personal: "Offer a product demo only" },
        },
        body: { reasoning: { effort: "low" }, store: false },
      });
      expect(options.cache.context).not.toHaveProperty("org_id");
      expect(options.body.input).not.toContain('"org_id"');
      expect(options.cache.context).not.toHaveProperty("regenerate");
    },
  );
  it("forces unknown inventory/contact labels when facts are absent despite model guesses", async () => {
    await expect(invoke(visitBrief)).resolves.toMatchObject({
      sells: "Unknown — confirm products in store",
      ask_for: "Ask who handles new products",
    });
  });
  it("keeps complete source facts in reuse keys and honors explicit regeneration", async () => {
    await invoke(visitBrief, {
      ...facts,
      products: "Papers and glass",
      contact: "Alex",
      regenerate: true,
    });
    expect(mocks.call.mock.calls[0][0]).toMatchObject({
      regenerate: true,
      cache: { context: { products: "Papers and glass", contact: "Alex" } },
    });
  });
  it.each([{ subject: "Hello", body: " " }, { subject: "Hello", body: 42 }, []])(
    "rejects malformed email drafts before caching them",
    async (output) => {
      respond(output);
      await expect(invoke(draftReplyAnswer)).rejects.toThrow(/unreadable answer|incomplete answer/);
    },
  );
  it("removes default sample offers and asks permission for introductions", () => {
    expect(replyPrompt({ business_name: "Shop" })).toContain(
      "do not invent a question, prior offer or free sample",
    );
    expect(referralPrompt({ business_name: "Shop" })).toContain(
      "Ask permission before using their name",
    );
    expect(referralPrompt({ business_name: "Shop" })).toContain(
      "Do not assume they currently stock",
    );
    expect(
      visitPrompt({ business_name: "Shop", business_type: "smoke_shop", rating: 5 }),
    ).toContain("never infer products, buyer authority, interest or willingness");
  });
});
