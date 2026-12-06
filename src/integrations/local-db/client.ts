/**
 * Local stand-in for the Supabase JS client.
 *
 * The app was written against `@supabase/supabase-js`. The desktop build stores
 * everything in an embedded Postgres (PGlite), so this module implements the
 * subset of the Supabase query-builder API the app uses and hands each finished
 * query to an executor:
 *   - on the server, the executor runs SQL directly (src/server/db/execute.server.ts)
 *   - in the browser, it POSTs the query to /api/local-db
 *
 * The object is typed as `SupabaseClient<Database>` so existing call sites keep
 * their types. Only `import type` is used from supabase-js.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { LOCAL_SESSION, LOCAL_USER } from "./local-user";

export type FilterOp =
  "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "like" | "ilike" | "is" | "in" | "cs" | "cd" | "ov";

export type FilterNode =
  | { kind: "op"; column: string; op: FilterOp; value: unknown; negate?: boolean }
  /** PostgREST logic string, e.g. "email.is.null,email.eq." — parsed on the server. */
  | { kind: "or"; expr: string };

export type QuerySpec = {
  table: string;
  action: "select" | "insert" | "update" | "upsert" | "delete" | "rpc";
  columns?: string;
  returning?: boolean;
  values?: Record<string, unknown> | Record<string, unknown>[];
  args?: Record<string, unknown>;
  onConflict?: string;
  ignoreDuplicates?: boolean;
  filters: FilterNode[];
  order: { column: string; ascending: boolean; nullsFirst?: boolean }[];
  limit?: number;
  offset?: number;
  count?: "exact" | "planned" | "estimated";
  head?: boolean;
  single?: "single" | "maybe";
};

export type LocalError = {
  message: string;
  code: string;
  details: string | null;
  hint: string | null;
};

export type QueryResult = {
  data: unknown;
  error: LocalError | null;
  count: number | null;
  status: number;
  statusText: string;
};

export type QueryExecutor = (spec: QuerySpec) => Promise<QueryResult>;

export type StorageDriver = {
  upload: (bucket: string, path: string, file: Blob | ArrayBuffer | Uint8Array) => Promise<void>;
  remove: (bucket: string, paths: string[]) => Promise<void>;
};

const FILTER_OPS: Record<string, FilterOp> = {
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
  contains: "cs",
  containedBy: "cd",
  overlaps: "ov",
};

function errorResult(message: string, code = "LOCAL"): QueryResult {
  return {
    data: null,
    error: { message, code, details: null, hint: null },
    count: null,
    status: 400,
    statusText: "Bad Request",
  };
}

class LocalQueryBuilder implements PromiseLike<QueryResult> {
  private spec: QuerySpec;
  private shouldThrow = false;

  constructor(
    table: string,
    private readonly execute: QueryExecutor,
  ) {
    this.spec = { table, action: "select", filters: [], order: [] };
  }

  // ---- actions -------------------------------------------------------------
  select(columns = "*", opts?: { count?: QuerySpec["count"]; head?: boolean }) {
    if (this.spec.action === "select") {
      this.spec.columns = columns;
    } else {
      this.spec.returning = true;
      this.spec.columns = columns;
    }
    if (opts?.count) this.spec.count = opts.count;
    if (opts?.head) this.spec.head = true;
    return this;
  }
  insert(values: QuerySpec["values"], opts?: { count?: QuerySpec["count"] }) {
    this.spec.action = "insert";
    this.spec.values = values;
    if (opts?.count) this.spec.count = opts.count;
    return this;
  }
  upsert(
    values: QuerySpec["values"],
    opts?: { onConflict?: string; ignoreDuplicates?: boolean; count?: QuerySpec["count"] },
  ) {
    this.spec.action = "upsert";
    this.spec.values = values;
    this.spec.onConflict = opts?.onConflict;
    this.spec.ignoreDuplicates = opts?.ignoreDuplicates;
    if (opts?.count) this.spec.count = opts.count;
    return this;
  }
  update(values: Record<string, unknown>, opts?: { count?: QuerySpec["count"] }) {
    this.spec.action = "update";
    this.spec.values = values;
    if (opts?.count) this.spec.count = opts.count;
    return this;
  }
  delete(opts?: { count?: QuerySpec["count"] }) {
    this.spec.action = "delete";
    if (opts?.count) this.spec.count = opts.count;
    return this;
  }

  // ---- filters -------------------------------------------------------------
  private add(column: string, op: FilterOp, value: unknown, negate = false) {
    this.spec.filters.push({ kind: "op", column, op, value, negate });
    return this;
  }
  eq(column: string, value: unknown) {
    return this.add(column, "eq", value);
  }
  neq(column: string, value: unknown) {
    return this.add(column, "neq", value);
  }
  gt(column: string, value: unknown) {
    return this.add(column, "gt", value);
  }
  gte(column: string, value: unknown) {
    return this.add(column, "gte", value);
  }
  lt(column: string, value: unknown) {
    return this.add(column, "lt", value);
  }
  lte(column: string, value: unknown) {
    return this.add(column, "lte", value);
  }
  like(column: string, pattern: string) {
    return this.add(column, "like", pattern);
  }
  ilike(column: string, pattern: string) {
    return this.add(column, "ilike", pattern);
  }
  is(column: string, value: null | boolean) {
    return this.add(column, "is", value);
  }
  in(column: string, values: readonly unknown[]) {
    return this.add(column, "in", [...values]);
  }
  contains(column: string, value: unknown) {
    return this.add(column, "cs", value);
  }
  containedBy(column: string, value: unknown) {
    return this.add(column, "cd", value);
  }
  overlaps(column: string, value: unknown) {
    return this.add(column, "ov", value);
  }
  match(query: Record<string, unknown>) {
    for (const [k, v] of Object.entries(query)) this.add(k, "eq", v);
    return this;
  }
  not(column: string, operator: string, value: unknown) {
    const op = FILTER_OPS[operator];
    if (!op) throw new Error(`Unsupported filter operator in not(): ${operator}`);
    return this.add(column, op, value, true);
  }
  filter(column: string, operator: string, value: unknown) {
    const negate = operator.startsWith("not.");
    const op = FILTER_OPS[negate ? operator.slice(4) : operator];
    if (!op) throw new Error(`Unsupported filter operator: ${operator}`);
    return this.add(column, op, value, negate);
  }
  or(expr: string, opts?: { foreignTable?: string; referencedTable?: string }) {
    if (opts?.foreignTable || opts?.referencedTable) {
      throw new Error("or() on a referenced table is not supported by the local database");
    }
    this.spec.filters.push({ kind: "or", expr });
    return this;
  }

