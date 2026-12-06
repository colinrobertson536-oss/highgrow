import { describe, expect, it } from "vitest";
import { computeSendHealth, isProviderUnauthorized, type SendHealthInput } from "./send-health";
import { filterByAudience, stockingFit } from "./stocking-fit";
import { draftCacheKey, extractUsage, type DraftCacheParts } from "./ai-usage";

const okInput: SendHealthInput = {
  now: 1_000,
  statusLoaded: true,
  statusError: false,
  via: "mailgun",
  unauthorized: false,
  rateLimitedUntil: 0,
  guardError: false,
  guard: { blocked: false, remaining_today: 5, next_send_in_ms: 0 },
};

describe("send health", () => {
  it("is healthy only when provider and capacity are both ok", () => {
    expect(computeSendHealth(okInput)).toMatchObject({ healthy: true, canSend: true });
  });
  it("never healthy when provider status is unknown", () => {
    const h = computeSendHealth({ ...okInput, statusLoaded: false, via: undefined });
    expect(h.provider).toBe("unknown");
    expect(h.healthy).toBe(false);
    expect(h.canSend).toBe(false);
  });
  it("allows sending through Gmail when no Mailgun sender is set up", () => {
    const h = computeSendHealth({ ...okInput, via: "gmail" });
    expect(h.canSend).toBe(true);
    expect(h.providerLabel).toMatch(/Gmail/);
  });
  it("blocks sending when there's no sender at all, even with cap headroom", () => {
    const h = computeSendHealth({ ...okInput, via: "none" });
    expect(h.provider).toBe("not_configured");
    expect(h.canSend).toBe(false);
  });
  it("blocks after an auth rejection", () => {
    expect(computeSendHealth({ ...okInput, unauthorized: true }).canSend).toBe(false);
    expect(isProviderUnauthorized(new Error("Mailgun 401 Unauthorized"))).toBe(true);
    expect(isProviderUnauthorized(new Error("timeout"))).toBe(false);
  });
  it("blocks while rate limited, allows after", () => {
    expect(computeSendHealth({ ...okInput, rateLimitedUntil: 2_000 }).canSend).toBe(false);
    expect(computeSendHealth({ ...okInput, rateLimitedUntil: 500 }).canSend).toBe(true);
  });
  it("pacing gap still allows a batch; cap exhaustion blocks it", () => {
    const pacing = computeSendHealth({
      ...okInput,
      guard: { blocked: false, remaining_today: 3, next_send_in_ms: 60_000 },
    });
    expect(pacing).toMatchObject({ capacity: "pacing", canSend: true, healthy: false });
    expect(
      computeSendHealth({
        ...okInput,
        guard: { blocked: false, remaining_today: 0, next_send_in_ms: 0 },
      }).canSend,
    ).toBe(false);
  });
});

describe("audience filter & stocking fit", () => {
  const store = { id: "s", source: "google_places", tags: [] as string[] };
  const creator = { id: "c", source: "social", tags: ["creator"] };
  it("filters retailers vs creators without dropping from all", () => {
    expect(filterByAudience([store, creator], "retailers").map((l) => l.id)).toEqual(["s"]);
    expect(filterByAudience([store, creator], "creators").map((l) => l.id)).toEqual(["c"]);
    expect(filterByAudience([store, creator], "all")).toHaveLength(2);
  });
  it("ranks a smoke shop above an 'other' business with the same contact info", () => {
    const base = { email: "a@b.com", phone: "1" };
    expect(stockingFit({ ...base, business_type: "smoke_shop" }).score).toBeGreaterThan(
      stockingFit({ ...base, business_type: "other" }).score,
    );
  });
  it("great rating, nearby and contactable is still interest-unverified", () => {
    const f = stockingFit(
      {
        business_type: "smoke_shop",
        email: "a@b.com",
        phone: "1",
        website: "x",
        rating: 4.9,
        review_count: 500,
        status: "contacted",
      },
      1_000,
    );
    expect(f.interest).toBe("unverified");
    expect(f.reasons.length).toBeGreaterThan(0);
  });
  it("meeting scheduled / sample sent are only 'interest recorded', not confirmed", () => {
    expect(stockingFit({ status: "meeting_scheduled" })).toMatchObject({
      interest: "recorded",
      interestEvidence: "Meeting scheduled",
    });
    expect(stockingFit({ status: "sample_sent" }).interest).toBe("recorded");
    expect(stockingFit({ tags: ["wants-samples"] }).interest).toBe("recorded");
    expect(stockingFit({ status: "replied" }).interest).toBe("unverified");
  });
  it("only explicit buyer evidence confirms", () => {
    expect(stockingFit({ status: "customer" }).interest).toBe("confirmed");
    expect(stockingFit({ status: "sample_sent", tags: ["buyer-confirmed"] }).interest).toBe(
      "confirmed",
    );
  });
});

describe("AI usage + draft cache keys", () => {
  const parts: DraftCacheParts = {
    feature: "followup_draft",
    orgId: "org-a",
    userId: "user-a",
    leadId: "lead-1",
    context: { business_name: "Shop", personal: null },
    style: null,
    model: "openai/gpt-6-astra",
    promptVersion: "followup-v1",
  };
  it("same inputs give the same key regardless of key order", async () => {
    const reordered = { ...parts, context: { personal: null, business_name: "Shop" } };
    expect(await draftCacheKey(reordered)).toBe(await draftCacheKey(parts));
  });
  it("never shares a key across orgs or users", async () => {
    const k = await draftCacheKey(parts);
    expect(await draftCacheKey({ ...parts, orgId: "org-b" })).not.toBe(k);
    expect(await draftCacheKey({ ...parts, userId: "user-b" })).not.toBe(k);
  });
  it("invalidates on lead, context, style, model or prompt version change", async () => {
    const k = await draftCacheKey(parts);
    for (const change of [
      { leadId: "lead-2" },
      { context: { business_name: "Shop", personal: "met at expo" } },
      { style: "funny" },
      { model: "other/model" },
      { promptVersion: "followup-v2" },
    ]) {
      expect(await draftCacheKey({ ...parts, ...change })).not.toBe(k);
    }
  });
  it("missing token counts stay null, not zero", () => {
    expect(extractUsage({})).toEqual({
      input_tokens: null,
      output_tokens: null,
      total_tokens: null,
    });
    expect(extractUsage({ usage: { prompt_tokens: 12, completion_tokens: 30 } })).toEqual({
      input_tokens: 12,
      output_tokens: 30,
      total_tokens: null,
    });
  });
});
