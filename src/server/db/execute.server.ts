/**
 * Turns a QuerySpec from the local client into SQL and runs it on PGlite. SERVER-ONLY.
 *
 * It follows PostgREST's behaviour closely enough for the app: JSON results with
 * ISO timestamps (json_agg), single()/maybeSingle() errors with code PGRST116,
 * missing-column errors, and PostgREST filter strings in or()/not()/filter().
 * Every identifier is checked against the live schema and quoted; every value is
 * a bound parameter.
 */
import type {
  FilterNode,
  FilterOp,
  LocalError,
  QueryResult,
  QuerySpec,
} from "@/integrations/local-db/client";
import { getDb, type ColumnInfo, type Schema } from "./pglite.server";

class QueryError extends Error {
  constructor(
    message: string,
    public code: string,
    public status = 400,
    public details: string | null = null,
  ) {
    super(message);
  }
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const JSON_KEY = /^[A-Za-z0-9_\- ]+$/;

function q(ident: string) {
  return `"${ident.replace(/"/g, '""')}"`;
}

/** Postgres array literal, e.g. {"a","b"} */
function pgArray(values: unknown[]): string {
  const items = values.map((v) => {
    if (v === null || v === undefined) return "NULL";
    if (Array.isArray(v)) return pgArray(v);
    const s = typeof v === "object" ? JSON.stringify(v) : String(v);
    return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  });
  return `{${items.join(",")}}`;
}

function serialize(value: unknown, col: ColumnInfo | undefined, raw = false): string | null {
  if (value === null || value === undefined) return null;
  if (raw && typeof value === "string") return value;
  if (col?.isJson) return JSON.stringify(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return pgArray(value);
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

class Sql {
  params: (string | null)[] = [];
  aliasCounter = 0;
  constructor(public schema: Schema) {}

  param(value: unknown, col: ColumnInfo | undefined, raw = false): string {
    const s = serialize(value, col, raw);
    if (s === null) return "NULL";
    this.params.push(s);
    const type = col?.type ?? "text";
    return `($${this.params.length}::text)::${type}`;
  }

  nextAlias(prefix: string) {
    this.aliasCounter += 1;
    return `_${prefix}${this.aliasCounter}`;
  }

  tableColumns(table: string): Map<string, ColumnInfo> {
    const cols = this.schema.columns.get(table);
    if (!cols) {
      throw new QueryError(
        `Could not find the table 'public.${table}' in the schema cache`,
        "PGRST205",
        404,
      );
    }
    return cols;
  }

  /** Resolve `col`, `col->key` or `col->>key` to SQL plus the info used to cast values. */
  column(
    table: string,
    alias: string,
    ref: string,
  ): { sql: string; info: ColumnInfo; name: string } {
    const m = ref.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)((?:->>?[A-Za-z0-9_\- ]+)*)$/);
    if (!m) throw new QueryError(`Unsupported column reference: ${ref}`, "PGRST100");
    const [, base, path] = m;
    const info = this.tableColumns(table).get(base);
    if (!info) {
      throw new QueryError(`column ${table}.${base} does not exist`, "42703");
    }
    if (!path) return { sql: `${alias}.${q(base)}`, info, name: base };
    let sql = `${alias}.${q(base)}`;
    let last = base;
    let asText = false;
    for (const part of path.match(/->>?[^->]+/g) ?? []) {
      asText = part.startsWith("->>");
      const key = part.slice(asText ? 3 : 2);
      if (!JSON_KEY.test(key)) throw new QueryError(`Unsupported JSON key: ${key}`, "PGRST100");
      sql += `${asText ? "->>" : "->"}'${key.replace(/'/g, "''")}'`;
      last = key;
    }
    const pathInfo: ColumnInfo = asText
      ? { type: "text", isArray: false, isJson: false }
      : { type: "jsonb", isArray: false, isJson: true };
    return { sql, info: pathInfo, name: last };
  }
}

// ---------------------------------------------------------------------------
// Filters

function parseList(value: string): string[] {
  const inner = value.trim().replace(/^\(/, "").replace(/\)$/, "");
  if (!inner) return [];
  return splitTopLevel(inner).map(unquote);
}

function unquote(s: string): string {
  const t = s.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    return t.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  return t;
}

function splitTopLevel(input: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let inQuote = false;
  let cur = "";
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '"' && input[i - 1] !== "\\") inQuote = !inQuote;
    if (!inQuote) {
      if (ch === "(" || ch === "{" || ch === "[") depth++;
      if (ch === ")" || ch === "}" || ch === "]") depth--;
      if (ch === "," && depth === 0) {
        out.push(cur);
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim() !== "") out.push(cur);
  return out.map((s) => s.trim());
}

const OPS: Record<string, FilterOp> = {
  eq: "eq",
  neq: "neq",
  gt: "gt",
  gte: "gte",
  lt: "lt",
  lte: "lte",
  like: "like",
  ilike: "ilike",
  is: "is",
  in: "in",
  cs: "cs",
  cd: "cd",
  ov: "ov",
};

function opSql(
  sql: Sql,
  table: string,
  alias: string,
  column: string,
  op: FilterOp,
  value: unknown,
  negate: boolean,
  fromString: boolean,
): string {
  const col = sql.column(table, alias, column);
  let clause: string;
  switch (op) {
    case "is": {
      const v = typeof value === "string" ? value.toLowerCase() : value;
      if (v === null || v === "null") clause = `${col.sql} IS NULL`;
      else if (v === true || v === "true") clause = `${col.sql} IS TRUE`;
      else if (v === false || v === "false") clause = `${col.sql} IS FALSE`;
      else throw new QueryError(`Unsupported is() value: ${String(value)}`, "PGRST100");
      break;
    }
    case "in": {
      const list = typeof value === "string" ? parseList(value) : (value as unknown[]);
      if (!Array.isArray(list)) throw new QueryError("in() needs a list", "PGRST100");
      clause = list.length
        ? `${col.sql} IN (${list.map((v) => sql.param(v, col.info)).join(", ")})`
        : "FALSE";
      break;
    }
    case "like":
    case "ilike": {
      const pattern = fromString ? String(value).replace(/\*/g, "%") : String(value);
      clause = `(${col.sql})::text ${op === "like" ? "LIKE" : "ILIKE"} ${sql.param(pattern, undefined)}`;
      break;
    }
    case "cs":
    case "cd":
    case "ov": {
      const sym = op === "cs" ? "@>" : op === "cd" ? "<@" : "&&";
      clause = `${col.sql} ${sym} ${sql.param(value, col.info, typeof value === "string")}`;
      break;
    }
    default: {
      if (op === "eq" && (value === null || value === undefined)) {
        clause = `${col.sql} IS NULL`;
        break;
      }
      const sym = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" }[op];
      clause = `${col.sql} ${sym} ${sql.param(value, col.info)}`;
    }
  }
  return negate ? `NOT (${clause})` : clause;
}

/** PostgREST logic tree: "a.eq.1,b.is.null,and(c.gt.1,d.lt.2)" joined with `joiner`. */
function logicSql(
  sql: Sql,
  table: string,
  alias: string,
  expr: string,
  joiner: "OR" | "AND",
): string {
  const parts = splitTopLevel(expr).map((item) => {
    const group = item.match(/^(not\.)?(and|or)\((.*)\)$/s);
    if (group) {
      const inner = logicSql(sql, table, alias, group[3], group[2] === "and" ? "AND" : "OR");
      return group[1] ? `NOT (${inner})` : `(${inner})`;
    }
    const firstDot = item.indexOf(".");
    if (firstDot < 0) throw new QueryError(`Bad filter: ${item}`, "PGRST100");
    const column = item.slice(0, firstDot);
    let rest = item.slice(firstDot + 1);
    let negate = false;
    if (rest.startsWith("not.")) {
      negate = true;
      rest = rest.slice(4);
    }
    const dot = rest.indexOf(".");
    const opName = dot < 0 ? rest : rest.slice(0, dot);
    const raw = dot < 0 ? "" : rest.slice(dot + 1);
    const op = OPS[opName];
    if (!op) throw new QueryError(`Unsupported filter operator: ${opName}`, "PGRST100");
    const value = op === "in" ? raw : unquote(raw);
    return opSql(sql, table, alias, column, op, value, negate, true);
  });
  if (!parts.length) return joiner === "OR" ? "FALSE" : "TRUE";
  return parts.join(` ${joiner} `);
}

function whereSql(sql: Sql, table: string, alias: string, filters: FilterNode[]): string {
  const clauses = filters.map((f) =>
    f.kind === "or"
      ? `(${logicSql(sql, table, alias, f.expr, "OR")})`
      : opSql(
          sql,
          table,
          alias,
          f.column,
          f.op,
          f.value,
          !!f.negate,
          typeof f.value === "string" && (f.op === "in" || f.op === "is"),
        ),
  );
  return clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
}

// ---------------------------------------------------------------------------
// Select projection (columns, aliases, JSON paths and embedded relations)

function projection(sql: Sql, table: string, alias: string, columns: string | undefined): string {
  const items = splitTopLevel((columns ?? "*").replace(/\s+/g, " ").trim() || "*");
  const out: string[] = [];
  for (const rawItem of items) {
    let item = rawItem.trim();
    if (!item) continue;
    if (item === "*") {
      out.push(`${alias}.*`);
      continue;
    }
    let outName: string | undefined;
    const aliasMatch = item.match(/^([A-Za-z_][A-Za-z0-9_]*):(?!:)(.+)$/s);
    if (aliasMatch) {
      outName = aliasMatch[1];
      item = aliasMatch[2].trim();
    }
    const embed = item.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:!([A-Za-z_][A-Za-z0-9_]*))?\((.*)\)$/s);
    if (embed) {
      const [, rel, hint, inner] = embed;
      out.push(`${embedSql(sql, table, alias, rel, hint, inner)} AS ${q(outName ?? rel)}`);
      continue;
    }
    let cast: string | undefined;
    const castMatch = item.match(/^(.+?)::([A-Za-z_][A-Za-z0-9_ ]*)$/);
    if (castMatch) {
      item = castMatch[1];
      cast = castMatch[2].trim();
      if (!IDENT.test(cast.replace(/ /g, "_")))
        throw new QueryError(`Bad cast: ${cast}`, "PGRST100");
    }
    const col = sql.column(table, alias, item);
    const expr = cast ? `(${col.sql})::${cast}` : col.sql;
    out.push(`${expr} AS ${q(outName ?? col.name)}`);
  }
  return out.length ? out.join(", ") : `${alias}.*`;
}

