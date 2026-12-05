import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isBlockedEmail } from "@/lib/blocklist";
import { sanitizeEmail } from "@/lib/email-sanitize";
import { safeSourceUrl, type EmailObservation } from "@/lib/lead-evidence";

const MAPS_GATEWAY = "https://connector-gateway.lovable.dev/google_maps";

const EMAIL_RE = /[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@[a-z0-9.-]+\.[a-z]{2,}/gi;

// Addresses that are almost never a real business contact.
const JUNK_DOMAINS = [
  "example.com",
  "example.org",
  "example.net",
  "website.com",
  "yoursite.com",
  "yourwebsite.com",
  "mysite.com",
  "site.com",
  "company.com",
  "yourcompany.com",
  "business.com",
  "yourbusiness.com",
  "brand.com",
  "yourbrand.com",
  "store.com",
  "yourstore.com",
  "shop.com",
  "yourshop.com",
  "sentry.io",
  "sentry-next.wixpress.com",
  "wixpress.com",
  "wix.com",
  "godaddy.com",
  "squarespace.com",
  "cloudflare",
  "schema.org",
  "w3.org",
  "googleapis.com",
  "google.com",
  "facebook.com",
  "instagram.com",
  "gstatic.com",
  "sentry",
  "domain.com",
  "yourdomain",
  "mydomain",
  "email.com",
  "yourmail.com",
  "test.com",
  "placeholder.com",
  "sentry.wixpress.com",
  "wixsite.com",
  "cdn.shopify.com",
  "myshopify.com",
];
const JUNK_LOCALPARTS = [
  "no-reply",
  "noreply",
  "donotreply",
  "postmaster",
  "abuse",
  "example",
  "your",
  "youremail",
  "your-email",
  "name",
  "yourname",
  "user",
  "username",
  "test",
  "email",
  "someone",
];

const IMAGE_EXT = /\.(png|jpg|jpeg|gif|webp|svg|css|js)$/i;

function scoreEmail(email: string, siteDomain: string): number {
  const e = email.toLowerCase();
  const [local, domain] = e.split("@");
  if (!domain) return -100;
  if (isBlockedEmail(e)) return -100;
  if (JUNK_DOMAINS.some((d) => domain.includes(d))) return -100;

  if (JUNK_LOCALPARTS.some((p) => local.startsWith(p))) return -50;
  if (IMAGE_EXT.test(e)) return -100;
  let score = 0;
  // Prefer emails on the business's own domain.
  if (siteDomain && (domain === siteDomain || domain.endsWith(`.${siteDomain}`))) score += 5;
  // Prefer common business inboxes.
  if (/^(info|sales|contact|hello|orders|wholesale|admin|office)\b/.test(local)) score += 3;
  if (/gmail\.com|yahoo\.com|outlook\.com|hotmail\.com|aol\.com/.test(domain)) score += 1;
  return score;
}

function siteDomainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

async function fetchText(
  url: string,
  timeoutMs = 8000,
): Promise<{ text: string; url: string } | null> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; HighgrowBot/1.0; +https://github.com/colinrobertson536-oss/highgrow)",
        Accept: "text/html",
      },
      redirect: "follow",
    });
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") ?? "";
    if (!ct.includes("html") && !ct.includes("text")) return null;
    return { text: (await res.text()).slice(0, 500000), url: res.url || url };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

// Decode Cloudflare "email-protection" hex-encoded strings (data-cfemail="...").
function decodeCloudflareEmails(html: string): string {
  return html.replace(/data-cfemail="([a-f0-9]+)"/gi, (_m, hex: string) => {
    try {
      const r = parseInt(hex.slice(0, 2), 16);
      let out = "";
      for (let i = 2; i < hex.length; i += 2) {
        out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ r);
      }
      return `data-cfemail="${hex}">${out}`;
    } catch {
      return _m;
    }
  });
}

// Normalize common obfuscation humans use to dodge scrapers
// ("dan [at] funcledans dot com", "dan (at) funcledans.com", etc).
function normalizeObfuscation(text: string): string {
  return text
    .replace(/&#64;|&commat;/g, "@")
    .replace(/%40/g, "@")
    .replace(/\s*[[(){}<]\s*(?:at|@)\s*[\])}>]\s*/gi, "@")
    .replace(/\s+(?:at|AT)\s+/g, "@")
    .replace(/\s*[[(){}<]\s*(?:dot|\.)\s*[\])}>]\s*/gi, ".")
    .replace(/\s+(?:dot|DOT)\s+/g, ".");
}

