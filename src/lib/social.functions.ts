import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { TablesInsert } from "@/integrations/supabase/types";
import { isBlocked } from "@/lib/blocklist";

const TIKTOK_GATEWAY = "https://connector-gateway.lovable.dev/tiktok";

// ---- Enumerate every connected TikTok account (primary + additional) ----
function tiktokKeys(): { id: string; key: string }[] {
  const out: { id: string; key: string }[] = [];
  const primary = process.env.TIKTOK_API_KEY;
  if (primary) out.push({ id: "TIKTOK_API_KEY", key: primary });
  for (let i = 1; i <= 10; i++) {
    const k = process.env[`TIKTOK_API_KEY_${i}`];
    if (k) out.push({ id: `TIKTOK_API_KEY_${i}`, key: k });
  }
  return out;
}

export type TikTokAccount = {
  id: string;
  open_id: string;
  display_name: string;
  avatar_url: string;
  bio: string;
  profile_url: string;
  follower_count: number;
  following_count: number;
  likes_count: number;
  video_count: number;
};

export type TikTokVideo = {
  id: string;
  account: string; // display name of the owning account
  title: string;
  cover_image_url: string;
  share_url: string;
  view_count: number;
  like_count: number;
  comment_count: number;
  share_count: number;
  create_time: number;
};

async function fetchTikTokProfile(lovableKey: string, key: string): Promise<TikTokAccount | null> {
  try {
    const res = await fetch(
      `${TIKTOK_GATEWAY}/user/info/?fields=open_id,avatar_url,display_name,bio_description,profile_deep_link,follower_count,following_count,likes_count,video_count`,
      {
        headers: {
          Authorization: `Bearer ${lovableKey}`,
          "X-Connection-Api-Key": key,
        },
      },
    );
    if (!res.ok) return null;
    const j = (await res.json()) as {
      data?: { user?: Record<string, unknown> };
    };
    const u = j.data?.user;
    if (!u) return null;
    return {
      id: "",
      open_id: String(u.open_id ?? ""),
      display_name: String(u.display_name ?? "TikTok account"),
      avatar_url: String(u.avatar_url ?? ""),
      bio: String(u.bio_description ?? ""),
      profile_url: String(u.profile_deep_link ?? ""),
      follower_count: Number(u.follower_count ?? 0),
      following_count: Number(u.following_count ?? 0),
      likes_count: Number(u.likes_count ?? 0),
      video_count: Number(u.video_count ?? 0),
    };
  } catch {
    return null;
  }
}

// ---- List connected TikTok accounts ----
export const getTikTokAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<TikTokAccount[]> => {
    const lovableKey = process.env.LOVABLE_API_KEY;
    const keys = tiktokKeys();
    if (!lovableKey || keys.length === 0) return [];
    const accounts = await Promise.all(
      keys.map(async (k) => {
        const p = await fetchTikTokProfile(lovableKey, k.key);
        return p ? { ...p, id: k.id } : null;
      }),
    );
    return accounts.filter((a): a is TikTokAccount => a !== null);
  });

