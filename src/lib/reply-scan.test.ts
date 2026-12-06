import { describe, expect, it } from "vitest";
import {
  classifyMessage,
  inboundRangeQuery,
  loadScanState,
  mapLimit,
  parseAddress,
  withRetry,
} from "./reply-scan";

const h = (name: string, value: string) => ({ name, value });

describe("parseAddress", () => {
  it("reads the address from a display-name header", () => {
    expect(parseAddress('"Jo\'s Shop" <Jo@Shop.com>')).toBe("jo@shop.com");
  });
  it("reads a bare address", () => {
    expect(parseAddress("buyer@store.com")).toBe("buyer@store.com");
  });
  it("returns null when there is no address", () => {
    expect(parseAddress("Undisclosed recipients")).toBeNull();
  });
});

describe("classifyMessage", () => {
  it("treats ordinary mail as mail from its sender", () => {
    expect(
      classifyMessage([h("From", "Buyer <Buyer@Store.com>"), h("Subject", "Re: samples")]),
    ).toEqual({
      kind: "mail",
      from: "buyer@store.com",
    });
  });

  it("pulls the failed address out of a mailer-daemon bounce", () => {
    const msg = classifyMessage([
      h("From", "Mail Delivery Subsystem <mailer-daemon@googlemail.com>"),
      h("Subject", "Delivery Status Notification (Failure)"),
      h("X-Failed-Recipients", "gone@oldshop.com"),
    ]);
    expect(msg).toEqual({ kind: "bounce", failed: ["gone@oldshop.com"] });
  });

  it("spots a bounce by subject and reads the address from the snippet", () => {
    const msg = classifyMessage(
      [h("From", "postmaster@outlook.com"), h("Subject", "Undeliverable: Hello")],
      "Your message to nobody@shop.com couldn't be delivered.",
    );
    expect(msg).toEqual({ kind: "bounce", failed: ["nobody@shop.com"] });
  });
});

describe("inboundRangeQuery", () => {
  it("excludes your own sent mail and drafts and starts after the cursor", () => {
    const q = inboundRangeQuery(1_700_000_000.7);
    expect(q).toContain("-in:sent");
    expect(q).toContain("-in:drafts");
    expect(q).toContain("after:1700000000");
    expect(q).not.toContain("before:");
  });
  it("adds an end when given one", () => {
    expect(inboundRangeQuery(100, 200.2)).toContain("before:201");
  });
});

describe("loadScanState", () => {
  const now = 1_800_000_000;
  it("starts with the first-scan window as the gap", () => {
    expect(loadScanState(null, now, 60)).toEqual({
      through: now,
      gap: { lo: now - 60 * 86_400, hi: now },
    });
  });
  it("reads a saved state with a gap", () => {
    const raw = JSON.stringify({ through: 500, gap: { lo: 100, hi: 300 } });
    expect(loadScanState(raw, now, 60)).toEqual({ through: 500, gap: { lo: 100, hi: 300 } });
  });
  it("accepts an older plain-number cursor", () => {
    expect(loadScanState("500", now, 60)).toEqual({ through: 500 });
  });
  it("drops an empty gap and recovers from junk", () => {
    expect(loadScanState(JSON.stringify({ through: 500, gap: { lo: 3, hi: 3 } }), now, 60)).toEqual(
      {
        through: 500,
      },
    );
    expect(loadScanState("{nope", now, 60).through).toBe(now);
  });
});

describe("mapLimit", () => {
  it("keeps order and never runs more than the limit at once", async () => {
    let running = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBeLessThanOrEqual(3);
  });
});

describe("withRetry", () => {
  it("retries a rate limit and returns the later success", async () => {
    const statuses = [429, 500, 200];
    let calls = 0;
    const res = await withRetry(async () => new Response("x", { status: statuses[calls++] }), 4, 1);
    expect(res.status).toBe(200);
    expect(calls).toBe(3);
  });
  it("does not retry an ordinary 404", async () => {
    let calls = 0;
    const res = await withRetry(async () => (calls++, new Response("x", { status: 404 })), 4, 1);
    expect(res.status).toBe(404);
    expect(calls).toBe(1);
  });
  it("retries a 403 only when it is a quota error", async () => {
    let calls = 0;
    const res = await withRetry(
      async () => (
        calls++,
        new Response(calls < 2 ? "Quota exceeded" : "ok", { status: calls < 2 ? 403 : 200 })
      ),
      4,
      1,
    );
    expect(res.status).toBe(200);
  });
});
