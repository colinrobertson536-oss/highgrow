import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
// The AI provider and the social sites are outside services.
vi.mock("@/server/ai-call.server", () => ({ callAi: mocks.call }));
import { findAffiliates, saveAffiliate } from "./affiliate.functions";

type Saved = { name: string; profile_url: string };
function run(fn: unknown, data: Record<string, unknown>, saved: Saved[] = []) {
  const inserted: Record<string, unknown>[] = [];
  const query = {
    select: () => query,
    eq: async () => ({ data: saved, error: null }),
    insert: async (row: Record<string, unknown>) => {
      inserted.push(row);
      return { error: null };
    },
  };
  const result = (fn as (input: unknown) => Promise<unknown>)({
    data,
    context: { supabase: { from: () => query }, userId: "user" },
  });
  return { result, inserted };
}
const person = (name: string, profile_url: string, followers = "5K") => ({
  name,
  profile_url,
  followers,
});
const search = { org_id: "org", platform: "any", min_followers: 1000 };

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => new Response("", { status: url.includes("gone") ? 404 : 200 })),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("findAffiliates", () => {
  it("drops dead links, small accounts and people already saved", async () => {
    mocks.call.mockResolvedValue({
      output: JSON.stringify([
        person("Unchecked", "https://instagram.com/unchecked"),
        person("Live", "https://youtube.com/@live"),
        person("Dead", "https://youtube.com/@gone"),
        person("Tiny", "https://youtube.com/@tiny", "200"),
        person("Saved", "https://youtube.com/@saved"),
      ]),
    });
    const { result } = run(findAffiliates, search, [
      { name: "Saved", profile_url: "https://youtube.com/@saved" },
    ]);
    expect(await result).toMatchObject([
      { name: "Live", link_check: "found", followers: 5000 },
      { name: "Unchecked", link_check: "unknown" },
    ]);
  });

  it("says so when the AI answer can't be read", async () => {
    mocks.call.mockResolvedValue({ output: "sorry" });
    await expect(run(findAffiliates, search).result).rejects.toThrow("couldn't be read");
  });
});

describe("saveAffiliate", () => {
  const data = { org_id: "org", name: "Sam", profile_url: "https://youtube.com/@sam" };

  it("stores what the link check actually found", async () => {
    const { result, inserted } = run(saveAffiliate, data);
    await result;
    expect(inserted[0]).toMatchObject({ link_check: "found", platform: "YouTube" });
  });

  it("refuses a dead link or a duplicate", async () => {
    const dead = run(saveAffiliate, { ...data, profile_url: "https://youtube.com/@gone" });
    await expect(dead.result).rejects.toThrow("doesn't exist");
    const twice = run(saveAffiliate, data, [
      { name: "Sam", profile_url: "https://YouTube.com/@Sam" },
    ]);
    await expect(twice.result).rejects.toThrow("already on your affiliate list");
    expect([...dead.inserted, ...twice.inserted]).toEqual([]);
  });
});
