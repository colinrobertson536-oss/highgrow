import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isBlocked } from "@/lib/blocklist";
import {
  checkProfileLink,
  chooseProfile,
  DEFAULT_AFFILIATE_FLOOR,
  meetsFollowerFloor,
  type LinkCheck,
} from "@/lib/affiliate";
import {
  CREATOR_SHAPE,
  CREATOR_SYSTEM,
  dedupeCreators,
  normalizeAiRow,
  parseFollowers,
  type DiscoveredCreator,
} from "@/lib/social.functions";

const PROMPT_VERSION = "affiliate-find-v1";

async function liveStatus(url: string) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: { "User-Agent": "Mozilla/5.0 (compatible; HighgrowBot/1.0)" },
  });
  await res.body?.cancel();
  return { status: res.status };
}

const checkLink = (url: string) => checkProfileLink(url, liveStatus);

export type AffiliateCandidate = {
  name: string;
  platform: string | null;
  handle: string | null;
  profile_url: string;
  email: string | null;
  followers: number | null;
  description: string | null;
  link_check: Exclude<LinkCheck, "missing">;
};

function platformOf(url: string, fallback: string | null) {
  if (/tiktok\.com/i.test(url)) return "TikTok";
  if (/youtube\.com/i.test(url)) return "YouTube";
  if (/instagram\.com/i.test(url)) return "Instagram";
  if (/(twitter|x)\.com/i.test(url)) return "X";
  return fallback;
}

// Check every link the AI gave and keep the best one; null drops the person.
async function verify(c: DiscoveredCreator): Promise<AffiliateCandidate | null> {
  const urls = [...new Set([c.profile_url, ...Object.values(c.socials)])].filter(
    (u): u is string => !!u,
  );
  const links = await Promise.all(urls.map(async (url) => ({ url, check: await checkLink(url) })));
  const best = chooseProfile(links);
  if (!best || best.check === "missing") return null;
  return {
    name: c.name,
    platform: platformOf(best.url, c.platform),
    handle: best.url === c.profile_url ? c.handle : null,
    profile_url: best.url,
    email: c.email,
    followers: parseFollowers(c.followers),
    description: c.description,
    link_check: best.check,
  };
}

export const findAffiliates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        org_id: z.string().uuid(),
        niche: z.string().trim().max(120).optional(),
        platform: z.enum(["any", "TikTok", "Instagram", "YouTube", "X"]).default("any"),
        min_followers: z.number().int().min(0).max(1_000_000).default(DEFAULT_AFFILIATE_FLOOR),
      })
      .parse(data),
  )
  .handler(async ({ context, data }): Promise<AffiliateCandidate[]> => {
    const { data: saved, error } = await context.supabase
      .from("affiliates")
      .select("name, profile_url")
      .eq("org_id", data.org_id);
    if (error) throw new Error(error.message);
    const known = new Set(
      (saved ?? []).flatMap((s) => [s.name.toLowerCase(), s.profile_url.toLowerCase()]),
    );

    const prompt =
      `List 20 small, real cannabis / smoking-culture creators or sellers who could sell Just a Pinch (an auto-loader that packs bowls fast) as affiliates on commission. ` +
      `Favor accounts between ${data.min_followers} and 100,000 followers that review or recommend smoking accessories. ` +
      (data.platform === "any" ? "" : `Only people active on ${data.platform}. `) +
      (data.niche ? `Focus: ${data.niche}. ` : "") +
      (saved?.length
        ? `Do NOT include: ${saved
            .slice(0, 120)
            .map((s) => s.name)
            .join(", ")}. `
        : "") +
      CREATOR_SHAPE;

    const { callAi } = await import("@/server/ai-call.server");
    const { output } = await callAi(
      {
        supabase: context.supabase,
        feature: "affiliate_find",
        endpoint: "chat",
        model: "google/gemini-2.5-flash",
        promptVersion: PROMPT_VERSION,
        body: {
          temperature: 1,
          messages: [
            { role: "system", content: CREATOR_SYSTEM },
            { role: "user", content: prompt },
          ],
        },
        orgId: data.org_id,
        userId: context.userId,
      },
      (json) =>
        (json as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message
          ?.content ?? "",
    );

    let rows: unknown;
    try {
      rows = JSON.parse(String(output).match(/\[[\s\S]*\]/)?.[0] ?? "");
    } catch {
      throw new Error("The AI answer couldn't be read. Try again.");
    }
    if (!Array.isArray(rows)) throw new Error("The AI answer couldn't be read. Try again.");
    const creators = dedupeCreators(
      rows.flatMap((r) => {
        const c = r && typeof r === "object" ? normalizeAiRow(r as Record<string, unknown>) : null;
        return c ? [c] : [];
      }),
    )
      .filter((c) => !known.has(c.name.toLowerCase()))
      .filter((c) => !isBlocked({ business_name: c.name, email: c.email }))
      .filter((c) => meetsFollowerFloor(parseFollowers(c.followers), data.min_followers));

    const checked = await Promise.all(creators.map(verify));
    return checked
      .filter((c): c is AffiliateCandidate => !!c && !known.has(c.profile_url.toLowerCase()))
      .sort((a, b) => Number(b.link_check === "found") - Number(a.link_check === "found"));
  });

export const listAffiliates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ org_id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { data: rows, error } = await context.supabase
      .from("affiliates")
      .select("*")
      .eq("org_id", data.org_id)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const saveAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        org_id: z.string().uuid(),
        name: z.string().trim().min(1).max(160),
        profile_url: z
          .string()
          .trim()
          .max(500)
          .regex(/^https?:\/\/\S+$/i, "Enter a full profile link, starting with https://"),
        platform: z.string().max(40).nullable().optional(),
        handle: z.string().max(120).nullable().optional(),
        email: z.string().email().max(255).nullable().optional(),
        followers: z.number().int().min(0).nullable().optional(),
        description: z.string().max(600).nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    // Checked here, so what's stored never depends on what the screen claims.
    const link_check = await checkLink(data.profile_url);
    if (link_check === "missing") throw new Error("That profile doesn't exist. Check the link.");
    const { data: existing, error: readError } = await context.supabase
      .from("affiliates")
      .select("profile_url")
      .eq("org_id", data.org_id);
    if (readError) throw new Error(readError.message);
    const url = data.profile_url.toLowerCase();
    if ((existing ?? []).some((a) => a.profile_url.toLowerCase() === url))
      throw new Error("They're already on your affiliate list.");
    const { error } = await context.supabase.from("affiliates").insert({
      ...data,
      platform: platformOf(data.profile_url, data.platform ?? null),
      created_by: context.userId,
      link_check,
      link_checked_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { link_check };
  });

export const updateAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        status: z.enum(["prospect", "invited", "joined", "declined"]).optional(),
        discount_code: z.string().trim().max(40).nullable().optional(),
        commission_rate: z.number().gt(0).max(100).nullable().optional(),
        email: z.string().email().max(255).nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { id, ...changes } = data;
    const { error } = await context.supabase.from("affiliates").update(changes).eq("id", id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase.from("affiliates").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
