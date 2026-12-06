import { describe, expect, it } from "vitest";
import { replySearchQuery } from "./gmail.functions";

describe("replySearchQuery", () => {
  it("looks for mail from the lead but not your own sent mail or drafts", () => {
    const q = replySearchQuery("buyer@store.com");
    expect(q).toContain("from:buyer@store.com");
    expect(q).toContain("-in:sent");
    expect(q).toContain("-in:drafts");
    expect(q).toContain("newer_than:60d");
  });
});
