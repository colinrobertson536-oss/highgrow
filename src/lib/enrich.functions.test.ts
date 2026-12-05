import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
import { enrichLeadEmails } from "./enrich.functions";
const row = {
  id: "lead",
  org_id: "org",
  website: "https://retail-sample.co/",
  google_place_id: null,
  updated_at: "2026-01-01T00:00:00Z",
};
function database(
  options: {
    readError?: boolean;
    saveError?: boolean;
    noSave?: boolean;
    sourceError?: boolean;
  } = {},
) {
  const writes: unknown[] = [],
    events: Record<string, unknown>[] = [];
  const filters = vi.fn();
  const client = {
    from: (table: string) => {
      const b = {
        select: () => b,
        is: (...args: unknown[]) => {
          filters(...args);
          return b;
        },
        eq: (...args: unknown[]) => {
          filters(...args);
          return b;
        },
        or: (...args: unknown[]) => {
          filters(...args);
          return b;
        },
        limit: async () => ({
          data: [row],
          error: options.readError ? { message: "offline" } : null,
        }),
        update: (value: unknown) => {
          writes.push(value);
          return b;
        },
        maybeSingle: async () => ({
          data: options.noSave ? null : { id: row.id },
          error: options.saveError ? { message: "offline" } : null,
        }),
        insert: async (value: Record<string, unknown>) => {
          if (table === "activity_logs") events.push(value);
          return { error: options.sourceError ? { message: "offline" } : null };
        },
      };
      return b;
    },
  };
  return { client, writes, events, filters };
}
const invoke = (db: ReturnType<typeof database>) =>
  (enrichLeadEmails as unknown as (arg: unknown) => Promise<unknown>)({
    data: { batch: 1 },
    context: { supabase: db.client, userId: "user" },
  });
afterEach(() => vi.unstubAllGlobals());
function page(html = '<a href="mailto:buyer@retail-sample.co">Email</a>') {
  const response = new Response(html, { headers: { "content-type": "text/html" } });
  Object.defineProperty(response, "url", { value: "https://retail-sample.co/contact/" });
  return response;
}
describe("email observation provenance", () => {
  it("stores the actual source page, method, observation date and org only after a successful update", async () => {
    const db = database();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => page()),
    );
    await expect(invoke(db)).resolves.toMatchObject({ found: 1, scanned: 1 });
    expect(db.events[0]).toMatchObject({
      org_id: "org",
      lead_id: "lead",
      actor_id: "user",
      action: "lead_email_observed",
      metadata: {
        email: "buyer@retail-sample.co",
        source_url: "https://retail-sample.co/contact/",
        method: "mailto",
        observed_at: expect.any(String),
      },
    });
    expect(db.filters).toHaveBeenCalledWith("updated_at", row.updated_at);
    expect(db.filters).toHaveBeenCalledWith("org_id", "org");
    expect(db.filters).toHaveBeenCalledWith("email.is.null,email.eq.");
  });
  it("does not record or count an email when a concurrent edit prevents the save", async () => {
    const db = database({ noSave: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => page()),
    );
    await expect(invoke(db)).resolves.toMatchObject({ found: 0 });
    expect(db.events).toHaveLength(0);
  });
  it("never treats an empty scan as an email verification", async () => {
    const db = database();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => page("No email here")),
    );
    await expect(invoke(db)).resolves.toMatchObject({ found: 0 });
    expect(db.writes[0]).not.toHaveProperty("email");
    expect(db.events).toHaveLength(0);
  });
  it("stops before fetching when the lead query fails", async () => {
    const db = database({ readError: true });
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(invoke(db)).rejects.toThrow("could not be read");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("reports failed source persistence honestly after the email save", async () => {
    const db = database({ sourceError: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => page()),
    );
    await expect(invoke(db)).rejects.toThrow("Verification remains unknown");
  });
});
