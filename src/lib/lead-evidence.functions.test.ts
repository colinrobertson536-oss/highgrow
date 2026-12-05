import { describe, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
import { getLeadEvidence } from "./lead-evidence.functions";
function setup(denied = false, historyError = false) {
  const from = vi.fn((table: string) => {
    const b = {
      select: () => b,
      eq: vi.fn(() => b),
      is: vi.fn(() => b),
      order: () => b,
      maybeSingle: async () => ({
        data: denied ? null : { id: "lead", org_id: "org", email: "buyer@retail-sample.co" },
        error: null,
      }),
      limit: async () => ({
        data: [
          {
            metadata: {
              email: "old@retail-sample.co",
              source_url: "https://old-sample.co",
              observed_at: "2026-01-01",
              method: "mailto",
            },
          },
          {
            metadata: {
              email: "buyer@retail-sample.co",
              source_url: "https://retail-sample.co/contact",
              observed_at: "2026-01-01",
              method: "mailto",
            },
          },
        ],
        error: historyError ? { message: "offline" } : null,
      }),
    };
    return b;
  });
  const invoke = () =>
    (getLeadEvidence as unknown as (arg: unknown) => Promise<unknown>)({
      data: { org_id: "org", lead_id: "lead" },
      context: { supabase: { from }, userId: "user" },
    });
  return { invoke, from };
}
describe("scoped source history", () => {
  it("rejects inaccessible leads before reading history", async () => {
    const db = setup(true);
    await expect(db.invoke()).rejects.toThrow("not available");
    expect(db.from).not.toHaveBeenCalledWith("activity_logs");
  });
  it("returns a matching observation rather than the newest different email", async () => {
    const db = setup();
    await expect(db.invoke()).resolves.toMatchObject({
      email: { sourceUrl: "https://retail-sample.co/contact" },
    });
    const query = db.from.mock.results.find(
      (r, index) => db.from.mock.calls[index][0] === "activity_logs",
    )!.value;
    expect(query.eq).toHaveBeenCalledWith("org_id", "org");
    expect(query.eq).toHaveBeenCalledWith("lead_id", "lead");
  });
  it("reports history errors separately from missing evidence", async () => {
    await expect(setup(false, true).invoke()).rejects.toThrow("could not be loaded");
  });
});