function embedSql(
  sql: Sql,
  table: string,
  alias: string,
  rel: string,
  hint: string | undefined,
  inner: string,
): string {
  sql.tableColumns(rel);
  const useHint = hint && hint !== "inner" && hint !== "left" ? hint : undefined;
  const r = sql.nextAlias("r");
  const e = sql.nextAlias("e");
  const toOne = sql.schema.foreignKeys.find(
    (fk) => fk.table === table && fk.refTable === rel && (!useHint || fk.column === useHint),
  );
  if (toOne) {
    return `(SELECT row_to_json(${e}) FROM (SELECT ${projection(sql, rel, r, inner)} FROM public.${q(rel)} ${r} WHERE ${r}.${q(toOne.refColumn)} = ${alias}.${q(toOne.column)} LIMIT 1) ${e})`;
  }
  const toMany = sql.schema.foreignKeys.find(
    (fk) => fk.table === rel && fk.refTable === table && (!useHint || fk.column === useHint),
  );
  if (toMany) {
    return `COALESCE((SELECT json_agg(${e}) FROM (SELECT ${projection(sql, rel, r, inner)} FROM public.${q(rel)} ${r} WHERE ${r}.${q(toMany.column)} = ${alias}.${q(toMany.refColumn)}) ${e}), '[]'::json)`;
  }
  throw new QueryError(
    `Could not find a relationship between '${table}' and '${rel}' in the schema cache`,
    "PGRST200",
  );
}

