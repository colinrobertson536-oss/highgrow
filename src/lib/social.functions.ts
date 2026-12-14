import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { TablesInsert } from "@/integrations/supabase/types";
import { isBlocked } from "@/lib/blocklist";

// ---------------- Collaborators ----------------

export const getCollaborators = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.from("social_collaborators").select("*");
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    // Rank by most content, then most interactions, then followers.
    rows.sort(
      (a, b) =>
        b.content_count - a.content_count ||
        b.interactions - a.interactions ||
        b.follower_count - a.follower_count,
    );
    return rows;
  });

// ---------------- Creator discovery (Firecrawl) ----------------

export type DiscoveredCreator = {
  name: string;
  handle: string | null;
  platform: string | null;
  profile_url: string | null;
  email: string | null;
  socials: { tiktok?: string; instagram?: string; youtube?: string; twitter?: string };
  followers: string | null;
  avatar_url: string | null;
  po_box: string | null;
  description: string | null;
  score?: number;
  reason?: string | null;
};

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const CANNABIS_TERMS = [
  "cannabis",
  "weed",
  "thc",
  "cbd",
  "marijuana",
  "dispensary",
  "edibles",
  "vape",
  "hemp",
  "stoner",
  "420",
  "budtender",
  "pre-roll",
  "concentrate",
];

function platformFromUrl(url: string): string | null {
  if (/tiktok\.com/i.test(url)) return "TikTok";
  if (/instagram\.com/i.test(url)) return "Instagram";
  if (/youtube\.com|youtu\.be/i.test(url)) return "YouTube";
  if (/(twitter|x)\.com/i.test(url)) return "X";
  return null;
}

function handleFromUrl(url: string): string | null {
  const at = url.match(/@([a-z0-9._-]+)/i);
  if (at) return `@${at[1]}`;
  const ig = url.match(/instagram\.com\/([a-z0-9._]+)/i);
  if (ig) return `@${ig[1]}`;
  const tw = url.match(/(?:twitter|x)\.com\/([a-z0-9._]+)/i);
  if (tw) return `@${tw[1]}`;
  return null;
}

// Score a creator for the recommendation feed. Higher = better collaborator fit.
function scoreCreator(c: DiscoveredCreator): { score: number; reason: string } {
  let score = 0;
  const reasons: string[] = [];
  const socialCount = Object.keys(c.socials).length;
  if (c.socials.tiktok) {
    score += 3;
    reasons.push("On TikTok");
  }
  if (c.socials.instagram) score += 2;
  if (socialCount >= 3) {
    score += 2;
    reasons.push("Cross-platform");
  }
  if (c.email) {
    score += 3;
    reasons.push("Contactable");
  }
  const text = `${c.name} ${c.description ?? ""}`.toLowerCase();
  const hits = CANNABIS_TERMS.filter((t) => text.includes(t)).length;
  if (hits > 0) {
    score += Math.min(hits, 4);
    reasons.push("Cannabis niche");
  }
  return { score, reason: reasons.slice(0, 3).join(" · ") || "Potential collaborator" };
}