// ---- List posted videos across all connected TikTok accounts ----
export const getTikTokVideos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<TikTokVideo[]> => {
    const lovableKey = process.env.LOVABLE_API_KEY;
    const keys = tiktokKeys();
    if (!lovableKey || keys.length === 0) return [];

    const all: TikTokVideo[] = [];
    for (const k of keys) {
      const profile = await fetchTikTokProfile(lovableKey, k.key);
      const accountName = profile?.display_name ?? "TikTok";
      try {
        const res = await fetch(
          `${TIKTOK_GATEWAY}/video/list/?fields=id,title,cover_image_url,share_url,view_count,like_count,comment_count,share_count,create_time`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${lovableKey}`,
              "X-Connection-Api-Key": k.key,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ max_count: 20 }),
          },
        );
        if (!res.ok) continue;
        const j = (await res.json()) as {
          data?: { videos?: Record<string, unknown>[] };
        };
        for (const v of j.data?.videos ?? []) {
          all.push({
            id: String(v.id ?? ""),
            account: accountName,
            title: String(v.title ?? v.video_description ?? "Untitled"),
            cover_image_url: String(v.cover_image_url ?? ""),
            share_url: String(v.share_url ?? ""),
            view_count: Number(v.view_count ?? 0),
            like_count: Number(v.like_count ?? 0),
            comment_count: Number(v.comment_count ?? 0),
            share_count: Number(v.share_count ?? 0),
            create_time: Number(v.create_time ?? 0),
          });
        }
      } catch {
        // skip this account on error
      }
    }
    all.sort((a, b) => b.create_time - a.create_time);
    return all;
  });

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

const collaboratorSchema = z.object({
  id: z.string().uuid().optional(),
  org_id: z.string().uuid(),
  name: z.string().trim().min(1).max(160),
  tiktok_handle: z.string().trim().max(120).nullable().optional(),
  tiktok_url: z.string().trim().max(400).nullable().optional(),
  instagram: z.string().trim().max(200).nullable().optional(),
  youtube: z.string().trim().max(200).nullable().optional(),
  twitter: z.string().trim().max(200).nullable().optional(),
  discord: z.string().trim().max(200).nullable().optional(),
  website: z.string().trim().max(400).nullable().optional(),
  other_social: z.string().trim().max(300).nullable().optional(),
  email: z.string().trim().max(200).nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
  follow_status: z.enum(["mutual", "following", "follower", "none"]).optional(),
  tiktok_account: z.string().trim().max(120).nullable().optional(),
  source: z.string().trim().max(40).optional(),
  campaigns: z.array(z.string().trim().max(120)).max(50).optional(),
  content_count: z.number().int().min(0).max(1_000_000).optional(),
  interactions: z.number().int().min(0).max(10_000_000).optional(),
  follower_count: z.number().int().min(0).max(1_000_000_000).optional(),
  avatar_url: z.string().trim().max(600).nullable().optional(),
});

export const upsertCollaborator = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => collaboratorSchema.parse(data))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    if (data.id) {
      // Only overwrite fields explicitly provided, to avoid wiping others.
      const patch: Record<string, unknown> = {};
      const keys = [
        "name",
        "tiktok_handle",
        "tiktok_url",
        "instagram",
        "youtube",
        "twitter",
        "discord",
        "website",
        "other_social",
        "email",
        "notes",
        "follow_status",
        "tiktok_account",
        "source",
        "campaigns",
        "content_count",
        "interactions",
        "follower_count",
        "avatar_url",
      ] as const;
      for (const k of keys) {
        if (data[k] !== undefined) patch[k] = data[k];
      }
      const { error } = await supabase
        .from("social_collaborators")
        .update(patch as never)
        .eq("id", data.id);
      if (error) throw new Error(error.message);
      return { ok: true as const, id: data.id };
    }
    const payload = {
      org_id: data.org_id,
      created_by: userId,
      name: data.name,
      tiktok_handle: data.tiktok_handle ?? null,
      tiktok_url: data.tiktok_url ?? null,
      instagram: data.instagram ?? null,
      youtube: data.youtube ?? null,
      twitter: data.twitter ?? null,
      discord: data.discord ?? null,
      website: data.website ?? null,
      other_social: data.other_social ?? null,
      email: data.email ?? null,
      notes: data.notes ?? null,
      follow_status: data.follow_status ?? "none",
      tiktok_account: data.tiktok_account ?? null,
      source: data.source ?? "manual",
      campaigns: data.campaigns ?? [],
      content_count: data.content_count ?? 0,
      interactions: data.interactions ?? 0,
      follower_count: data.follower_count ?? 0,
      avatar_url: data.avatar_url ?? null,
    };
    const { data: row, error } = await supabase
      .from("social_collaborators")
      .insert(payload)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { ok: true as const, id: row.id };
  });

// ---- Bulk import (TikTok data export / CSV) with dedupe ----
const importedCreatorSchema = z.object({
  name: z.string().trim().min(1).max(200),
  tiktok_handle: z.string().trim().max(200).nullable().optional(),
  tiktok_url: z.string().trim().max(600).nullable().optional(),
  instagram: z.string().trim().max(300).nullable().optional(),
  youtube: z.string().trim().max(300).nullable().optional(),
  twitter: z.string().trim().max(300).nullable().optional(),
  discord: z.string().trim().max(200).nullable().optional(),
  website: z.string().trim().max(600).nullable().optional(),
  email: z.string().trim().max(200).nullable().optional(),
  follower_count: z.number().int().min(0).max(1_000_000_000).optional(),
  follow_status: z.enum(["mutual", "following", "follower", "none"]).optional(),
  source: z.string().trim().max(40).optional(),
});

function normKey(s?: string | null) {
  return (s ?? "")
    .toLowerCase()
    .replace(/^@/, "")
    .replace(/[^a-z0-9]/g, "");
}

export const importCreators = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        org_id: z.string().uuid(),
        tiktok_account: z.string().trim().max(120).nullable().optional(),
        creators: z.array(importedCreatorSchema).min(1).max(10000),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { data: existing } = await supabase
      .from("social_collaborators")
      .select("id, name, tiktok_handle, tiktok_url, email, instagram, follow_status")
      .eq("org_id", data.org_id);

    const byHandle = new Map<string, { id: string; follow_status: string }>();
    const byEmail = new Map<string, { id: string }>();
    const byName = new Map<string, { id: string }>();
    for (const r of existing ?? []) {
      const h = normKey(r.tiktok_handle) || normKey(r.tiktok_url?.split("@")[1]);
      if (h) byHandle.set(h, { id: r.id, follow_status: r.follow_status });
      if (r.email) byEmail.set(r.email.toLowerCase(), { id: r.id });
      byName.set(normKey(r.name), { id: r.id });
    }

    const toInsert: Record<string, unknown>[] = [];
    const seenNew = new Set<string>();
    let merged = 0;

    for (const c of data.creators) {
      const hk = normKey(c.tiktok_handle) || normKey(c.tiktok_url?.split("@")[1]) || "";
      const ek = c.email?.toLowerCase() ?? "";
      const nk = normKey(c.name);
      const match = (hk && byHandle.get(hk)) || (ek && byEmail.get(ek)) || (nk && byName.get(nk));

      if (match) {
        // Merge: backfill missing socials + upgrade follow status.
        const patch: Record<string, unknown> = {};
        if (c.instagram) patch.instagram = c.instagram;
        if (c.youtube) patch.youtube = c.youtube;
        if (c.twitter) patch.twitter = c.twitter;
        if (c.discord) patch.discord = c.discord;
        if (c.website) patch.website = c.website;
        if (c.email) patch.email = c.email;
        if (c.tiktok_url) patch.tiktok_url = c.tiktok_url;
        if (c.tiktok_handle) patch.tiktok_handle = c.tiktok_handle;
        if (c.follow_status && c.follow_status !== "none") patch.follow_status = c.follow_status;
        if (Object.keys(patch).length > 0) {
          await supabase
            .from("social_collaborators")
            .update(patch as never)
            .eq("id", (match as { id: string }).id);
        }
        merged++;
        continue;
      }

      // Dedupe within this batch too.
      const dedupeKey = hk || ek || nk;
      if (dedupeKey && seenNew.has(dedupeKey)) continue;
      if (dedupeKey) seenNew.add(dedupeKey);

      toInsert.push({
        org_id: data.org_id,
        created_by: userId,
        name: c.name,
        tiktok_handle: c.tiktok_handle ?? null,
        tiktok_url: c.tiktok_url ?? null,
        instagram: c.instagram ?? null,
        youtube: c.youtube ?? null,
        twitter: c.twitter ?? null,
        discord: c.discord ?? null,
        website: c.website ?? null,
        email: c.email ?? null,
        follow_status: c.follow_status ?? "none",
        follower_count: c.follower_count ?? 0,
        tiktok_account: data.tiktok_account ?? null,
        source: c.source ?? "import",
      });
    }

    let imported = 0;
    for (let i = 0; i < toInsert.length; i += 500) {
      const chunk = toInsert.slice(i, i + 500);
      const { error } = await supabase.from("social_collaborators").insert(chunk as never);
      if (error) throw new Error(error.message);
      imported += chunk.length;
    }

    return { imported, merged, total: data.creators.length };
  });

// ---------------- Interaction / communication history ----------------

export const getInteractions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ collaborator_id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { data: rows, error } = await context.supabase
      .from("creator_interactions")
      .select("*")
      .eq("collaborator_id", data.collaborator_id)
      .order("occurred_at", { ascending: false });
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const addInteraction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        org_id: z.string().uuid(),
        collaborator_id: z.string().uuid(),
        kind: z.enum(["note", "message", "collab", "campaign", "call"]),
        channel: z.string().trim().max(40).nullable().optional(),
        body: z.string().trim().min(1).max(4000),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { error } = await supabase.from("creator_interactions").insert({
      org_id: data.org_id,
      collaborator_id: data.collaborator_id,
      created_by: userId,
      kind: data.kind,
      channel: data.channel ?? null,
      body: data.body,
    });
    if (error) throw new Error(error.message);
    await supabase
      .from("social_collaborators")
      .update({ last_interaction_at: new Date().toISOString() } as never)
      .eq("id", data.collaborator_id);
    return { ok: true as const };
  });

export const deleteInteraction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase
      .from("creator_interactions")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

export const deleteCollaborator = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase
      .from("social_collaborators")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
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
const TIKTOK_LINK = /https?:\/\/(?:www\.)?tiktok\.com\/@[a-z0-9._]+/i;
const IG_LINK = /https?:\/\/(?:www\.)?instagram\.com\/[a-z0-9._]+/i;
const YT_LINK =
  /https?:\/\/(?:www\.)?youtube\.com\/(?:@[a-z0-9._-]+|channel\/[a-z0-9_-]+|c\/[a-z0-9._-]+)/i;
const TW_LINK = /https?:\/\/(?:www\.)?(?:twitter|x)\.com\/[a-z0-9._]+/i;
// Strict "this URL IS a creator profile page" patterns — must match the whole URL path.
const TIKTOK_PROFILE = /^https?:\/\/(?:www\.)?tiktok\.com\/@[a-z0-9._]+\/?$/i;
const IG_PROFILE = /^https?:\/\/(?:www\.)?instagram\.com\/[a-z0-9._]+\/?$/i;
const YT_PROFILE =
  /^https?:\/\/(?:www\.)?youtube\.com\/(?:@[a-z0-9._-]+|channel\/[a-z0-9_-]+|c\/[a-z0-9._-]+)\/?$/i;
const TW_PROFILE = /^https?:\/\/(?:www\.)?(?:twitter|x)\.com\/[a-z0-9._]+\/?$/i;
// First image in markdown output — used as a profile picture when available.
const IMG_MD = /!\[[^\]]*\]\((https?:\/\/[^\s)]+\.(?:jpg|jpeg|png|webp|gif))/i;
// Allow only avatars served from the platforms' own CDNs so we don't grab article hero images.
const AVATAR_HOST_OK =
  /(?:tiktokcdn|cdninstagram|fbcdn\.net|ytimg\.com|ggpht\.com|twimg\.com|licdn\.com)/i;
// US PO Box, e.g. "PO Box 1234", "P.O. Box 42".
const PO_BOX_RE = /\bP\.?\s*O\.?\s*Box\s+\d{1,6}(?:\s*,\s*[A-Za-z .]+,\s*[A-Z]{2}\s*\d{5})?/i;
// Followers e.g. "1.2M followers", "45K subscribers".
const FOLLOWERS_RE = /([\d.,]+\s?[KMB]?)\s+(?:followers?|subscribers?|fans)\b/i;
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
// Article/listicle title tells — reject these as "creators".
const ARTICLE_TITLE_RE =
  /^(?:\d+\s+(?:best|top|hottest|most)|top\s+\d+|best\s+\d+)|(?:influencers|to\s+follow|creators\s+to|listicle|round[-\s]?up)/i;

function isCreatorProfileUrl(url: string): boolean {
  return (
    TIKTOK_PROFILE.test(url) || IG_PROFILE.test(url) || YT_PROFILE.test(url) || TW_PROFILE.test(url)
  );
}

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

function displayNameFromHandle(handle: string | null, fallbackTitle: string): string {
  if (handle) {
    return (
      handle
        .replace(/^@/, "")
        .replace(/[._-]+/g, " ")
        .trim() || fallbackTitle
    );
  }
  return fallbackTitle;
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
// No scraping service required: the Lovable AI Gateway produces lists of real,
// publicly known people in the cannabis space, which we normalize into the same
// DiscoveredCreator shape the UI already renders.

const AI_GATEWAY = "https://ai.gateway.lovable.dev/v1/chat/completions";

function initialsAvatar(name: string): string {
  return `https://ui-avatars.com/api/?background=065f46&color=fff&size=128&name=${encodeURIComponent(name)}`;
}

function cleanUrl(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s || !/^https?:\/\//i.test(s)) return null;
  return s.replace(/\s+/g, "");
}

// Turn one AI row into a DiscoveredCreator.
function normalizeAiRow(raw: Record<string, unknown>): DiscoveredCreator | null {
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
  const key = process.env.LOVABLE_API_KEY;
  if (!key) throw new Error("AI is not configured on this project.");

  const excludeLine = exclude.length
    ? `\n\nDo NOT include any of these, they are already in the CRM: ${exclude.slice(0, 120).join(", ")}.`
    : "";

  const resp = await fetch(AI_GATEWAY, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "google/gemini-2.5-flash",
      temperature: 1,
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt + excludeLine },
      ],
    }),
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    if (resp.status === 429) throw new Error("Rate limit hit — try again in a moment.");
    if (resp.status === 402) throw new Error("AI credits exhausted for this workspace.");
    throw new Error(`Discovery failed: ${resp.status} ${text.slice(0, 140)}`);
  }

  const json = (await resp.json()) as { choices?: { message?: { content?: string } }[] };
  const rawText = json.choices?.[0]?.message?.content ?? "";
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

const CREATOR_SYSTEM =
  "You are a cannabis-industry research assistant with broad knowledge of public social media personalities. " +
  "You only list real, publicly known people or channels — never invented ones. " +
  "Only include a profile_url or social URL when you are confident it is the person's real, official account. " +
  "A wrong URL that belongs to a different user is much worse than no URL — when unsure, leave the URL empty and give just the platform and handle. " +
  "Reply with ONLY a JSON array, no prose, no markdown fences.";

const CREATOR_SHAPE =
  'Each array item: {"name": string, "handle": string, "platform": "TikTok"|"Instagram"|"YouTube"|"X"|"LinkedIn", ' +
  '"profile_url": string (full https URL to the profile), "followers": string (e.g. "480K"), ' +
  '"description": string (one short line on their niche and why they fit a smoking-accessory brand), ' +
  '"email": string ("" if unknown — never guess), ' +
  '"socials": {"tiktok"?: string, "instagram"?: string, "youtube"?: string, "twitter"?: string, "linkedin"?: string}}';

function dedupeCreators(list: DiscoveredCreator[]): DiscoveredCreator[] {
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
