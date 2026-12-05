import { describe, expect, it } from "vitest";
import { pruneSelection, toggleSelection } from "./outreach-selection";

const good = { id: "a", email: "buyer@shop.com" };
const bad = { id: "b", email: "su*****@*****bd.com" };
const ctx = { selectionLocked: false, guardBlocked: false, sendLimit: 2 };

describe("outreach selection", () => {
  it("prunes bad and missing leads", () => {
    const r = pruneSelection(new Set(["a", "b", "gone"]), [good, bad]);
    expect([...r]).toEqual(["a"]);
  });
  it("always allows deselecting a bad email, even when locked", () => {
    const r = toggleSelection(new Set(["b"]), "b", { ...ctx, lead: bad, selectionLocked: true });
    expect(r.error).toBeUndefined();
    expect(r.next.size).toBe(0);
  });
  it("blocks selecting a bad email", () => {
    expect(toggleSelection(new Set(), "b", { ...ctx, lead: bad }).error).toBeTruthy();
  });
  it("respects the batch limit", () => {
    const r = toggleSelection(new Set(["x", "y"]), "a", { ...ctx, lead: good });
    expect(r.error).toMatch(/Batch limit/);
  });
});