// Parse follower strings like "480K", "1.2M followers", "45,000 subscribers"
// into a number. Returns null when unknown.
export function parseFollowers(v: string | null | undefined): number | null {
  if (!v) return null;
  const m = v.match(/([\d.,]+)\s*([KMB])?/i);
  if (!m) return null;
  const n = parseFloat(m[1].replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[m[2]?.toUpperCase() ?? ""] ?? 1;
  return Math.round(n * mult);
}

// Only B/A-tier creators are worth pitching — below 10K followers the reach
// doesn't justify the outreach time.
export const MIN_CREATOR_FOLLOWERS = 10_000;

// ---------------- AI-generated creator / leader lists ----------------
// No scraping service required: the user's AI provider produces lists of real,
// publicly known people in the cannabis space, which we normalize into the same
// DiscoveredCreator shape the UI already renders.

function initialsAvatar(name: string): string {
  return `https://ui-avatars.com/api/?background=065f46&color=fff&size=128&name=${encodeURIComponent(name)}`;
}

function cleanUrl(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s || !/^https?:\/\//i.test(s)) return null;
  return s.replace(/\s+/g, "");
}

// Turn one AI row into a DiscoveredCreator.
export function normalizeAiRow(raw: Record<string, unknown>): DiscoveredCreator | null {
  const name = String(raw.name ?? "").trim();
  if (!name || name.length > 120) return null;

  const socials: DiscoveredCreator["socials"] = {};
  const s = (raw.socials ?? {}) as Record<string, unknown>;
  const tiktok = cleanUrl(s.tiktok ?? raw.tiktok);
  const instagram = cleanUrl(s.instagram ?? raw.instagram);
  const youtube = cleanUrl(s.youtube ?? raw.youtube);
  const twitter = cleanUrl(s.twitter ?? s.x ?? raw.twitter);
  if (tiktok) socials.tiktok = tiktok;
  if (instagram) socials.instagram = instagram;
  if (youtube) socials.youtube = youtube;
  if (twitter) socials.twitter = twitter;

  const linkedin = cleanUrl(s.linkedin ?? raw.linkedin);
  const profile_url =
    cleanUrl(raw.profile_url) ?? linkedin ?? tiktok ?? instagram ?? youtube ?? twitter;
  if (!profile_url) return null;

  const platformRaw = String(raw.platform ?? "").trim();
  const platform =
    (["TikTok", "Instagram", "YouTube", "X", "LinkedIn"].find(
      (p) => p.toLowerCase() === platformRaw.toLowerCase(),
    ) ??
      platformFromUrl(profile_url) ??
      (/linkedin\.com/i.test(profile_url) ? "LinkedIn" : null)) ||
    null;

  const emailRaw = String(raw.email ?? "").trim();
  const email = EMAIL_RE.test(emailRaw) ? emailRaw.toLowerCase() : null;

  const handleRaw = String(raw.handle ?? "").trim();
  const handle = handleRaw
    ? handleRaw.startsWith("@") || platform === "LinkedIn"
      ? handleRaw
      : `@${handleRaw}`
    : handleFromUrl(profile_url);

  return {
    name,
    handle,
    platform,
    profile_url,
    email,
    socials,
    followers: String(raw.followers ?? "").trim() || null,
    avatar_url: cleanUrl(raw.avatar_url) ?? initialsAvatar(name),
    po_box: String(raw.po_box ?? "").trim() || null,
    description:
      String(raw.description ?? "")
        .trim()
        .slice(0, 280) || null,
  };
}

// One AI call → array of normalized creators.
async function aiCreatorList(
  system: string,
  prompt: string,
  exclude: string[],
): Promise<DiscoveredCreator[]> {
  const excludeLine = exclude.length
    ? `\n\nDo NOT include any of these, they are already in the CRM: ${exclude.slice(0, 120).join(", ")}.`
    : "";

  const { chatCompletion, chatText } = await import("@/server/ai-provider.server");
  const res = await chatCompletion({
    temperature: 1,
    messages: [
      { role: "system", content: system },
      { role: "user", content: prompt + excludeLine },
    ],
  });
  const rawText = chatText(res);
  const match = rawText.match(/\[[\s\S]*\]/);
  if (!match) return [];
  let rows: unknown;
  try {
    rows = JSON.parse(match[0]);
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  const out: DiscoveredCreator[] = [];
  for (const r of rows) {
    if (r && typeof r === "object") {
      const c = normalizeAiRow(r as Record<string, unknown>);
      if (c) out.push(c);
    }
  }
  return out;
}

export const CREATOR_SYSTEM =
  "You are a cannabis-industry research assistant with broad knowledge of public social media personalities. " +
  "You only list real, publicly known people or channels — never invented ones. " +
  "Only include a profile_url or social URL when you are confident it is the person's real, official account. " +
  "A wrong URL that belongs to a different user is much worse than no URL — when unsure, leave the URL empty and give just the platform and handle. " +
  "Reply with ONLY a JSON array, no prose, no markdown fences.";

export const CREATOR_SHAPE =
  'Each array item: {"name": string, "handle": string, "platform": "TikTok"|"Instagram"|"YouTube"|"X"|"LinkedIn", ' +
  '"profile_url": string (full https URL to the profile), "followers": string (e.g. "480K"), ' +
  '"description": string (one short line on their niche and why they fit a smoking-accessory brand), ' +
  '"email": string ("" if unknown — never guess), ' +
  '"socials": {"tiktok"?: string, "instagram"?: string, "youtube"?: string, "twitter"?: string, "linkedin"?: string}}';

export function dedupeCreators(list: DiscoveredCreator[]): DiscoveredCreator[] {
  const seen = new Set<string>();
  return list.filter((c) => {
    const handleKey = c.handle ? `${c.platform ?? ""}:${c.handle.toLowerCase()}` : null;
    const urlKey = c.profile_url ? c.profile_url.toLowerCase().replace(/\/+$/, "") : null;
    const key = handleKey ?? urlKey ?? c.email?.toLowerCase() ?? c.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Load names already in the CRM so the AI doesn't repeat them.
async function existingCreatorNames(
  supabase: {
    from: (t: string) => {
      select: (c: string) => {
        limit: (n: number) => Promise<{ data: { name?: string }[] | null }>;
      };
    };
  },
  limit = 120,
): Promise<string[]> {
  const [{ data: disc }, { data: collabs }] = await Promise.all([
    supabase.from("discovered_creators").select("name").limit(limit),
    supabase.from("social_collaborators").select("name").limit(limit),
  ]);
  return [...(disc ?? []), ...(collabs ?? [])]
    .map((r: { name?: string }) => String(r.name ?? "").trim())
    .filter(Boolean);
}

// Manual search inside Discover.
export const discoverCreators = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ query: z.string().trim().min(2).max(200) }).parse(data),
  )
  .handler(async ({ context, data }): Promise<DiscoveredCreator[]> => {
    const exclude = await existingCreatorNames(context.supabase as never);
    const list = await aiCreatorList(
      CREATOR_SYSTEM,
      `List 15 real cannabis / smoking-culture content creators matching: "${data.query}". ` +
        `Favor creators who post about smoking accessories, glass, pre-rolls, sesh content or stoner lifestyle and who realistically do brand collabs. ${CREATOR_SHAPE}`,
      exclude,
    );
    return dedupeCreators(list).map((c) => ({ ...c, ...scoreCreator(c) }));
  });

// Recommendation feed: auto-surfaces likely collaborators without a manual
// search, rotating niches/platforms by offset so "load more" stays fresh.
export const getRecommendedCreators = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        platform: z.enum(["any", "TikTok", "Instagram", "YouTube", "X"]).optional(),
        location: z.string().trim().max(80).optional(),
        niche: z.string().trim().max(80).optional(),
        min_followers: z.number().int().min(0).optional(),
        has_email: z.boolean().optional(),
        offset: z.number().int().min(0).max(500).optional(),
      })
      .parse(data),
  )
  .handler(async ({ context, data }): Promise<DiscoveredCreator[]> => {
    // Seed similarity from existing collaborators' niches (their names/notes).
    const { data: collabs } = await context.supabase
      .from("social_collaborators")
      .select("name, notes")
      .limit(30);
    const seedText = (collabs ?? [])
      .map((c) => `${c.name} ${c.notes ?? ""}`)
      .join(" ")
      .toLowerCase();
    const seedNiches = CANNABIS_TERMS.filter((t) => seedText.includes(t)).slice(0, 3);

    const NICHE_POOL = [
      "cannabis edibles reviewer",
      "weed lifestyle",
      "dispensary vlogger",
      "cannabis vape reviewer",
      "stoner comedy",
      "budtender",
      "glass and bong reviewer",
      "pre-roll review",
      "cannabis grower",
      "smoke sesh",
      "dab reviewer",
      "hemp wellness",
      "cannabis chef",
      "420 lifestyle",
      "joint rolling artist",
      "cannabis news creator",
    ];
    const pool = Array.from(new Set([data.niche, ...seedNiches, ...NICHE_POOL].filter(Boolean)));
    const PER_PAGE = 5;
    const start = ((data.offset ?? 0) * PER_PAGE) % pool.length;
    const niches = [...pool.slice(start), ...pool.slice(0, start)].slice(0, PER_PAGE);

    const platforms =
      data.platform && data.platform !== "any"
        ? [data.platform]
        : ["TikTok", "Instagram", "YouTube", "X"];

    const exclude = await existingCreatorNames(context.supabase as never);
    const list = await aiCreatorList(
      CREATOR_SYSTEM,
      `List 24 real cannabis content creators to pitch for a collab with Just a Pinch (an auto-loader that packs bowls fast). ` +
        `Platforms to cover: ${platforms.join(", ")}. Niches to cover, roughly evenly: ${niches.join("; ")}. ` +
        `${data.location ? `Prefer creators based in or covering ${data.location}. ` : ""}` +
        `Only include creators with at least 10,000 followers/subscribers (B-tier and up) — mix mid-tier (20K-300K) and larger. Do not include LinkedIn executives — creators only. ` +
        `For every creator fill in EVERY platform you know they are on (tiktok, instagram, youtube, twitter) in "socials", ` +
        `and give their public business/booking email in "email" whenever one is publicly listed in their bio or channel. ${CREATOR_SHAPE}`,
      exclude,
    );

    // LinkedIn profiles belong on the Leaders tab, never here.
    let filtered = dedupeCreators(list).filter(
      (c) => c.platform !== "LinkedIn" && !/linkedin\.com/i.test(c.profile_url ?? ""),
    );
    if (data.platform && data.platform !== "any") {
      filtered = filtered.filter(
        (c) =>
          c.platform === data.platform ||
          (data.platform === "TikTok" && c.socials.tiktok) ||
          (data.platform === "Instagram" && c.socials.instagram) ||
          (data.platform === "YouTube" && c.socials.youtube) ||
          (data.platform === "X" && c.socials.twitter),
      );
    }
    if (data.has_email) filtered = filtered.filter((c) => !!c.email);

    // B/A-tier only: drop anyone under the follower floor. Creators with an
    // unknown follower count are dropped too — if the AI can't size them up,
    // they're almost never worth the pitch.
    const floor = Math.max(data.min_followers ?? 0, MIN_CREATOR_FOLLOWERS);
    filtered = filtered.filter((c) => (parseFollowers(c.followers) ?? 0) >= floor);

    return filtered
      .map((c) => ({ ...c, ...scoreCreator(c) }))
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  });

