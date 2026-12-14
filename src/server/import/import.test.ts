// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";

beforeAll(() => {
  process.env.HIGHGROW_IN_MEMORY = "1";
});

const SRC_ORG = "11111111-1111-4111-8111-111111111111";
const OTHER_ORG = "22222222-2222-4222-8222-222222222222";
const SRC_USER = "33333333-3333-4333-8333-333333333333";
const LEAD = "44444444-4444-4444-8444-444444444444";

describe("workspace import", () => {
  it("replaces demo data, keeps links and maps workspace and user ids", async () => {
    const { importBundle, exportBundle, parseBundle } = await import("./import.server");
    const { getDb } = await import("@/server/db/pglite.server");
    const { LOCAL_USER_ID } = await import("@/integrations/local-db/local-user");
    const bundle = parseBundle({
      format: "highgrow-export",
      version: 1,
      organization: { id: SRC_ORG, name: "Admin's Workspace" },
      tables: {
        leads: [
          {
            id: LEAD,
            org_id: SRC_ORG,
            created_by: SRC_USER,
            business_name: "Green Door Dispensary",
            status: "contacted",
            tags: ["md", "priority"],
            custom_fields: { license: "D-123" },
            latitude: 39.29,
            created_at: "2026-08-01T12:00:00Z",
            unknown_column_from_newer_version: "ignored",
          },
          { id: crypto.randomUUID(), org_id: OTHER_ORG, business_name: "Not mine" },
        ],
        notes: [{ org_id: SRC_ORG, lead_id: LEAD, created_by: SRC_USER, body: "Met the buyer" }],
        activity_logs: [
          {
            id: crypto.randomUUID(),
            org_id: SRC_ORG,
            lead_id: LEAD,
            actor_id: SRC_USER,
            action: "email_sent",
            detail: "Intro → buyer@greendoor.com",
            metadata: { subject: "Hi" },
            created_at: "2026-08-02T12:00:00Z",
          },
        ],
      },
    });
    const summary = await importBundle(bundle);
    expect(summary.counts).toMatchObject({ leads: 1, notes: 1, activity_logs: 1 });
    expect(summary.skipped.leads).toBe(1);

    const { db } = await getDb();
    const leads = await db.query<Record<string, unknown>>("SELECT * FROM public.leads");
    expect(leads.rows).toHaveLength(1); // the 12 demo leads are gone
    const lead = leads.rows[0];
    expect(lead.created_by).toBe(LOCAL_USER_ID);
    expect(lead.org_id).not.toBe(SRC_ORG);
    expect(lead.tags).toEqual(["md", "priority"]);
    expect(lead.custom_fields).toEqual({ license: "D-123" });
    const note = await db.query<Record<string, unknown>>("SELECT * FROM public.notes");
    expect(note.rows[0].lead_id).toBe(LEAD);
    const org = await db.query<{ name: string }>("SELECT name FROM public.organizations");
    expect(org.rows[0].name).toBe("Admin's Workspace");

    // Export round-trips into the same shape.
    const out = await exportBundle();
    expect(out.tables.leads).toHaveLength(1);
    expect(out.tables.activity_logs?.[0].metadata).toEqual({ subject: "Hi" });
    const again = await importBundle(parseBundle(JSON.parse(JSON.stringify(out))));
    expect(again.counts.leads).toBe(1);
  });

  it("backs up affiliates and keeps them when a file has none", async () => {
    const { importBundle, exportBundle, parseBundle } = await import("./import.server");
    const { getDb } = await import("@/server/db/pglite.server");
    const { db } = await getDb();
    await db.query(
      `INSERT INTO public.affiliates (org_id, name, profile_url, commission_rate)
       SELECT id, 'Sam Seller', 'https://instagram.com/sam', 15 FROM public.organizations LIMIT 1`,
    );
    const out = await exportBundle();
    expect(out.tables.affiliates).toHaveLength(1);

    const count = async () =>
      (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.affiliates")).rows[0].n;
    // A file from a version without affiliates must not wipe them.
    const older = { ...out, tables: { ...out.tables } };
    delete older.tables.affiliates;
    await importBundle(parseBundle(older));
    expect(await count()).toBe(1);
    await importBundle(parseBundle(JSON.parse(JSON.stringify(out))));
    expect(await count()).toBe(1);
  });

  it("refuses files that aren't exports", async () => {
    const { parseBundle } = await import("./import.server");
    expect(() => parseBundle({ hello: 1 })).toThrow(/isn't a complete Highgrow export/);
  });

  it("keeps live leads when a damaged, empty or unrelated export is refused", async () => {
    const { importBundle, exportBundle, parseBundle } = await import("./import.server");
    const before = await exportBundle();
    expect(before.tables.leads?.some((row) => row.id === LEAD)).toBe(true);
    const base = { format: "highgrow-export" as const, version: 1 as const };
    for (const tables of [null, [], {}, { not_a_table: [] }, { leads: [null] }]) {
      expect(() => parseBundle({ ...base, tables })).toThrow();
    }
    expect(() =>
      parseBundle({
        ...base,
        organization: { id: SRC_ORG },
        tables: { leads: [{ org_id: OTHER_ORG }] },
      }),
    ).toThrow(/None of the leads/);
    await expect(importBundle({ ...base, tables: { leads: [] } })).rejects.toThrow(/empty export/);
    expect((await exportBundle()).tables.leads).toEqual(before.tables.leads);
  });
});
