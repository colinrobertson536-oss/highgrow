import { describe, expect, it } from "vitest";
import { discoveryEvidence } from "./discovery-evidence";

const retrieved_at = "2026-11-10T12:00:00.000Z";
const now = Date.parse(retrieved_at);
describe("discovery listing evidence", () => {
  it("keeps restored results without timestamps unknown", () => {
    expect(discoveryEvidence({ maps_uri: "https://maps.google.com/?cid=123" }, now)).toEqual({
      sourceUrl: "https://maps.google.com/?cid=123",
      retrievedAt: null,
      olderThanDay: false,
    });
  });
  it("retains the original timestamp and marks results at least a day old", () => {
    expect(discoveryEvidence({ retrieved_at }, now + 86400000)).toMatchObject({
      retrievedAt: retrieved_at,
      olderThanDay: true,
    });
    expect(discoveryEvidence({ retrieved_at }, now + 86399999).olderThanDay).toBe(false);
  });
  it.each(["invalid", "2026-02-30T12:00:00.000Z", "2026-11-11T12:00:00.000Z", "2026-11-10", ""])(
    "rejects invalid, incomplete or future timestamps: %s",
    (retrieved_at) => {
      expect(discoveryEvidence({ retrieved_at }, now).retrievedAt).toBeNull();
    },
  );
  it.each([
    "javascript:alert(1)",
    "http://maps.google.com/?cid=1",
    "https://google.com.evil.test/maps",
    "https://evil.test/maps",
    "https://user:pass@google.com/maps",
    "https://www.google.com/url?q=https://evil.test",
    "https://www.google.com/maps-evil",
  ])("rejects unsafe or non-listing links: %s", (maps_uri) => {
    expect(discoveryEvidence({ maps_uri }, now).sourceUrl).toBeNull();
  });
  it.each([
    "https://www.google.com/maps/place/Sample",
    "https://google.com/maps?cid=1",
    "https://maps.app.goo.gl/sample",
  ])("retains a supported Google Maps URL: %s", (maps_uri) => {
    expect(discoveryEvidence({ maps_uri }, now).sourceUrl).toBe(maps_uri);
  });
});