// ---- Persist / manage discovered creators ----

export const getDiscoveredCreators = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("discovered_creators")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

const saveDiscoveredSchema = z.object({
  org_id: z.string().uuid(),
  name: z.string().trim().min(1).max(160),
  handle: z.string().trim().max(120).nullable().optional(),
  platform: z.string().trim().max(40).nullable().optional(),
  profile_url: z.string().trim().max(600).nullable().optional(),
  email: z.string().trim().max(200).nullable().optional(),
  socials: z.record(z.string(), z.string()).optional(),
  followers: z.string().trim().max(60).nullable().optional(),
  description: z.string().trim().max(600).nullable().optional(),
  avatar_url: z.string().trim().max(600).nullable().optional(),
});

export const saveDiscoveredCreator = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => saveDiscoveredSchema.parse(data))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { data: row, error } = await supabase
      .from("discovered_creators")
      .insert({
        org_id: data.org_id,
        created_by: userId,
        name: data.name,
        handle: data.handle ?? null,
        platform: data.platform ?? null,
        profile_url: data.profile_url ?? null,
        email: data.email ?? null,
        socials: data.socials ?? {},
        followers: data.followers ?? null,
        description: data.description ?? null,
        status: "new",
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { ok: true as const, id: row.id };
  });

export const updateDiscoveredStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        status: z.enum(["new", "saved", "contacted", "added"]),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase
      .from("discovered_creators")
      .update({ status: data.status })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

