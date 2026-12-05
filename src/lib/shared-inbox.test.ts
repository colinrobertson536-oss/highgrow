import { describe, expect, it } from "vitest";
import { groupByInbox, inboxKey, uniqueInboxLeads } from "./shared-inbox";

describe("shared inbox protection", () => {
  it("groups case/space variants without claiming a common buyer", () => {
    const leads = [
      { id: "a", email: " Sales@Shop.com ", buyer_name: "A" },
      { id: "b", email: "sales@shop.com", buyer_name: "B" },
    ];
    expect(groupByInbox(leads).get("sales@shop.com")).toEqual(leads);
    expect(uniqueInboxLeads(leads)).toEqual([leads[0]]);
    expect(leads).toHaveLength(2);
  });

  it("never merges plus tags, dots, domains or similar business names", () => {
    const leads = [
      { id: "a", email: "buyer+east@gmail.com" },
      { id: "b", email: "buyer+west@gmail.com" },
      { id: "c", email: "buy.er@gmail.com" },
      { id: "d", email: "buyer@gmail.com" },
      { id: "e", email: "buyer@googlemail.com" },
      { id: "f", email: "buyer@shop.com" },
    ];
    expect(uniqueInboxLeads(leads)).toEqual(leads);
    expect(groupByInbox(leads).size).toBe(6);
  });

  it("retains the selected draft/order and fills capacity with unique inboxes", () => {
    const leads = [
      { id: "chosen", email: "shared@shop.com", draft: "custom" },
      { id: "sibling", email: "SHARED@shop.com", draft: "other" },
      { id: "next", email: "next@shop.com", draft: "next" },
    ];
    expect(
      uniqueInboxLeads(leads)
        .slice(0, 2)
        .map((l) => l.id),
    ).toEqual(["chosen", "next"]);
    expect(uniqueInboxLeads(leads)[0]).toBe(leads[0]);
    expect(uniqueInboxLeads([...leads].reverse())[1].id).toBe("sibling");
  });

  it("does not group or select leads with missing addresses", () => {
    const leads = [
      { id: "a", email: null },
      { id: "b", email: " " },
      { id: "c" },
    ];
    expect(groupByInbox(leads).size).toBe(0);
    expect(uniqueInboxLeads(leads)).toEqual([]);
    expect(inboxKey(undefined)).toBe("");
  });

  it("keeps organizations separate even when an address matches", () => {
    const leads = [
      { id: "a", org_id: "one", email: "buyer@shop.com" },
      { id: "b", org_id: "two", email: "buyer@shop.com" },
      { id: "c", org_id: "one", email: "BUYER@shop.com" },
    ];
    expect(
      groupByInbox(leads)
        .get(inboxKey("buyer@shop.com", "one"))
        ?.map((l) => l.id),
    ).toEqual(["a", "c"]);
    expect(uniqueInboxLeads(leads).map((l) => l.id)).toEqual(["a", "b"]);
  });
});
