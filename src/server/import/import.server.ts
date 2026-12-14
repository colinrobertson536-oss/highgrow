// Import a workspace export (from the hosted Highgrow / highgrow-connect app,
// or another Highgrow install) into this install's single workspace.
//
// Bundle format (JSON):
//   { format: "highgrow-export", version: 1, exported_at, organization: { id, name },
//     tables: { leads: [...], notes: [...], ... } }
//
// Rows keep their ids, so links between them (lead -> notes, tasks, activity)
// survive. The source workspace id becomes this install's workspace id and
// every user id (created_by, actor_id) becomes the local user.
import { getDb } from "@/server/db/pglite.server";
import { LOCAL_USER_ID } from "@/integrations/local-db/local-user";

/** Import order respects foreign keys (parents first). */
export const IMPORT_TABLES = [
  "pipeline_stages",
  "sending_identities",
  "send_guard",
  "email_templates",
  "leads",
  "contacts",
  "notes",
  "tasks",
  "activity_logs",
  "email_events",
  "email_suppressions",
  "social_collaborators",
  "creator_interactions",
  "discovered_creators",
  "affiliates",
] as const;
// Added after the first export format: a file without them leaves them alone.
const KEEP_IF_ABSENT = new Set<ImportTable>(["affiliates"]);
export type ImportTable = (typeof IMPORT_TABLES)[number];

const USER_COLUMNS = new Set(["created_by", "actor_id"]);

export type ImportBundle = {
  format: "highgrow-export";
  version: 1;
  exported_at?: string;
  organization?: { id?: string; name?: string };
  tables: Partial<Record<string, Record<string, unknown>[]>>;
};

export type ImportSummary = {
  organization: string | null;
  counts: Record<string, number>;
  skipped: Record<string, number>;
};

export function parseBundle(raw: unknown): ImportBundle {
  const b = raw as Partial<ImportBundle> | null;
  if (
    !b ||
    b.format !== "highgrow-export" ||
    b.version !== 1 ||
    !b.tables ||
    typeof b.tables !== "object" ||
    Array.isArray(b.tables)
  ) {
    throw new Error("This file isn't a complete Highgrow export.");
  }
  const leads = b.tables.leads;
  if (!Object.hasOwn(b.tables, "leads") || !Array.isArray(leads)) {
    throw new Error("The export has no leads section. Nothing was replaced.");
  }
  for (const [table, rows] of Object.entries(b.tables)) {
    if (
      !Array.isArray(rows) ||
      rows.some((row) => !row || typeof row !== "object" || Array.isArray(row))
    ) {
      throw new Error("The export's " + table + " section is damaged.");
    }
  }
  const sourceOrg = b.organization?.id;
  if (
    sourceOrg &&
    leads.length > 0 &&
    leads.every((row) => row.org_id && row.org_id !== sourceOrg)
  ) {
    throw new Error("None of the leads belong to the export workspace. Nothing was replaced.");
  }
  return b as ImportBundle;
}