function orderSql(sql: Sql, table: string, alias: string, order: QuerySpec["order"]): string {
  if (!order.length) return "";
  const parts = order.map((o) => {
    const col = sql.column(table, alias, o.column);
    const nulls = o.nullsFirst === undefined ? "" : o.nullsFirst ? " NULLS FIRST" : " NULLS LAST";
    return `${col.sql} ${o.ascending ? "ASC" : "DESC"}${nulls}`;
  });
  return `ORDER BY ${parts.join(", ")}`;
}

function pagingSql(spec: QuerySpec): string {
  let s = "";
  if (spec.limit !== undefined) s += ` LIMIT ${Math.max(0, Math.floor(Number(spec.limit)))}`;
  if (spec.offset !== undefined) s += ` OFFSET ${Math.max(0, Math.floor(Number(spec.offset)))}`;
  return s;
}

// ---------------------------------------------------------------------------
// Mutations

function rowsOf(values: QuerySpec["values"]): Record<string, unknown>[] {
  if (values === undefined || values === null) return [];
  return Array.isArray(values) ? values : [values];
}

function checkColumns(sql: Sql, table: string, keys: Iterable<string>) {
  const cols = sql.tableColumns(table);
  for (const k of keys) {
    if (!cols.has(k)) {
      throw new QueryError(
        `Could not find the '${k}' column of '${table}' in the schema cache`,
        "PGRST204",
      );
    }
  }
}

