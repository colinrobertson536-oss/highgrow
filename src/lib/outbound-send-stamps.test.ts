import { describe, expect, it } from "vitest";
import { outboundSendStamps } from "./outbound-send-stamps";
const at = "2026-11-08T12:00:00Z",
  later = "2026-11-08T12:00:01Z";
describe("proven send-event deduplication", () => {
  it("counts a Mailgun event/activity pair once using the later timestamp", () => {
    expect(
      outboundSendStamps(
        [{ occurred_at: at, provider_message_id: "m1" }],
        [{ created_at: later, metadata: { provider: "mailgun", provider_message_id: "m1" } }],
      ),
    ).toEqual([Date.parse(later)]);
  });
  it("counts activity-only sends if the canonical event could not be written", () => {
    expect(
      outboundSendStamps(
        [],
        [{ created_at: at, metadata: { provider: "mailgun", provider_message_id: "m1" } }],
      ),
    ).toEqual([Date.parse(at)]);
  });
  it("never guesses duplicates from matching times or unmarked history", () => {
    expect(
      outboundSendStamps([{ occurred_at: at }], [{ created_at: at }, { created_at: at }]),
    ).toHaveLength(3);
  });
  it("keeps distinct provider ids and other providers separate", () => {
    expect(
      outboundSendStamps(
        [
          { occurred_at: at, provider_message_id: "m1" },
          { occurred_at: at, provider_message_id: "m2" },
        ],
        [{ created_at: at, metadata: { provider: "resend", provider_message_id: "m1" } }],
      ),
    ).toHaveLength(3);
  });
  it("deduplicates repeated canonical evidence only when the provider id matches", () => {
    expect(
      outboundSendStamps(
        [
          { occurred_at: at, provider_message_id: "m1" },
          { occurred_at: later, provider_message_id: "m1" },
        ],
        [],
      ),
    ).toEqual([Date.parse(later)]);
  });
  it("does not treat invalid history as zero sends", () => {
    expect(() => outboundSendStamps([{ occurred_at: "invalid" }], [])).toThrow(
      "Sending checks unavailable",
    );
  });
});
