import { expect, it, vi } from "vitest";
import { assertLiveLead, assertNotSuppressed } from "./outreach-preflight.server";

function client(response: { data: unknown; error: unknown }) {
  const q = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue(response),
    maybeSingle: vi.fn().mockResolvedValue(response),
  };
  return {
    q,
    db: { from: vi.fn().mockReturnValue(q) } as unknown as Parameters<typeof assertLiveLead>[0],
  };
}

it("does not permit demo or unavailable leads in a send path", async () => {
  const { q, db } = client({ data: null, error: null });
  await expect(assertLiveLead(db, "workspace", "lead")).rejects.toThrow(/Nothing was sent/);
  expect(q.eq).toHaveBeenCalledWith("is_demo", false);
  expect(q.eq).toHaveBeenCalledWith("org_id", "workspace");
});

it("fails closed on suppressed recipients or unreadable suppressions", async () => {
  const hit = client({ data: [{ id: "hit" }], error: null });
  await expect(
    assertNotSuppressed(hit.db, "workspace", "  Ab.C@example.test ", "abc@example.test"),
  ).rejects.toThrow(/do-not-email/);
  expect(hit.q.in).toHaveBeenCalledWith("email", ["ab.c@example.test", "abc@example.test"]);
  const failure = client({ data: null, error: new Error("DB unavailable") });
  await expect(assertNotSuppressed(failure.db, "workspace", "abc@example.test")).rejects.toThrow(
    /Nothing was sent/,
  );
  const empty = client({ data: [], error: null });
  await expect(
    assertNotSuppressed(empty.db, "workspace", "abc@example.test"),
  ).resolves.toBeUndefined();
});

it("allows only one in-flight send per workspace and releases the gate on errors", async () => {
  const { withOutboundSend } = await import("./outreach-preflight.server");
  let finish!: (value: string) => void;
  const first = withOutboundSend(
    "first",
    () =>
      new Promise<string>((resolve) => {
        finish = resolve;
      }),
  );
  const duplicate = vi.fn(async () => "sent");
  await expect(withOutboundSend("first", duplicate)).rejects.toThrow(/Another email/);
  expect(duplicate).not.toHaveBeenCalled();
  await expect(withOutboundSend("second", async () => "separate")).resolves.toBe("separate");
  finish("complete");
  await expect(first).resolves.toBe("complete");
  await expect(
    withOutboundSend("first", async () => {
      throw new Error("provider failure");
    }),
  ).rejects.toThrow("provider failure");
  await expect(withOutboundSend("first", async () => "available")).resolves.toBe("available");
});
