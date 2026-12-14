import { describe, it, expect } from "vitest";
import {
  countV2HotLeads,
  v2ReviewQueue,
  readV2Confirmation,
  v2ReviewSource,
  type V2ReviewLead,
} from "./v2-review";

const today = "2026-12-14";
const shop: V2ReviewLead = {
  business_name: "Example Smoke Shop",
  id: "shop",
  is_demo: false,
  business_type: "smoke_shop",
  tags: ["retailer-site"],
  website: "https://example.test",
};
const date = new Date(2026, 11, 14, 12);
const record = (buyerGroup = "Example Buying", agreedOn = today) => ({
  pinch_v2_confirmation: {
    person: "K. Buyer",
    buyerGroup,
    nextStep: "Preview Thursday",
    agreedOn,
    evidence: "Buyer requested a preview by email.",
  },
});

describe("V2 next five", () => {
  it("splits weak sources from retailers and creators, ranks shops first and caps at five", () => {
    const list = [
      ...Array.from({ length: 6 }, (_, i) => ({
        ...shop,
        id: String(i),
        business_name: "Shop " + i,
      })),
      {
        ...shop,
        id: "license",
        business_name: "License only",
        tags: ["license-only"],
        priority: "high",
      },
      { ...shop, id: "creator", business_name: "Example Creator", tags: ["creator"] },
      { ...shop, id: "demo", business_name: "High-priority demo", is_demo: true, priority: "high" },
      { ...shop, id: "confirmed", business_name: "Already confirmed", custom_fields: record() },
      { ...shop, id: "optout", business_name: "Opted out", tags: ["opted-out"] },
      {
        ...shop,
        id: "future",
        business_name: "Follow up later",
        next_follow_up: "2026-12-19T23:00:00Z",
      },
      {
        ...shop,
        id: "disp",
        business_name: "A dispensary",
        business_type: "dispensary",
        priority: "high",
      },
    ];
    expect(v2ReviewQueue(list, "shops", date)).toMatchObject({ total: 7 });
    expect(v2ReviewQueue(list, "shops", date).leads.map((l) => l.id)).toEqual([
      "0",
      "1",
      "2",
      "3",
      "4",
    ]);
    expect(v2ReviewQueue(list, "verify", date).leads.map((l) => l.id)).toEqual(["license"]);
    expect(v2ReviewQueue(list, "creators", date).leads.map((l) => l.id)).toEqual(["creator"]);
  });

  it("uses a source citation without treating a license as verified product fit", () => {
    expect(
      v2ReviewSource({
        ...shop,
        tags: ["license-only"],
        notes: "Source: https://md.example/license.csv. Next: verify.",
      }),
    ).toEqual({
      url: "https://md.example/license.csv",
      label: "License record only",
      needsVerification: true,
    });
    expect(v2ReviewSource({ ...shop, website: "javascript:alert(1)" }).url).toBeNull();
  });
});

describe("V2 confirmation evidence", () => {
  it("deduplicates retail branches by explicit purchasing name without merging the creator lane", () => {
    expect(
      countV2HotLeads(
        [
          { ...shop, custom_fields: record() },
          {
            ...shop,
            id: "branch",
            business_type: "dispensary",
            custom_fields: record("  EXAMPLE-buying "),
          },
          {
            ...shop,
            id: "different org",
            business_type: "dispensary",
            custom_fields: record("Other Buying"),
          },
          { ...shop, id: "creator", tags: ["Creator"], custom_fields: record() },
        ],
        today,
      ),
    ).toEqual({ smokeShops: 1, dispensaries: 1, creators: 1, total: 3 });
  });
  it("ignores demo, invalid/future dates, status, and old tags", () => {
    expect(readV2Confirmation(record("Example", "2026-02-31"), today)).toBeNull();
    expect(
      countV2HotLeads(
        [
          { ...shop, id: "demo", is_demo: true, custom_fields: record() },
          { ...shop, id: "future", custom_fields: record("Example", "2026-12-15") },
          {
            ...shop,
            id: "invalid",
            custom_fields: { pinch_v2_confirmation: { nextStep: "Preview Friday" } },
          },
          { ...shop, id: "old", status: "replied", tags: ["v2-agreed: preview Friday"] },
        ],
        today,
      ).total,
    ).toBe(0);
  });
});