export const deleteDiscoveredCreator = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase.from("discovered_creators").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

const setLeaderContactSchema = saveDiscoveredSchema.extend({
  status: z.enum(["no_contact", "contact_attempted", "contact_made"]),
});

export const setLeaderContactStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => setLeaderContactSchema.parse(data))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const key = (data.profile_url ?? "").trim();
    if (key) {
      const { data: existing } = await supabase
        .from("discovered_creators")
        .select("id")
        .eq("org_id", data.org_id)
        .eq("profile_url", key)
        .maybeSingle();
      if (existing?.id) {
        const { error } = await supabase
          .from("discovered_creators")
          .update({ status: data.status })
          .eq("id", existing.id);
        if (error) throw new Error(error.message);
        return { ok: true as const, id: existing.id };
      }
    }
    const { data: row, error } = await supabase
      .from("discovered_creators")
      .insert({
        org_id: data.org_id,
        created_by: userId,
        name: data.name,
        handle: data.handle ?? null,
        platform: data.platform ?? null,
        profile_url: data.profile_url ?? null,
        email: data.email ?? null,
        socials: data.socials ?? {},
        followers: data.followers ?? null,
        description: data.description ?? null,
        avatar_url: data.avatar_url ?? null,
        status: data.status,
      })
      .select("id")
      .single();

    if (error) throw new Error(error.message);
    return { ok: true as const, id: row.id };
  });

