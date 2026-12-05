// Server-only wrapper around the Lovable AI Gateway: records per-feature usage
// in the org-scoped activity log and reuses identical drafts for the same
// org + user + lead + context + style + model + prompt version.
import type { SupabaseClient } from "@supabase/supabase-js";
import { draftCacheKey, extractUsage, type DraftCacheParts } from "@/lib/ai-usage";

type Endpoint = "chat" | "responses";
const URLS: Record<Endpoint, string> = {
  chat: "https://ai.gateway.lovable.dev/v1/chat/completions",
  responses: "https://ai.gateway.lovable.dev/v1/responses",
};

export type AiCallOptions = {
  supabase: SupabaseClient;
  feature: string;
  endpoint: Endpoint;
  model: string;
  promptVersion: string;
  /** Request body minus `model`. */
  body: Record<string, unknown>;
  /** When org is known, usage is logged; when cache is set, drafts are reused. */
  orgId?: string | null;
  userId: string;
  leadId?: string | null;
  cache?: { context: unknown; style: string | null } | null;
  regenerate?: boolean;
};

export async function callAi(opts: AiCallOptions, parse: (json: unknown) => unknown) {
  // Use the authenticated client's RLS before reading reusable output or spending
  // credits. Never trust a caller-supplied workspace/lead pair for attribution.
  let orgId = opts.orgId ?? null;
  if (opts.leadId) {
    const { data: lead, error } = await opts.supabase
      .from("leads")
      .select("id, org_id")
      .eq("id", opts.leadId)
      .is("deleted_at", null)
      .maybeSingle();
    if (error || !lead?.org_id || (orgId && lead.org_id !== orgId)) {
      throw new Error(
        "That lead is not available in the selected workspace. No AI request was made.",
      );
    }
    orgId = lead.org_id;
  } else if (orgId) {
    const { data: org, error } = await opts.supabase
      .from("organizations")
      .select("id")
      .eq("id", orgId)
      .maybeSingle();
    if (error || !org) {
      throw new Error("Workspace access could not be verified. No AI request was made.");
    }
  }
  const key = process.env.LOVABLE_API_KEY;
  if (!key) throw new Error("AI is not configured on this project.");

  const canCache = !!opts.cache && !!orgId;
  let cacheKey: string | null = null;
  if (canCache) {
    const parts: DraftCacheParts = {
      feature: opts.feature,
      orgId: orgId!,
      userId: opts.userId,
      leadId: opts.leadId ?? null,
      context: opts.cache!.context,
      style: opts.cache!.style,
      model: opts.model,
      promptVersion: opts.promptVersion,
    };
    cacheKey = await draftCacheKey(parts);
    if (!opts.regenerate) {
      // Filters on org + actor as well as the key: belt and braces with RLS.
      const { data: hit } = await opts.supabase
        .from("activity_logs")
        .select("metadata")
        .eq("org_id", orgId!)
        .eq("actor_id", opts.userId)
        .eq("action", "ai_usage")
        .eq("metadata->>cache_key", cacheKey)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const out = (hit?.metadata as { output?: unknown } | null)?.output;
      if (out) {
        // Measurable reuse: a hit is logged without token counts (no provider
        // call happened) and without cache_key/output, so it is never itself
        // read back as a cache entry.
        await opts.supabase
          .from("activity_logs")
          .insert({
            org_id: orgId!,
            actor_id: opts.userId,
            lead_id: opts.leadId ?? null,
            action: "ai_usage",
            detail: opts.feature,
            metadata: {
              feature: opts.feature,
              model: opts.model,
              prompt_version: opts.promptVersion,
              cache_hit: true,
              reused_key: cacheKey,
            },
          })
          .then(
            () => undefined,
            () => undefined,
          );
        return { output: out, cached: true as const };
      }
    }
  }

  const started = Date.now();
  const resp = await fetch(URLS[opts.endpoint], {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: opts.model, ...opts.body }),
  });
  if (!resp.ok) {
    if (resp.status === 429) throw new Error("Rate limit hit — try again in a moment.");
    if (resp.status === 402) throw new Error("AI credits exhausted for this workspace.");
    const text = await resp.text().catch(() => "");
    throw new Error(`AI request failed: ${resp.status} ${text.slice(0, 160)}`);
  }
  const json = await resp.json();
  const output = parse(json);

  if (orgId) {
    // Best-effort: instrumentation must never break a draft.
    await opts.supabase
      .from("activity_logs")
      .insert({
        org_id: orgId,
        actor_id: opts.userId,
        lead_id: opts.leadId ?? null,
        action: "ai_usage",
        detail: opts.feature,
        metadata: {
          feature: opts.feature,
          model: opts.model,
          prompt_version: opts.promptVersion,
          ...extractUsage(json),
          duration_ms: Date.now() - started,
          regenerated: !!opts.regenerate,
          cache_hit: false,
          ...(cacheKey ? { cache_key: cacheKey, output } : {}),
        } as never,
      })
      .then(
        () => undefined,
        () => undefined,
      );
  }
  return { output, cached: false as const };
}
