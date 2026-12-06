// @vitest-environment node
// End-to-end tests for the local database client: query builder -> SQL -> PGlite.
// Uses an in-memory database seeded exactly like a first launch.
import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

process.env.HIGHGROW_IN_MEMORY = "1";

// The generated Database types don't matter here; use a loose client.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: SupabaseClient<any>;
let orgId: string;

beforeAll(async () => {
  const mod = await import("@/integrations/supabase/client.server");
  db = mod.supabaseAdmin as unknown as typeof db;
  const { data, error } = await db.from("organizations").select("id").single();
  expect(error).toBeNull();
  orgId = (data as { id: string }).id;
}, 60_000);

describe("local database", () => {
  it("seeds the local user's workspace on first launch", async () => {
    const { data: member } = await db
      .from("organization_members")
      .select("role, org_id, organizations(id, name)")
      .maybeSingle();
    expect(member).toMatchObject({ org_id: orgId, organizations: { id: orgId } });
    const { count } = await db.from("leads").select("id", { count: "exact", head: true });
    expect(count).toBeGreaterThan(0);
    const { data: stages } = await db.from("pipeline_stages").select("*").eq("org_id", orgId);
    expect((stages as unknown[]).length).toBeGreaterThan(0);
  });

  it("inserts, filters, updates and deletes with PostgREST semantics", async () => {
    const { data: inserted, error } = await db
      .from("leads")
      .insert({
        org_id: orgId,
        business_name: "Test Dispensary",
        tags: ["flower", "local"],
        email: "",
      })
      .select("id, business_name, tags, created_at, status")
      .single();
    expect(error).toBeNull();
    const lead = inserted as { id: string; tags: string[]; created_at: string; status: string };
    expect(lead.tags).toEqual(["flower", "local"]);
    expect(lead.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(lead.status).toBeTruthy(); // column default applied

    const byTag = await db.from("leads").select("id").contains("tags", ["local"]);
    expect((byTag.data as { id: string }[]).map((r) => r.id)).toContain(lead.id);

    const noEmail = await db
      .from("leads")
      .select("id")
      .eq("id", lead.id)
      .or("email.is.null,email.eq.");
    expect(noEmail.data).toHaveLength(1);

    const notClosed = await db
      .from("leads")
      .select("id")
      .eq("id", lead.id)
      .not("status", "in", "(customer,closed_lost,archived)");
    expect(notClosed.data).toHaveLength(1);

    const search = await db.from("leads").select("id").ilike("business_name", "%test disp%");
    expect((search.data as { id: string }[]).some((r) => r.id === lead.id)).toBe(true);

    const upd = await db
      .from("leads")
      .update({ status: "contacted", tags: ["vape"] })
      .match({ id: lead.id, org_id: orgId })
      .select("status, tags")
      .single();
    expect(upd.error).toBeNull();
    expect(upd.data).toEqual({ status: "contacted", tags: ["vape"] });

    const ordered = await db
      .from("leads")
      .select("id, created_at")
      .order("created_at", { ascending: false })
      .range(0, 1);
    expect(ordered.data).toHaveLength(2);

    const del = await db.from("leads").delete().eq("id", lead.id);
    expect(del.error).toBeNull();
    const gone = await db.from("leads").select("id").eq("id", lead.id).maybeSingle();
    expect(gone).toMatchObject({ data: null, error: null });
  });

  it("reports single() mismatches and unknown columns like PostgREST", async () => {
    const none = await db.from("leads").select("id").eq("business_name", "nope-nope").single();
    expect(none.error?.code).toBe("PGRST116");
    const bad = await db
      .from("leads")
      .insert({ org_id: orgId, business_name: "x", not_a_column: 1 });
    expect(bad.error?.code).toBe("PGRST204");
    const badTable = await db.from("no_such_table").select("*");
    expect(badTable.error?.code).toBe("PGRST205");
  });

  it("upserts on a conflict target and filters JSON paths", async () => {
    const first = await db
      .from("email_suppressions")
      .upsert(
        { org_id: orgId, email: "buyer@example.com", reason: "unsubscribe" },
        { onConflict: "org_id,email" },
      )
      .select("id, reason")
      .single();
    expect(first.error).toBeNull();
    const second = await db
      .from("email_suppressions")
      .upsert(
        { org_id: orgId, email: "buyer@example.com", reason: "bounce" },
        { onConflict: "org_id,email" },
      )
      .select("id, reason")
      .single();
    expect(second.data).toEqual({ id: (first.data as { id: string }).id, reason: "bounce" });

    await db.from("activity_logs").insert({
      org_id: orgId,
      action: "ai_usage",
      metadata: { cache_key: "abc123", tokens: 5 },
    });
    const hit = await db
      .from("activity_logs")
      .select("metadata")
      .eq("metadata->>cache_key", "abc123")
      .maybeSingle();
    expect(hit.data).toEqual({ metadata: { cache_key: "abc123", tokens: 5 } });
  });

  it("keeps rows from other actions safe when filters are rejected", async () => {
    const res = await db.from("leads").select("id").eq("id; drop table leads", "x");
    expect(res.error).not.toBeNull();
    const still = await db.from("leads").select("id", { count: "exact", head: true });
    expect(still.count).toBeGreaterThan(0);
  });
});