function insertSql(sql: Sql, spec: QuerySpec): string | null {
  const rows = rowsOf(spec.values);
  if (!rows.length) return null;
  const keys: string[] = [];
  for (const row of rows) {
    for (const [k, v] of Object.entries(row))
      if (v !== undefined && !keys.includes(k)) keys.push(k);
  }
  checkColumns(sql, spec.table, keys);
  const cols = sql.tableColumns(spec.table);
  const valuesSql = rows
    .map(
      (row) =>
        `(${keys
          .map((k) => (row[k] === undefined ? "DEFAULT" : sql.param(row[k], cols.get(k))))
          .join(", ")})`,
    )
    .join(", ");
  let conflict = "";
  if (spec.action === "upsert") {
    const target = spec.onConflict
      ? spec.onConflict.split(",").map((s) => s.trim())
      : (sql.schema.primaryKeys.get(spec.table) ?? []);
    checkColumns(sql, spec.table, target);
    const updatable = keys.filter((k) => !target.includes(k));
    if (spec.ignoreDuplicates || !updatable.length) {
      conflict = target.length
        ? ` ON CONFLICT (${target.map(q).join(", ")}) DO NOTHING`
        : " ON CONFLICT DO NOTHING";
    } else {
      conflict = ` ON CONFLICT (${target.map(q).join(", ")}) DO UPDATE SET ${updatable
        .map((k) => `${q(k)} = EXCLUDED.${q(k)}`)
        .join(", ")}`;
    }
  }
  const colList = keys.length ? `(${keys.map(q).join(", ")})` : "";
  const body = keys.length ? `VALUES ${valuesSql}` : "DEFAULT VALUES";
  return `INSERT INTO public.${q(spec.table)} AS _t ${colList} ${body}${conflict} RETURNING _t.*`;
}

function updateSql(sql: Sql, spec: QuerySpec): string {
  const values = (spec.values ?? {}) as Record<string, unknown>;
  const entries = Object.entries(values).filter(([, v]) => v !== undefined);
  if (!entries.length) throw new QueryError("Nothing to update", "PGRST100");
  checkColumns(
    sql,
    spec.table,
    entries.map(([k]) => k),
  );
  const cols = sql.tableColumns(spec.table);
  const sets = entries.map(([k, v]) => `${q(k)} = ${sql.param(v, cols.get(k))}`).join(", ");
  return `UPDATE public.${q(spec.table)} AS _t SET ${sets} ${whereSql(sql, spec.table, "_t", spec.filters)} RETURNING _t.*`;
}

function deleteSql(sql: Sql, spec: QuerySpec): string {
  sql.tableColumns(spec.table);
  return `DELETE FROM public.${q(spec.table)} AS _t ${whereSql(sql, spec.table, "_t", spec.filters)} RETURNING _t.*`;
}

// ---------------------------------------------------------------------------

function toLocalError(e: unknown): { error: LocalError; status: number } {
  if (e instanceof QueryError) {
    return {
      error: { message: e.message, code: e.code, details: e.details, hint: null },
      status: e.status,
    };
  }
  const err = e as { message?: string; code?: string; detail?: string; hint?: string };
  const code = err.code ?? "LOCAL";
  const status = code === "23505" ? 409 : code === "42501" ? 403 : 400;
  return {
    error: {
      message: err.message ?? String(e),
      code,
      details: err.detail ?? null,
      hint: err.hint ?? null,
    },
    status,
  };
}

