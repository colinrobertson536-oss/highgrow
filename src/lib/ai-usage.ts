// Pure helpers for AI usage instrumentation and draft reuse. No I/O here so
// the rules (cache-key isolation, token parsing) are unit-testable.

export type AiUsage = {
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
};

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

/**
 * Reads provider-reported token counts from a gateway response. Supports both
 * chat-completions (`prompt_tokens`) and responses (`input_tokens`) shapes.
 * Anything the provider didn't report stays null — never zero, never estimated.
 */
export function extractUsage(json: unknown): AiUsage {
  const u = (json as { usage?: Record<string, unknown> } | null)?.usage;
  if (!u || typeof u !== "object")
    return { input_tokens: null, output_tokens: null, total_tokens: null };
  return {
    input_tokens: num(u.input_tokens) ?? num(u.prompt_tokens),
    output_tokens: num(u.output_tokens) ?? num(u.completion_tokens),
    total_tokens: num(u.total_tokens),
  };
}

export type DraftCacheParts = {
  feature: string;
  orgId: string;
  userId: string;
  leadId: string | null;
  /** Every input that shapes the output (names, notes, days silent…). */
  context: unknown;
  style: string | null;
  model: string;
  promptVersion: string;
};

// Stable JSON: sorted object keys so equal inputs always hash the same.
function stable(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .filter((k) => o[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
    .join(",")}}`;
}

/** Canonical string a cache key is hashed from. Tenant + user are always part of it. */
export function draftCacheMaterial(p: DraftCacheParts): string {
  return stable({
    f: p.feature,
    o: p.orgId,
    u: p.userId,
    l: p.leadId,
    c: p.context,
    s: p.style,
    m: p.model,
    v: p.promptVersion,
  });
}

export async function draftCacheKey(p: DraftCacheParts): Promise<string> {
  const bytes = new TextEncoder().encode(draftCacheMaterial(p));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
