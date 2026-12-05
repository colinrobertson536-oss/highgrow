// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import {
  browserKey,
  hasLegacyDrafts,
  readPersonal,
  recoverLegacyDrafts,
  writePersonal,
} from "./browser-drafts";
import { readOverrides, saveOverride } from "./outreach-shared";
const scope = { userId: "user", orgId: "org" };
const otherUser = { ...scope, userId: "other" };
const otherOrg = { ...scope, orgId: "other" };
const draft = { subject: "Edited subject", body: "My words" };
beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());
describe("browser draft boundaries and recovery", () => {
  it("isolates overrides and notes by both account and workspace", () => {
    saveOverride(scope, "lead", draft);
    writePersonal(scope, "lead", "My note");
    expect(readOverrides(scope)).toEqual({ lead: draft });
    expect(readPersonal(scope, "lead")).toBe("My note");
    for (const other of [otherUser, otherOrg]) {
      expect(readOverrides(other)).toEqual({});
      expect(readPersonal(other, "lead")).toBeNull();
    }
  });
  it("never reads legacy drafts automatically", () => {
    localStorage.setItem("jap.outreach-overrides", JSON.stringify({ lead: draft }));
    localStorage.setItem("greenreach.personal.lead", "Old note");
    expect(hasLegacyDrafts(["lead"])).toBe(true);
    expect(readOverrides(scope)).toEqual({});
    expect(readPersonal(scope, "lead")).toBeNull();
  });
  it("recovers only allowed leads without overwriting edits or deleting originals", () => {
    const old = JSON.stringify({ lead: draft, foreign: draft, new: draft });
    localStorage.setItem("jap.outreach-overrides", old);
    localStorage.setItem("greenreach.followup.drafts", old);
    localStorage.setItem("greenreach.winback.drafts", old);
    localStorage.setItem("greenreach.personal.lead", "Old note");
    localStorage.setItem("greenreach.personal.new", "Recovered note");
    saveOverride(scope, "lead", { ...draft, body: "Newer words" });
    writePersonal(scope, "lead", "Newer note");
    expect(recoverLegacyDrafts(scope, ["lead", "new"])).toBe(true);
    expect(readOverrides(scope)).toEqual({ lead: { ...draft, body: "Newer words" }, new: draft });
    expect(readPersonal(scope, "lead")).toBe("Newer note");
    expect(readPersonal(scope, "new")).toBe("Recovered note");
    expect(localStorage.getItem("jap.outreach-overrides")).toBe(old);
    expect(
      JSON.parse(localStorage.getItem(browserKey("greenreach.followup.drafts", scope))!),
    ).toEqual({ lead: draft, new: draft });
    expect(readOverrides(otherUser)).toEqual({});
  });
  it("does not transfer selections, approvals, pacing or batch authorization", () => {
    for (const key of [
      "jap.outreach-selection",
      "jap.outreach-batch-active",
      "jap.outreach-resume-at",
      "greenreach.followup.reviewed",
    ]) {
      localStorage.setItem(key, "1");
    }
    recoverLegacyDrafts(scope, ["lead"]);
    for (const key of [
      "jap.outreach-selection",
      "jap.outreach-batch-active",
      "jap.outreach-resume-at",
      "greenreach.followup.reviewed",
    ]) {
      expect(localStorage.getItem(browserKey(key, scope))).toBeNull();
      expect(localStorage.getItem(key)).toBe("1");
    }
  });
  it("ignores malformed legacy values and reports unavailable storage", () => {
    localStorage.setItem("jap.outreach-overrides", '{"lead":"loading"}');
    expect(hasLegacyDrafts(["lead"])).toBe(false);
    localStorage.setItem("greenreach.followup.drafts", "broken");
    expect(() => recoverLegacyDrafts(scope, ["lead"])).not.toThrow();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(recoverLegacyDrafts(otherOrg, ["lead"])).toBe(false);
  });
});
