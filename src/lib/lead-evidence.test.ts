import { describe, expect, it } from "vitest";
import { emailObservation, leadEvidenceSummary, safeSourceUrl } from "./lead-evidence";
const date = "2026-01-01T12:00:00Z";
const observed = {
  email: "buyer@retail-sample.co",
  source_url: "https://retail-sample.co/contact",
  observed_at: date,
  method: "mailto",
};
describe("lead evidence integrity", () => {
  it("matches observations only to the current exact email", () => {
    expect(emailObservation(observed, " BUYER@retail-sample.co ", Date.parse(date))).toMatchObject({
      sourceUrl: observed.source_url,
      method: "mailto",
    });
    expect(emailObservation(observed, "another@retail-sample.co")).toBeNull();
    expect(emailObservation(observed, null)).toBeNull();
  });
  it.each([
    "javascript:alert(1)",
    "data:text/html,test",
    "https://user:password@retail-sample.co",
    "not a URL",
  ])("rejects unsafe source %s", (source) => {
    expect(safeSourceUrl(source)).toBeNull();
    expect(emailObservation({ ...observed, source_url: source }, observed.email)).toBeNull();
  });
  it("keeps invalid, future and missing observation dates unknown", () => {
    for (const value of [null, "invalid", "2099-01-01T00:00:00Z"])
      expect(emailObservation({ ...observed, observed_at: value }, observed.email)).toBeNull();
    expect(emailObservation({ ...observed, method: "guessed" }, observed.email)).toBeNull();
  });
  it("does not infer buying authority or interest from a name and fit score", () => {
    const result = leadEvidenceSummary({
      owner_name: "Alex",
      business_type: "smoke_shop",
      email: observed.email,
    });
    expect(result.authority).toContain("unverified");
    expect(result.fit.reasons.join(" ")).not.toContain("decision-maker");
    expect(result.interest).toBe("No stocking-interest evidence on file");
    expect(result.contact).toContain("delivery unverified");
  });
});