// ---------------- Industry leaders (LinkedIn) ----------------
// Generated from the model's knowledge of the public cannabis industry, so no
// scraping service is needed. Each result links straight to the LinkedIn
// profile so you can verify and connect in one click.
export const discoverIndustryLeaders = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        kind: z.enum(["linkedin", "youtube", "both"]).default("both"),
        query: z.string().trim().max(120).optional(),
        location: z.string().trim().max(80).optional(),
        // Rotates through the role/niche pool so "Load more" surfaces new leaders.
        offset: z.number().int().min(0).max(500).optional(),
      })
      .parse(data ?? {}),
  )
  .handler(
    async ({
      context,
      data,
    }): Promise<{ linkedin: DiscoveredCreator[]; youtube: DiscoveredCreator[] }> => {
      const ROLES = [
        "founder or CEO",
        "chief marketing officer",
        "head of brand partnerships",
        "head of sales",
        "wholesale or purchasing manager",
        "dispensary owner or retail director",
        "category buyer for smoke shops",
        "head of operations",
        "distribution / brand rep",
        "cannabis publication editor or industry analyst",
      ];
      const NICHES = [
        "cannabis accessories and smokeware",
        "dispensary retail chains",
        "pre-roll and flower brands",
        "vape and concentrate brands",
        "hemp / CBD wellness brands",
        "cannabis distribution and wholesale",
      ];

      const off = data.offset ?? 0;
      const roles = [...ROLES.slice(off % ROLES.length), ...ROLES.slice(0, off % ROLES.length)]
        .slice(0, 4)
        .join("; ");
      const niches = [...NICHES.slice(off % NICHES.length), ...NICHES.slice(0, off % NICHES.length)]
        .slice(0, 3)
        .join("; ");

      const exclude = await existingCreatorNames(context.supabase as never);
      const list = await aiCreatorList(
        CREATOR_SYSTEM,
        `List 20 real, publicly known cannabis-industry leaders and decision makers who are active on LinkedIn and would be worth contacting about stocking or partnering with Just a Pinch (an auto-loader accessory that packs bowls fast). ` +
          `Roles to cover: ${roles}. Company types: ${niches}. ` +
          `${data.location ? `Prefer people based in ${data.location}. ` : ""}` +
          `${data.query ? `Extra focus: ${data.query}. ` : ""}` +
          `Set platform to "LinkedIn". In description give their title and company. ` +
          `Also include any public company email and their other public socials. ${CREATOR_SHAPE}`,
        exclude,
      );

      // Exact linkedin.com/in/ slugs are frequently wrong (dead links), so every
      // leader links to a LinkedIn people search for their name + company, which
      // always resolves to a real page.
      const searchUrl = (c: DiscoveredCreator) => {
        const company =
          (c.description ?? "")
            .split(/[,|·—-]/)
            .pop()
            ?.trim() ?? "";
        const q = `${c.name} ${company}`.trim().slice(0, 90);
        return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(q)}`;
      };

      const linkedin = dedupeCreators(list).map((c) => ({
        ...c,
        platform: "LinkedIn",
        profile_url: searchUrl(c),
        socials: { ...c.socials },
      }));

      return {
        linkedin,
        // YouTube creators live under Discover — kept for API back-compat.
        youtube: [] as DiscoveredCreator[],
      };
    },
  );

// ---- Push discovered creators into Outreach as leads ----
// Dedupes against existing leads by email (preferred) or name so the same
// creator is never added twice. Returns which ones were added vs skipped.
export const pushCreatorsToOutreach = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        org_id: z.string().uuid(),
        creators: z
          .array(
            z.object({
              name: z.string().min(1).max(200),
              handle: z.string().max(120).nullable().optional(),
              platform: z.string().max(40).nullable().optional(),
              profile_url: z.string().max(500).nullable().optional(),
              email: z.string().email().max(255).nullable().optional(),
              followers: z.string().max(40).nullable().optional(),
              description: z.string().max(2000).nullable().optional(),
              socials: z
                .object({
                  tiktok: z.string().max(300).optional(),
                  instagram: z.string().max(300).optional(),
                  youtube: z.string().max(300).optional(),
                  twitter: z.string().max(300).optional(),
                })
                .partial()
                .optional(),
            }),
          )
          .min(1)
          .max(100),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;

    const emails = data.creators
      .map((c) => c.email?.toLowerCase().trim())
      .filter((e): e is string => !!e);
    const names = data.creators.map((c) => c.name.trim());

    // Find existing leads that already match, so we never duplicate.
    const existing = new Set<string>();
    if (emails.length) {
      const { data: rows } = await supabase
        .from("leads")
        .select("email")
        .eq("org_id", data.org_id)
        .is("deleted_at", null)
        .in("email", emails);
      for (const r of rows ?? []) if (r.email) existing.add(r.email.toLowerCase());
    }
    {
      const { data: rows } = await supabase
        .from("leads")
        .select("business_name")
        .eq("org_id", data.org_id)
        .is("deleted_at", null)
        .in("business_name", names);
      for (const r of rows ?? []) existing.add(`name:${r.business_name.toLowerCase()}`);
    }

    const toInsert: TablesInsert<"leads">[] = [];
    const skipped: string[] = [];
    for (const c of data.creators) {
      const email = c.email?.toLowerCase().trim() || null;
      // Never re-add suppressed stores/contacts.
      if (isBlocked({ business_name: c.name, email })) {
        skipped.push(c.name);
        continue;
      }
      if ((email && existing.has(email)) || existing.has(`name:${c.name.trim().toLowerCase()}`)) {
        skipped.push(c.name);
        continue;
      }
      const ig = c.socials?.instagram ?? null;
      const parts: string[] = [];
      if (c.description) parts.push(c.description);
      if (c.followers) parts.push(`Followers: ${c.followers}`);
      if (c.socials?.tiktok) parts.push(`TikTok: ${c.socials.tiktok}`);
      if (c.socials?.youtube) parts.push(`YouTube: ${c.socials.youtube}`);
      if (c.socials?.twitter) parts.push(`X: ${c.socials.twitter}`);
      toInsert.push({
        org_id: data.org_id,
        created_by: userId,
        business_name: c.name.trim(),
        business_type: "other",
        owner_name: c.name.trim(),
        email,
        website: c.profile_url ?? null,
        instagram: ig,
        tags: ["creator", c.platform ? c.platform.toLowerCase() : "social"].filter(Boolean),
        status: "new_lead",
        priority: "medium",
        estimated_revenue: 0,
        source: "social",
        notes: parts.join("\n").slice(0, 5000) || null,
        is_demo: false,
      });
      if (email) existing.add(email);
      existing.add(`name:${c.name.trim().toLowerCase()}`);
    }

    if (toInsert.length) {
      const { error } = await supabase.from("leads").insert(toInsert);
      if (error) throw new Error(error.message);
    }
    return { added: toInsert.length, skipped: skipped.length, skippedNames: skipped };
  });