  // ---- modifiers -----------------------------------------------------------
  order(
    column: string,
    opts?: {
      ascending?: boolean;
      nullsFirst?: boolean;
      foreignTable?: string;
      referencedTable?: string;
    },
  ) {
    if (opts?.foreignTable || opts?.referencedTable) return this; // not used for local sorting
    this.spec.order.push({
      column,
      ascending: opts?.ascending ?? true,
      nullsFirst: opts?.nullsFirst,
    });
    return this;
  }
  limit(count: number) {
    this.spec.limit = count;
    return this;
  }
  range(from: number, to: number) {
    this.spec.offset = from;
    this.spec.limit = to - from + 1;
    return this;
  }
  single() {
    this.spec.single = "single";
    return this;
  }
  maybeSingle() {
    this.spec.single = "maybe";
    return this;
  }
  throwOnError() {
    this.shouldThrow = true;
    return this;
  }
  abortSignal(_signal: AbortSignal) {
    return this;
  }
  returns() {
    return this;
  }
  overrideTypes() {
    return this;
  }

  then<R1 = QueryResult, R2 = never>(
    onfulfilled?: ((value: QueryResult) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    const run = async () => {
      let result: QueryResult;
      try {
        result = await this.execute(this.spec);
      } catch (e) {
        result = errorResult(e instanceof Error ? e.message : String(e), "FETCH_ERROR");
      }
      if (this.shouldThrow && result.error) throw new Error(result.error.message);
      return result;
    };
    return run().then(onfulfilled, onrejected);
  }
}

function createAuth() {
  const session = LOCAL_SESSION;
  const user = LOCAL_USER;
  const ok = <T>(data: T) => Promise.resolve({ data, error: null });
  return {
    getSession: () => ok({ session }),
    getUser: () => ok({ user }),
    getClaims: () => ok({ claims: { sub: user.id, email: user.email, role: "authenticated" } }),
    refreshSession: () => ok({ session, user }),
    signInWithPassword: () => ok({ session, user }),
    signOut: () => Promise.resolve({ error: null }),
    setSession: () => ok({ session, user }),
    onAuthStateChange(cb: (event: string, s: typeof session | null) => void) {
      queueMicrotask(() => cb("INITIAL_SESSION", session));
      return { data: { subscription: { unsubscribe() {} } } };
    },
    admin: {
      listUsers: () => ok({ users: [user] }),
      getUserById: () => ok({ user }),
      createUser: () => ok({ user }),
      updateUserById: () => ok({ user }),
    },
  };
}

function createStorage(driver?: StorageDriver) {
  return {
    from(bucket: string) {
      return {
        async upload(path: string, file: Blob | ArrayBuffer | Uint8Array) {
          if (!driver) return { data: null, error: { message: "Storage unavailable here" } };
          try {
            await driver.upload(bucket, path, file);
            return { data: { path, fullPath: `${bucket}/${path}` }, error: null };
          } catch (e) {
            return { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
          }
        },
        async remove(paths: string[]) {
          if (!driver) return { data: null, error: { message: "Storage unavailable here" } };
          try {
            await driver.remove(bucket, paths);
            return { data: paths.map((name) => ({ name })), error: null };
          } catch (e) {
            return { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
          }
        },
        async createSignedUrl(path: string, _expiresIn: number) {
          const signedUrl = localFileUrl(bucket, path);
          return { data: { signedUrl }, error: null };
        },
        getPublicUrl(path: string) {
          return { data: { publicUrl: localFileUrl(bucket, path) } };
        },
      };
    },
  };
}

export function localFileUrl(bucket: string, path: string) {
  const qs = new URLSearchParams({ bucket, path });
  return `/api/local-storage?${qs.toString()}`;
}

export function createLocalClient(
  execute: QueryExecutor,
  storage?: StorageDriver,
): SupabaseClient<Database> {
  const client = {
    from: (table: string) => new LocalQueryBuilder(table, execute),
    schema: () => client,
    rpc: (fn: string, args?: Record<string, unknown>) =>
      execute({ table: fn, action: "rpc", args: args ?? {}, filters: [], order: [] }),
    auth: createAuth(),
    storage: createStorage(storage),
    channel: () => ({
      on() {
        return this;
      },
      subscribe() {
        return this;
      },
      unsubscribe() {},
    }),
    removeChannel: async () => "ok",
  };
  return client as unknown as SupabaseClient<Database>;
}
