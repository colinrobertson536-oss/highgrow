/**
 * Embedded Postgres (PGlite) for the desktop app. SERVER-ONLY.
 *
 * Data lives in one folder per user (see dataDir()). On first open we create the
 * Supabase stand-ins (prelude), apply every file in supabase/migrations in order,
 * and create the single local user, whose database trigger seeds the workspace,
 * pipeline stages, templates and demo leads.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import prelude from "./supabase-prelude.sql?raw";
import { ADMIN_EMAIL, ADMIN_NAME } from "@/lib/admin-constants";
import { LOCAL_USER_ID } from "@/integrations/local-db/local-user";

const migrationFiles = import.meta.glob("../../../supabase/migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** Where Highgrow keeps its data. Override with HIGHGROW_DATA_DIR. */
export function dataDir(): string {
  if (process.env.HIGHGROW_DATA_DIR) return process.env.HIGHGROW_DATA_DIR;
  const home = os.homedir();
  if (process.platform === "win32") {
    return path.join(process.env.APPDATA ?? path.join(home, "AppData", "Roaming"), "Highgrow");
  }
  if (process.platform === "darwin") {
    return path.join(home, "Library", "Application Support", "Highgrow");
  }
  return path.join(process.env.XDG_DATA_HOME ?? path.join(home, ".local", "share"), "highgrow");
}

export type ColumnInfo = { type: string; isArray: boolean; isJson: boolean };
export type Schema = {
  columns: Map<string, Map<string, ColumnInfo>>;
  primaryKeys: Map<string, string[]>;
  /** Foreign keys: table.column -> referenced table.column */
  foreignKeys: { table: string; column: string; refTable: string; refColumn: string }[];
};

type DbState = { db: PGlite; schema: Schema };
let ready: Promise<DbState> | undefined;

export function getDb(): Promise<DbState> {
  if (!ready) {
    ready = open().catch((e) => {
      ready = undefined;
      throw e;
    });
  }
  return ready;
}

/** Flush and close the database (the desktop shell calls this on quit). */
export async function closeDb(): Promise<void> {
  const current = ready;
  ready = undefined;
  if (!current) return;
  try {
    const { db } = await current;
    await db.close();
  } catch {
    /* never opened, nothing to close */
  }
}
// The Electron main process imports the built server bundle, so it can't import
// this module directly; it reaches the close hook through globalThis.
(globalThis as { __highgrowCloseDb?: () => Promise<void> }).__highgrowCloseDb = closeDb;

async function open(): Promise<DbState> {
  const dir = process.env.HIGHGROW_IN_MEMORY ? undefined : path.join(dataDir(), "pgdata");
  if (dir) fs.mkdirSync(dir, { recursive: true });
  // Pass one options object: `new PGlite(undefined, opts)` silently drops opts.
  const db = new PGlite({ dataDir: dir, extensions: { pgcrypto, pg_trgm } });
  await db.exec("SET TimeZone = 'UTC';");
  await migrate(db);
  await ensureLocalUser(db);
  const schema = await loadSchema(db);
  return { db, schema };
}

async function migrate(db: PGlite) {
  await db.exec(prelude);
  await db.exec(
    `CREATE TABLE IF NOT EXISTS public._highgrow_migrations (
       name text PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     );`,
  );
  const done = new Set(
    (await db.query<{ name: string }>("SELECT name FROM public._highgrow_migrations")).rows.map(
      (r) => r.name,
    ),
  );
  const files = Object.keys(migrationFiles).sort();
  for (const file of files) {
    const name = file.split("/").pop()!;
    if (done.has(name)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(migrationFiles[file]);
      await tx.query("INSERT INTO public._highgrow_migrations (name) VALUES ($1)", [name]);
    });
  }
}

async function ensureLocalUser(db: PGlite) {
  const existing = await db.query("SELECT 1 FROM auth.users WHERE id = $1", [LOCAL_USER_ID]);
  if (existing.rows.length) return;
  await db.query(
    `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3::jsonb)`,
    [LOCAL_USER_ID, ADMIN_EMAIL, JSON.stringify({ full_name: ADMIN_NAME })],
  );
}

async function loadSchema(db: PGlite): Promise<Schema> {
  const cols = await db.query<{
    table_name: string;
    column_name: string;
    type: string;
    is_array: boolean;
  }>(
    `SELECT c.relname AS table_name, a.attname AS column_name,
            format_type(a.atttypid, a.atttypmod) AS type,
            t.typcategory = 'A' AS is_array
       FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_type t ON t.oid = a.atttypid
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
        AND c.relname <> '_highgrow_migrations'`,
  );
  const columns = new Map<string, Map<string, ColumnInfo>>();
  for (const r of cols.rows) {
    if (!columns.has(r.table_name)) columns.set(r.table_name, new Map());
    columns.get(r.table_name)!.set(r.column_name, {
      type: r.type,
      isArray: r.is_array,
      isJson: r.type === "jsonb" || r.type === "json",
    });
  }

  const pks = await db.query<{ table_name: string; cols: string[] }>(
    `SELECT c.relname AS table_name,
            array_agg(a.attname ORDER BY array_position(i.indkey::int2[], a.attnum)) AS cols
       FROM pg_index i
       JOIN pg_class c ON c.oid = i.indrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(i.indkey)
      WHERE i.indisprimary AND n.nspname = 'public'
      GROUP BY c.relname`,
  );
  const primaryKeys = new Map(pks.rows.map((r) => [r.table_name, r.cols]));

  const fks = await db.query<{
    table_name: string;
    column_name: string;
    ref_table: string;
    ref_column: string;
  }>(
    `SELECT cl.relname AS table_name, att.attname AS column_name,
            rcl.relname AS ref_table, ratt.attname AS ref_column
       FROM pg_constraint con
       JOIN pg_class cl ON cl.oid = con.conrelid
       JOIN pg_namespace n ON n.oid = cl.relnamespace
       JOIN pg_class rcl ON rcl.oid = con.confrelid
       JOIN pg_namespace rn ON rn.oid = rcl.relnamespace
       JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
       JOIN pg_attribute ratt ON ratt.attrelid = con.confrelid AND ratt.attnum = con.confkey[1]
      WHERE con.contype = 'f' AND n.nspname = 'public' AND rn.nspname = 'public'
        AND array_length(con.conkey, 1) = 1`,
  );
  const foreignKeys = fks.rows.map((r) => ({
    table: r.table_name,
    column: r.column_name,
    refTable: r.ref_table,
    refColumn: r.ref_column,
  }));

  return { columns, primaryKeys, foreignKeys };
}
