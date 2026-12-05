import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callAi, type AiCallOptions } from "./ai-call.server";

// The user's AI provider, as saved in Settings → Connections.
vi.mock("@/server/ai-provider.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/ai-provider.server")>()),
  getAiConfig: async () => ({
    provider: "openai",
    baseUrl: "https://ai.example/v1",
    model: "test-model",
    apiKey: "fake-test-key",
  }),
}));

const output = { subject: "Hello", body: "Reviewed content" };
function database(
  hit?: unknown,
  access = {
    data: { id: "lead", org_id: "org" } as { id: string; org_id?: string } | null,
    error: null as unknown,
  },
) {
  const inserted: Record<string, unknown>[] = [];
  const eq = vi.fn(() => query);
  const query = {
    select: () => query,
    eq,
    order: () => query,
    limit: () => query,
    maybeSingle: vi.fn(async () => ({
      data: hit ? { metadata: { output: hit } } : null,
      error: null,
    })),
    insert: async (row: Record<string, unknown>) => {
      inserted.push(row);
      return { error: null };
    },
  };
  const scopeQuery = {
    select: vi.fn(() => scopeQuery),
    eq: vi.fn(() => scopeQuery),
    is: vi.fn(() => scopeQuery),
    maybeSingle: vi.fn(async () => access),
  };
  const from = vi.fn((table: string) => (table === "activity_logs" ? query : scopeQuery));
  return { client: { from } as unknown as SupabaseClient, query, scopeQuery, from, inserted };
}
const options = (supabase: SupabaseClient): AiCallOptions => ({
  supabase,
  feature: "email_rewrite",
  endpoint: "chat",
  model: "existing-model",
  promptVersion: "v2",
  body: { messages: [] },
  orgId: "org",
  userId: "user",
  leadId: "lead",
  cache: { context: { subject: "Source", body: "Source text" }, style: "concise" },
});

describe("AI access before cache and provider calls", () => {
  it.each([
    ["inaccessible or deleted lead", { data: null, error: null }],
    ["wrong workspace", { data: { id: "lead", org_id: "other" }, error: null }],
    ["unreadable access", { data: { id: "lead", org_id: "org" }, error: { message: "offline" } }],
  ])("rejects %s even when a cached draft exists", async (_name, access) => {
    const db = database(output, access);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(callAi(options(db.client), () => output)).rejects.toThrow(
      "No AI request was made",
    );
    expect(db.scopeQuery.is).toHaveBeenCalledWith("deleted_at", null);
    expect(db.from).not.toHaveBeenCalledWith("activity_logs");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.inserted).toHaveLength(0);
  });

  it("derives the workspace from an accessible lead when it was omitted", async () => {
    const db = database(output);
    vi.stubGlobal("fetch", vi.fn());
    await expect(callAi({ ...options(db.client), orgId: null }, () => output)).resolves.toEqual({
      output,
      cached: true,
    });
    expect(db.query.eq).toHaveBeenCalledWith("org_id", "org");
    expect(db.inserted[0]).toMatchObject({ org_id: "org", actor_id: "user", lead_id: "lead" });
  });

  it("rejects an inaccessible workspace without a lead, including regeneration", async () => {
    const db = database(output, { data: null, error: null });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      callAi({ ...options(db.client), leadId: null, regenerate: true }, () => output),
    ).rejects.toThrow("Workspace access");
    expect(db.from).toHaveBeenCalledWith("organizations");
    expect(db.from).not.toHaveBeenCalledWith("activity_logs");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows a verified workspace-only request", async () => {
    const db = database(output, { data: { id: "org" }, error: null });
    vi.stubGlobal("fetch", vi.fn());
    await expect(callAi({ ...options(db.client), leadId: null }, () => output)).resolves.toEqual({
      output,
      cached: true,
    });
    expect(db.scopeQuery.eq).toHaveBeenCalledWith("id", "org");
  });

  it("preserves unscoped legacy requests without caching or misattributing usage", async () => {
    const db = database(output);
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      callAi({ ...options(db.client), orgId: null, leadId: null }, () => output),
    ).resolves.toEqual({ output, cached: false });
    expect(db.from).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(db.inserted).toHaveLength(0);
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("AI usage and actual reuse paths", () => {
  it("records provider token counts on a miss", async () => {
    const db = database();
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 } }),
          { status: 200 },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await callAi(options(db.client), () => output)).toEqual({ output, cached: false });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(db.inserted[0].metadata).toMatchObject({
      feature: "email_rewrite",
      input_tokens: 11,
      output_tokens: 7,
      total_tokens: 18,
      cache_hit: false,
      output,
    });
  });
  it("reuses a scoped draft without a provider call or duplicate token counts", async () => {
    const db = database(output);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await callAi(options(db.client), () => output)).toEqual({ output, cached: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.query.eq).toHaveBeenCalledWith("org_id", "org");
    expect(db.query.eq).toHaveBeenCalledWith("actor_id", "user");
    expect(db.query.eq).toHaveBeenCalledWith("metadata->>cache_key", expect.any(String));
    expect(db.inserted[0].metadata).toMatchObject({ cache_hit: true });
    expect(db.inserted[0].metadata).not.toHaveProperty("total_tokens");
  });
  it("explicit regeneration bypasses reuse and missing provider usage stays unknown", async () => {
    const db = database(output);
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await callAi({ ...options(db.client), regenerate: true }, () => output);
    expect(db.query.maybeSingle).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(db.inserted[0].metadata).toMatchObject({ regenerated: true, total_tokens: null });
  });
});
