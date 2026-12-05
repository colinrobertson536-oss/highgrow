import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/activity", () => ({ logActivity: vi.fn() }));
import { importDiscovered, searchBusinesses } from "./discovery.functions";

function setup(
  options: {
    denied?: boolean;
    workspaceError?: boolean;
    duplicateError?: boolean;
    missingRows?: boolean;
  } = {},
) {
  const eq = vi.fn();
  const insert = vi.fn();
  const existing = [
    { org_id: "other", google_place_id: "place-1" },
    { org_id: "org", google_place_id: "place-2" },
  ];
  const from = vi.fn((table: string) => {
    const filters = new Map<string, unknown>();
    const b = {
      select: () => b,
      eq: (key: string, value: unknown) => {
        filters.set(key, value);
        eq(table, key, value);
        return b;
      },
      maybeSingle: async () => ({
        data: options.denied ? null : { id: "org" },
        error: options.workspaceError ? { message: "offline" } : null,
      }),
      in: async (_key: string, ids: string[]) => ({
        data: options.missingRows
          ? null
          : existing.filter(
              (row) =>
                ids.includes(row.google_place_id) &&
                (!filters.has("org_id") || row.org_id === filters.get("org_id")),
            ),
        error: options.duplicateError ? { message: "offline" } : null,
      }),
      insert: (rows: unknown[]) => {
        insert(rows);
        return {
          select: async () => ({
            data: [{ id: "new", business_name: "Sample Smoke Shop" }],
            error: null,
          }),
        };
      },
    };
    return b;
  });
  const context = { supabase: { from }, userId: "user" };
  const importData = {
    org_id: "org",
    business_type: "auto",
    places: [
      { place_id: "place-1", name: "Sample Smoke Shop", address: "" },
      { place_id: "place-1", name: "Sample Smoke Shop", address: "" },
      { place_id: "place-2", name: "Other Smoke Shop", address: "" },
    ],
  };
  const invokeImport = () =>
    (importDiscovered as unknown as (a: unknown) => Promise<unknown>)({
      context,
      data: importData,
    });
  const fetchMock = vi.fn(async () => ({
    ok: true,
    json: async () => ({
      places: [
        { id: "place-1", displayName: { text: "Sample Smoke Shop" } },
        { id: "place-2", displayName: { text: "Other Smoke Shop" } },
      ],
    }),
  }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("LOVABLE_API_KEY", "test-only");
  vi.stubEnv("GOOGLE_MAPS_API_KEY", "test-only");
  const invokeSearch = () =>
    (searchBusinesses as unknown as (a: unknown) => Promise<unknown>)({
      context,
      data: { org_id: "org", keyword: "Smoke shop", maxResults: 20, minRating: 0 },
    });
  return { invokeImport, invokeSearch, eq, insert, from, fetchMock };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("workspace-scoped discovery", () => {
  it("timestamps fresh provider results on the server", async () => {
    const before = Date.now();
    const db = setup();
    const results = (await db.invokeSearch()) as { retrieved_at: string }[];
    expect(results).toHaveLength(2);
    expect(results[0].retrieved_at).toBe(results[1].retrieved_at);
    const timestamp = Date.parse(results[0].retrieved_at);
    expect(timestamp).toBeGreaterThanOrEqual(before);
    expect(timestamp).toBeLessThanOrEqual(Date.now());
    expect(db.fetchMock).toHaveBeenCalledTimes(1);
  });
  it("does not hide another workspace's store, but marks this workspace's store saved", async () => {
    const db = setup();
    await expect(db.invokeSearch()).resolves.toMatchObject([
      { place_id: "place-1", already_saved: false },
      { place_id: "place-2", already_saved: true },
    ]);
    expect(db.eq).toHaveBeenCalledWith("leads", "org_id", "org");
  });
  it("imports a store from another workspace once and skips local and input duplicates", async () => {
    const db = setup();
    await expect(db.invokeImport()).resolves.toEqual({ imported: 1, duplicates: 2 });
    expect(db.eq).toHaveBeenCalledWith("leads", "org_id", "org");
    expect(db.insert).toHaveBeenCalledWith([
      expect.objectContaining({ org_id: "org", google_place_id: "place-1" }),
    ]);
  });
  it.each([{ denied: true }, { workspaceError: true }])(
    "rejects inaccessible or unreadable workspaces before requests or inserts: %o",
    async (options) => {
      const db = setup(options);
      await expect(db.invokeSearch()).rejects.toThrow("Workspace access");
      await expect(db.invokeImport()).rejects.toThrow("Workspace access");
      expect(db.fetchMock).not.toHaveBeenCalled();
      expect(db.from).not.toHaveBeenCalledWith("leads");
      expect(db.insert).not.toHaveBeenCalled();
    },
  );
  it.each([{ duplicateError: true }, { missingRows: true }])(
    "stops on failed or absent duplicate results: %o",
    async (options) => {
      const db = setup(options);
      await expect(db.invokeSearch()).rejects.toThrow("could not be checked");
      await expect(db.invokeImport()).rejects.toThrow("No leads were imported");
      expect(db.insert).not.toHaveBeenCalled();
    },
  );
});