function finish(
  spec: QuerySpec,
  rows: unknown[] | null,
  count: number | null,
  okStatus: number,
): QueryResult {
  let data: unknown = rows;
  if (spec.head) data = null;
  else if (spec.single && rows) {
    if (rows.length > 1 || (spec.single === "single" && rows.length === 0)) {
      return {
        data: null,
        error: {
          message: "JSON object requested, multiple (or no) rows returned",
          code: "PGRST116",
          details: `The result contains ${rows.length} rows`,
          hint: null,
        },
        count,
        status: 406,
        statusText: "Not Acceptable",
      };
    }
    data = rows[0] ?? null;
  }
  return {
    data,
    error: null,
    count,
    status: okStatus,
    statusText: okStatus === 201 ? "Created" : "OK",
  };
}

export async function executeQuery(spec: QuerySpec): Promise<QueryResult> {
  try {
    if (!spec || typeof spec.table !== "string" || !IDENT.test(spec.table)) {
      throw new QueryError("Invalid table name", "PGRST100");
    }
    spec.filters ??= [];
    spec.order ??= [];
    const { db, schema } = await getDb();
    const sql = new Sql(schema);

    if (spec.action === "rpc") {
      const fn = await db.query(
        "SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = $1",
        [spec.table],
      );
      if (!fn.rows.length) {
        throw new QueryError(
          `Could not find the function public.${spec.table} in the schema cache`,
          "PGRST202",
          404,
        );
      }
      const args = Object.entries(spec.args ?? {});
      for (const [k] of args)
        if (!IDENT.test(k)) throw new QueryError(`Bad argument name: ${k}`, "PGRST100");
      const argSql = args
        .map(([k, v]) => {
          const s = serialize(v, undefined);
          if (s === null) return `${q(k)} => NULL`;
          sql.params.push(s);
          return `${q(k)} => $${sql.params.length}`;
        })
        .join(", ");
      const res = await db.query<{ data: unknown }>(
        `SELECT to_jsonb(public.${q(spec.table)}(${argSql})) AS data`,
        sql.params,
      );
      return {
        data: res.rows[0]?.data ?? null,
        error: null,
        count: null,
        status: 200,
        statusText: "OK",
      };
    }

    if (spec.action === "select") {
      sql.tableColumns(spec.table);
      const where = whereSql(sql, spec.table, "_t", spec.filters);
      let count: number | null = null;
      if (spec.count) {
        const c = await db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM public.${q(spec.table)} _t ${where}`,
          sql.params,
        );
        count = c.rows[0]?.n ?? 0;
      }
      if (spec.head) return finish(spec, null, count, 200);
      const proj = projection(sql, spec.table, "_t", spec.columns);
      const text = `SELECT COALESCE(json_agg(_q), '[]'::json) AS data FROM (SELECT ${proj} FROM public.${q(spec.table)} _t ${where} ${orderSql(sql, spec.table, "_t", spec.order)}${pagingSql(spec)}) _q`;
      const res = await db.query<{ data: unknown[] }>(text, sql.params);
      return finish(spec, res.rows[0]?.data ?? [], count, 200);
    }

    let mutation: string | null;
    if (spec.action === "insert" || spec.action === "upsert") mutation = insertSql(sql, spec);
    else if (spec.action === "update") mutation = updateSql(sql, spec);
    else if (spec.action === "delete") mutation = deleteSql(sql, spec);
    else throw new QueryError(`Unsupported action: ${String(spec.action)}`, "PGRST100");

    const okStatus =
      spec.action === "insert" || spec.action === "upsert" ? 201 : spec.returning ? 200 : 204;
    if (!mutation) return finish(spec, spec.returning ? [] : null, spec.count ? 0 : null, okStatus);

    const proj = spec.returning ? projection(sql, spec.table, "_t", spec.columns) : "_t.*";
    const text = `WITH _w AS (${mutation}) SELECT COALESCE((SELECT json_agg(_q) FROM (SELECT ${proj} FROM _w _t ${orderSql(sql, spec.table, "_t", spec.order)}) _q), '[]'::json) AS data, (SELECT count(*)::int FROM _w) AS n`;
    const res = await db.query<{ data: unknown[]; n: number }>(text, sql.params);
    const rows = res.rows[0]?.data ?? [];
    const count = spec.count ? (res.rows[0]?.n ?? 0) : null;
    return finish(spec, spec.returning ? rows : null, count, okStatus);
  } catch (e) {
    const { error, status } = toLocalError(e);
    return { data: null, error, count: null, status, statusText: "Error" };
  }
}
