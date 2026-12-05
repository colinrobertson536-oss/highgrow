import { describe, expect, it } from "vitest";
import { retailerFocus, type FocusLead } from "./retailer-focus";

const now = Date.parse("2026-11-08T12:00:00Z");
const lead = (id: string, extra: Partial<FocusLead> = {}): FocusLead => ({
  id,
  org_id: "one",
  business_name: id,
  status: "new_lead",
  business_type: "smoke_shop",
  email: `${id}@shop.com`,
  ...extra,
});

describe("retailer focus", () => {
  it("puts recorded interest and due follow-ups ahead of high-fit cold leads", () => {
    const leads = [
      lead("cold", {
        rating: 5,
        review_count: 1000,
        buyer_name: "Buyer",
        website: "https://shop.com",
      }),
      lead("due", {
        status: "contacted",
        next_follow_up: "2026-11-07T12:00:00Z",
      }),
      lead("interest", { status: "interested", business_type: "other" }),
      lead("sample", {
        status: "sample_sent",
        next_follow_up: "2026-11-06T12:00:00Z",
      }),
    ];
    const rows = retailerFocus(leads, "one", now);
    expect(rows.map((r) => r.lead.id)).toEqual([
      "sample",
      "interest",
      "due",
      "cold",
    ]);
    expect(rows[0].action).toBe("Review the sample decision");
    expect(rows[0].fit.interest).toBe("recorded");
    expect(rows[3].fit.interest).toBe("unverified");
  });

  it("respects saved future follow-ups, even for interested leads", () => {
    expect(
      retailerFocus(
        [
          lead("later", {
            status: "interested",
            next_follow_up: "2026-11-09T12:00:00Z",
          }),
        ],
        "one",
        now,
      ),
    ).toEqual([]);
  });

  it("uses at most ten unique inboxes and keeps the highest-priority sibling", () => {
    const leads = [
      lead("cold", { email: "SHARED@shop.com" }),
      lead("warm", { email: "shared@shop.com", status: "negotiating" }),
      ...Array.from({ length: 15 }, (_, i) => lead(`store${i}`)),
    ];
    const before = JSON.stringify(leads);
    const rows = retailerFocus(leads, "one", now);
    expect(rows).toHaveLength(10);
    expect(rows[0].lead.id).toBe("warm");
    expect(rows.some((r) => r.lead.id === "cold")).toBe(false);
    expect(JSON.stringify(leads)).toBe(before);
  });

  it("excludes other orgs, creators, closed records, invalid emails and opt-outs", () => {
    const leads = [
      lead("other", { org_id: "two" }),
      lead("creator", { source: "social" }),
      lead("tagged", { tags: ["creator"] }),
      ...["customer", "closed_lost", "archived", "bounced"].map((status) =>
        lead(status, { status }),
      ),
      lead("bad", { email: "masked***@shop.com" }),
      lead("optout", { tags: [" Unsubscribed "] }),
    ];
    expect(retailerFocus(leads, "one", now)).toEqual([]);
    expect(retailerFocus([lead("ok")], null, now)).toEqual([]);
  });

  it("does not treat contacted leads as fresh or generic replies as interest", () => {
    const rows = retailerFocus(
      [
        lead("old", { last_contact_at: "2026-11-01T00:00:00Z" }),
        lead("logged"),
        lead("reply", { status: "replied" }),
      ],
      "one",
      now,
      new Set(["logged"]),
    );
    expect(rows.map((r) => r.lead.id)).toEqual(["reply"]);
    expect(rows[0].action).toBe("Review the reply");
    expect(rows[0].fit.interest).toBe("unverified");
  });
});