async function findEmailOnSite(
  website: string,
): Promise<({ email: string } & EmailObservation) | null> {
  let base: URL;
  try {
    base = new URL(website.startsWith("http") ? website : `https://${website}`);
  } catch {
    return null;
  }
  const domain = base.hostname.replace(/^www\./, "");
  // Broader path set — small brands often hide their email in the footer of
  // one specific page (wholesale form, press kit, stockists, team, etc).
  const paths = [
    "",
    "contact",
    "contact-us",
    "contactus",
    "contact.html",
    "about",
    "about-us",
    "wholesale",
    "wholesale-inquiries",
    "support",
    "help",
    "faq",
    "faqs",
    "press",
    "team",
    "stockists",
    "pages/contact",
    "pages/about",
    "pages/wholesale",
  ];
  const found = new Map<
    string,
    { score: number; sourceUrl: string; method: EmailObservation["method"] }
  >();

  for (const p of paths) {
    const url = new URL(p, base).toString();
    const page = await fetchText(url);
    if (!page) continue;
    const sourceUrl = safeSourceUrl(page.url);
    if (!sourceUrl) continue;
    const save = (email: string, score: number, method: EmailObservation["method"]) => {
      if (score > (found.get(email)?.score ?? -999)) found.set(email, { score, sourceUrl, method });
    };

    const decoded = decodeCloudflareEmails(page.text);

    // Highest confidence: an explicit mailto: link. Boost so a footer
    // mailto beats a random text match elsewhere on the page.
    const mailtoRe = /mailto:([^"'?\s>]+)/gi;
    let m: RegExpExecArray | null;
    while ((m = mailtoRe.exec(decoded)) !== null) {
      try {
        const email = sanitizeEmail(decodeURIComponent(m[1]));
        if (!email) continue;
        const s = scoreEmail(email, domain);
        if (s <= -50) continue;
        save(email, s + 4, "mailto");
      } catch {
        // ignore malformed mailto
      }
    }

    const text = normalizeObfuscation(decoded);
    const matches = text.match(EMAIL_RE) ?? [];
    for (const raw of matches) {
      const email = sanitizeEmail(raw);
      if (!email) continue;
      const s = scoreEmail(email, domain);
      if (s <= -50) continue;
      save(email, s, "page_text");
    }
    // Stop early once we have a strong on-domain hit.
    if ([...found.values()].some((v) => v.score >= 7)) break;
  }

  if (found.size === 0) return null;
  const best = [...found.entries()].sort((a, b) => b[1].score - a[1].score)[0];
  return best[1].score > -50
    ? {
        email: best[0],
        sourceUrl: best[1].sourceUrl,
        method: best[1].method,
        observedAt: new Date().toISOString(),
      }
    : null;
}

async function resolveWebsite(
  lovableKey: string,
  mapsKey: string,
  placeId: string,
): Promise<string | null> {
  try {
    const res = await fetch(`${MAPS_GATEWAY}/places/v1/places/${placeId}`, {
      headers: {
        Authorization: `Bearer ${lovableKey}`,
        "X-Connection-Api-Key": mapsKey,
        "X-Goog-FieldMask": "websiteUri",
      },
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { websiteUri?: string };
    return j.websiteUri ?? null;
  } catch {
    return null;
  }
}

// ---- Find & backfill email contacts for leads that are missing one ----
// Runs in small batches so the UI can loop until `remaining` reaches 0.
export const enrichLeadEmails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ batch: z.number().int().min(1).max(20).default(8) }).parse(data ?? {}),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const lovableKey = process.env.LOVABLE_API_KEY;
    const mapsKey = process.env.GOOGLE_MAPS_API_KEY;

    // Leads with no email but something to scan (website or a Places id),
    // excluding any we've already scanned so we never re-scan dead sites.
    const { data: rows, error: readError } = await supabase
      .from("leads")
      .select("id, org_id, website, google_place_id, updated_at")
      .is("deleted_at", null)
      .is("email_scanned_at", null)
      .or("email.is.null,email.eq.")
      .limit(500);
    if (readError) throw new Error("Leads could not be read for email scanning.");

    const candidates = (rows ?? []).filter((r) => r.website || r.google_place_id);
    const remainingBefore = candidates.length;
    const batch = candidates.slice(0, data.batch);

    let found = 0;
    const now = new Date().toISOString();
    for (const lead of batch) {
      let website = lead.website;
      if (!website && lead.google_place_id && lovableKey && mapsKey) {
        website = await resolveWebsite(lovableKey, mapsKey, lead.google_place_id);
      }
      const observation = website ? await findEmailOnSite(website) : null;
      // Mark as scanned regardless of outcome so we don't scan it again.
      const { data: saved, error: saveError } = await supabase
        .from("leads")
        .update({
          ...(website ? { website } : {}),
          ...(observation ? { email: observation.email } : {}),
          email_scanned_at: now,
        })
        .eq("id", lead.id)
        .eq("org_id", lead.org_id)
        .eq("updated_at", lead.updated_at)
        .is("deleted_at", null)
        .or("email.is.null,email.eq.")
        .select("id")
        .maybeSingle();
      if (saveError) throw new Error("Email scan could not be saved. Retry later.");
      if (saved && observation) {
        found++;
        // Evidence is an observation, never a claim of delivery or buyer authority.
        const { error: sourceError } = await supabase.from("activity_logs").insert({
          org_id: lead.org_id,
          lead_id: lead.id,
          actor_id: userId,
          action: "lead_email_observed",
          detail: "Email observed on a source page",
          metadata: {
            email: observation.email,
            source_url: observation.sourceUrl,
            observed_at: observation.observedAt,
            method: observation.method,
          },
        });
        if (sourceError)
          throw new Error(
            "Email saved, but source history could not be saved. Verification remains unknown.",
          );
      }
    }

    return {
      scanned: batch.length,
      found,
      remaining: Math.max(0, remainingBefore - batch.length),
    };
  });

// ---- How many leads still need an email (for progress display) ----
export const countLeadsMissingEmail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // Let the database count instead of downloading every row.
    const { count } = await context.supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .is("deleted_at", null)
      .is("email_scanned_at", null)
      .or("email.is.null,email.eq.")
      .or("website.not.is.null,google_place_id.not.is.null");
    return { count: count ?? 0 };
  });

// ---- Reset "already scanned" flag on leads still missing an email ----
// The scraper improved — let the user re-run it against sites the old
// version gave up on.
export const rescanMissingEmails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: rows, error } = await context.supabase
      .from("leads")
      .update({ email_scanned_at: null })
      .is("deleted_at", null)
      .not("email_scanned_at", "is", null)
      .or("email.is.null,email.eq.")
      .select("id");
    if (error) throw new Error(error.message);
    return { reset: rows?.length ?? 0 };
  });
