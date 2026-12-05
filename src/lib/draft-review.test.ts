import { describe, expect, it } from "vitest";
import { draftFingerprint, isDraftReviewed } from "./draft-review";

describe("draft approval", () => {
  const draft = { subject: "Hello", body: "A reviewed message" };
  it("requires a complete, non-empty draft", () => {
    expect(draftFingerprint(undefined)).toBeNull();
    expect(draftFingerprint({ subject: " ", body: "text" })).toBeNull();
    expect(isDraftReviewed(draft)).toBe(false);
  });
  it("approves exact contents and invalidates both subject and body edits", () => {
    const approved = draftFingerprint(draft)!;
    expect(isDraftReviewed(draft, approved)).toBe(true);
    expect(isDraftReviewed({ ...draft, subject: "New subject" }, approved)).toBe(false);
    expect(isDraftReviewed({ ...draft, body: "New message" }, approved)).toBe(false);
  });
});