/** Replace this install's workspace data with the bundle's. Runs in one transaction. */
export async function importBundle(bundle: ImportBundle): Promise<ImportSummary> {
  parseBundle(bundle);
  const { db } = await getDb();
  const org = await db.query<{ org_id: string }>(
    "SELECT org_id FROM public.organization_members WHERE user_id = $1 ORDER BY created_at LIMIT 1",
    [LOCAL_USER_ID],
  );
  const localOrg = org.rows[0]?.org_id;
  if (!localOrg)
    throw new Error("This install has no workspace yet. Restart the app and try again.");

  const sourceOrg = bundle.organization?.id ?? null;
  const counts: Record<string, number> = {};
  const skipped: Record<string, number> = {};

  const columns = new Map<string, Set<string>>();
  const colRows = await db.query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
    [[...IMPORT_TABLES]],
  );
  for (const r of colRows.rows) {
    if (!columns.has(r.table_name)) columns.set(r.table_name, new Set());
    columns.get(r.table_name)!.add(r.column_name);
  }

  await db.transaction(async (tx) => {
    if (bundle.tables.leads?.length === 0) {
      const existing = await tx.query(
        "SELECT id FROM public.leads WHERE org_id = $1 AND is_demo IS NOT TRUE LIMIT 1",
        [localOrg],
      );
      if (existing.rows.length > 0) {
        throw new Error(
          "An empty export cannot replace a workspace with real leads. Nothing was replaced.",
        );
      }
    }
    // Replace the current workspace children-first only after validation.
    for (const t of [...IMPORT_TABLES].reverse()) {
      if (KEEP_IF_ABSENT.has(t) && !bundle.tables[t]) continue;
      await tx.query(`DELETE FROM public."${t}" WHERE org_id = $1`, [localOrg]);
    }

    for (const t of IMPORT_TABLES) {
      const rows = bundle.tables[t] ?? [];
      const cols = columns.get(t);
      if (!cols || rows.length === 0) {
        counts[t] = 0;
        continue;
      }
      const mapped: Record<string, unknown>[] = [];
      for (const row of rows) {
        if (sourceOrg && row.org_id && row.org_id !== sourceOrg) {
          skipped[t] = (skipped[t] ?? 0) + 1;
          continue;
        }
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) {
          if (!cols.has(k)) continue;
          out[k] = k === "org_id" ? localOrg : USER_COLUMNS.has(k) && v ? LOCAL_USER_ID : v;
        }
        if (cols.has("org_id")) out.org_id = localOrg;
        mapped.push(out);
      }
      // Insert rows grouped by which columns they carry, so a column a row
      // leaves out gets the table's default rather than NULL.
      const groups = new Map<string, Record<string, unknown>[]>();
      for (const r of mapped) {
        const sig = Object.keys(r).sort().join(",");
        if (!groups.has(sig)) groups.set(sig, []);
        groups.get(sig)!.push(r);
      }
      let inserted = 0;
      for (const [sig, group] of groups) {
        const colList = sig
          .split(",")
          .map((c) => `"${c}"`)
          .join(", ");
        for (let i = 0; i < group.length; i += 500) {
          // jsonb_populate_recordset casts each JSON value to the column's type.
          const res = await tx.query(
            `INSERT INTO public."${t}" (${colList})
             SELECT ${colList} FROM jsonb_populate_recordset(NULL::public."${t}", $1::jsonb) AS r
             ON CONFLICT DO NOTHING`,
            [JSON.stringify(group.slice(i, i + 500))],
          );
          inserted += res.affectedRows ?? 0;
        }
      }
      counts[t] = inserted;
      if (inserted < mapped.length) skipped[t] = (skipped[t] ?? 0) + (mapped.length - inserted);
    }

    if (bundle.organization?.name) {
      await tx.query("UPDATE public.organizations SET name = $1 WHERE id = $2", [
        bundle.organization.name.slice(0, 200),
        localOrg,
      ]);
    }
  });

  return { organization: bundle.organization?.name ?? null, counts, skipped };
}

/** Export this install's workspace in the same format (backup, or moving computers). */
export async function exportBundle(): Promise<ImportBundle> {
  const { db } = await getDb();
  const org = await db.query<{ id: string; name: string }>(
    `SELECT o.id, o.name FROM public.organizations o
     JOIN public.organization_members m ON m.org_id = o.id
     WHERE m.user_id = $1 ORDER BY m.created_at LIMIT 1`,
    [LOCAL_USER_ID],
  );
  const o = org.rows[0];
  if (!o) throw new Error("No workspace to export.");
  const tables: ImportBundle["tables"] = {};
  for (const t of IMPORT_TABLES) {
    const res = await db.query<{ j: Record<string, unknown>[] | null }>(
      `SELECT json_agg(r) AS j FROM public."${t}" r WHERE org_id = $1`,
      [o.id],
    );
    tables[t] = res.rows[0]?.j ?? [];
  }
  return {
    format: "highgrow-export",
    version: 1,
    exported_at: new Date().toISOString(),
    organization: { id: o.id, name: o.name },
    tables,
  };
}
