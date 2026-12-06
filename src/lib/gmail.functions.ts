import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logActivity } from "@/lib/activity";

const GATEWAY_URL = "https://gmail.googleapis.com/gmail/v1";

// ---- Enumerate every connected Gmail inbox ----
// Inboxes are connected in Settings with the user's own Google OAuth client.
// `key` is the account id; gmailFetch() swaps it for a fresh access token.
async function gmailKeys(): Promise<{ id: string; key: string }[]> {
  const { listGmailAccounts } = await import("@/server/gmail-oauth.server");
  return (await listGmailAccounts()).map((a) => ({ id: a.id, key: a.id }));
}

async function gmailFetch(input: string | URL, init?: RequestInit): Promise<Response> {
  const { gmailFetch: run } = await import("@/server/gmail-oauth.server");
  return run(input, init);
}

/** Marker that Gmail is handled locally (the hosted version needed a gateway key here). */
const GMAIL_LOCAL_AUTH = "local-oauth";

function base64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(input: string): string {
  try {
    const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(b64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return "";
  }
}

// Base64 (standard, not url-safe) of a UTF-8 string.
function base64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
}

// Email headers must be pure ASCII — non-ASCII (em dash, curly quotes, etc.)
// must be sent as an RFC 2047 encoded-word, or clients render mojibake
// like "Ã¢Â€Â—". ASCII-only values are passed through untouched.
function encodeHeaderWord(value: string): string {
  // eslint-disable-next-line no-control-regex -- ASCII range check by design
  if (/^[\x00-\x7F]*$/.test(value)) return value;
  return `=?UTF-8?B?${base64Utf8(value)}?=`;
}

function buildRawEmail(opts: { to: string; subject: string; body: string }): string {
  const isHtml = /<[a-z][\s\S]*>/i.test(opts.body);
  const contentType = isHtml ? 'text/html; charset="UTF-8"' : 'text/plain; charset="UTF-8"';
  // Base64-encode the body so 8-bit UTF-8 characters travel intact.
  const bodyB64 = base64Utf8(opts.body).replace(/(.{76})/g, "$1\r\n");
  const lines = [
    `To: ${opts.to}`,
    `Subject: ${encodeHeaderWord(opts.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: ${contentType}`,
    "Content-Transfer-Encoding: base64",
    "",
    bodyB64,
  ];
  return base64Url(lines.join("\r\n"));
}

async function fetchProfile(
  gmailAuth: string,
  gmailKey: string,
): Promise<{ email: string | null; error: string | null }> {
  try {
    const res = await gmailFetch(`${GATEWAY_URL}/users/me/profile`, {
      headers: {
        "X-Connection-Api-Key": gmailKey,
      },
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 200);
      // Gmail reports per-minute quota limits as 403 (rateLimitExceeded /
      // "Quota exceeded"), which is not an authorization problem.
      const rateLimited = res.status === 429 || /quota exceeded|rate ?limit/i.test(detail);
      const reason = rateLimited
        ? "Rate limited by Gmail — this clears on its own in a minute or two."
        : res.status === 401 || res.status === 403
          ? "Authorization expired or revoked — reconnect this inbox."
          : `Gmail returned ${res.status}.`;
      return { email: null, error: detail ? `${reason} (${detail})` : reason };
    }
    const j = (await res.json()) as { emailAddress?: string };
    return { email: j.emailAddress ?? null, error: null };
  } catch (e) {
    return {
      email: null,
      error: `Could not reach Gmail: ${e instanceof Error ? e.message : "network error"}`,
    };
  }
}

// ---- List all connected Gmail inboxes (for send-from + reading Meets) ----
export const getGmailAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const gmailAuth = GMAIL_LOCAL_AUTH;
    if (!gmailAuth) return [] as { id: string; email: string; ok: boolean; error: string | null }[];
    const keys = await gmailKeys();
    const accounts = await Promise.all(
      keys.map(async (k) => {
        const p = await fetchProfile(gmailAuth, k.key);
        return {
          id: k.id,
          email: p.email ?? "Connected inbox",
          ok: p.error === null,
          error: p.error,
        };
      }),
    );
    return accounts;
  });

const sendSchema = z.object({
  org_id: z.string().uuid(),
  lead_id: z.string().uuid().nullable().optional(),
  to: z.string().trim().email(),
  subject: z.string().trim().min(1).max(300),
  body: z.string().min(1).max(50000),
  // Which connected inbox to send from (connector env key id).
  from_account: z.string().max(60).nullable().optional(),
  // Explicit user intent to re-send to an address we've already emailed.
  force_resend: z.boolean().optional(),
});

// Normalize an email for dedupe: lowercase + strip Gmail dot/plus variants.
function normEmail(raw: string): string {
  const e = raw.trim().toLowerCase();
  const [local, domain] = e.split("@");
  if (!domain) return e;
  const base = local.split("+")[0];
  if (domain === "gmail.com" || domain === "googlemail.com") {
    return `${base.replace(/\./g, "")}@gmail.com`;
  }
  return `${base}@${domain}`;
}

// Per-account 429 pause map, in-memory. Survives within a single worker.
const accountPausedUntil = new Map<string, number>();

export function getPausedAccounts(): { id: string; until: number }[] {
  const now = Date.now();
  return Array.from(accountPausedUntil.entries())
    .filter(([, until]) => until > now)
    .map(([id, until]) => ({ id, until }));
}

// ---- Send an email through a connected Gmail account ----
export const sendGmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => sendSchema.parse(data))
  .handler(async ({ context, data }) => {
    const gmailAuth = GMAIL_LOCAL_AUTH;
    const keys = await gmailKeys();
    if (!gmailAuth || keys.length === 0) {
      throw new Error("Gmail is not connected. Connect Gmail to send emails.");
    }

    // Account protection: caps, cooldown and the 5-minute pacing gap.
    const { assertCanSend } = await import("@/server/send-guard.server");
    await assertCanSend(context.supabase, data.org_id);

    const chosen = keys.find((k) => k.id === data.from_account) ?? keys[0];

    // Rate-limit gate: if this inbox was told to back off by Google, honor it.
    const pausedUntil = accountPausedUntil.get(chosen.id) ?? 0;
    if (pausedUntil > Date.now()) {
      const mins = Math.max(1, Math.ceil((pausedUntil - Date.now()) / 60_000));
      throw new Error(`Gmail is rate-limited on this inbox. Try again in ~${mins} min.`);
    }

    // Server-side dedupe: if we've already emailed this address on this org and
    // the caller didn't explicitly ask to resend, refuse. Prevents accidental
    // duplicate outreach to contacts that own multiple stores.
    if (!data.force_resend) {
      const targetNorm = normEmail(data.to);
      const { data: prior } = await context.supabase
        .from("activity_logs")
        .select("id, detail")
        .eq("org_id", data.org_id)
        .eq("action", "email_sent")
        .ilike("detail", `%${targetNorm.split("@")[0]}%${targetNorm.split("@")[1]}%`)
        .limit(50);
      const hit = (prior ?? []).some((row) => {
        const m = (row.detail ?? "").match(/→\s*([^\s]+@[^\s]+)/);
        if (!m) return false;
        return normEmail(m[1]) === targetNorm;
      });
      if (hit) {
        throw new Error(`Already emailed ${data.to} before. Use "Resend" to send again.`);
      }
    }

    const raw = buildRawEmail({
      to: data.to,
      subject: data.subject,
      body: data.body,
    });

    const res = await gmailFetch(`${GATEWAY_URL}/users/me/messages/send`, {
      method: "POST",
      headers: {
        "X-Connection-Api-Key": chosen.key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ raw }),
    });

    if (!res.ok) {
      const text = await res.text();
      if (res.status === 403 && /insufficient/i.test(text)) {
        throw new Error("Gmail send permission is missing. Reconnect Gmail with send access.");
      }
      if (res.status === 429) {
        // Parse "Retry after 2026-07-23T05:10:26.637Z" from Google's body.
        let until = Date.now() + 60 * 60 * 1000; // default: 1h back-off
        const isoMatch = text.match(/Retry after (\d{4}-\d{2}-\d{2}T[\d:.]+Z)/);
        if (isoMatch) {
          const t = Date.parse(isoMatch[1]);
          if (Number.isFinite(t)) until = t;
        } else {
          const retryAfter = res.headers.get("Retry-After");
          if (retryAfter) {
            const secs = Number(retryAfter);
            if (Number.isFinite(secs)) until = Date.now() + secs * 1000;
          }
        }
        accountPausedUntil.set(chosen.id, until);
        throw new Error(
          `Gmail is rate-limited on this inbox. Paused sending until ${new Date(until).toLocaleTimeString()}.`,
        );
      }
      throw new Error(`Gmail send failed (${res.status}): ${text.slice(0, 240)}`);
    }

    // Successful send — clear any stale pause.
    accountPausedUntil.delete(chosen.id);

    const { supabase, userId } = context;
    if (data.lead_id) {
      const patch: { last_contact_at: string; status?: "contacted" } = {
        last_contact_at: new Date().toISOString(),
      };
      // Sending outreach moves an untouched lead into "Contacted".
      const { data: cur } = await supabase
        .from("leads")
        .select("status")
        .eq("id", data.lead_id)
        .maybeSingle();
      if (cur && ["new_lead", "researching", "ready_to_contact"].includes(cur.status)) {
        patch.status = "contacted";
      }
      await supabase.from("leads").update(patch).eq("id", data.lead_id);
    }
    await logActivity(supabase, {
      org_id: data.org_id,
      lead_id: data.lead_id ?? null,
      actor_id: userId,
      action: "email_sent",
      detail: `${data.subject} → ${data.to}`,
    });

    return { ok: true as const };
  });

// ---- Report per-inbox rate-limit status ----
export const getSendStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    return { paused: getPausedAccounts() };
  });

// ---------------- Google Meet detection ----------------

export type DetectedMeeting = {
  id: string;
  account: string; // inbox email the invite was found in
  subject: string;
  from: string;
  meetLink: string;
  whenISO: string | null;
  whenText: string | null;
  snippet: string;
  lead_id: string | null;
  lead_name: string | null;
};

const MEET_RE = /https:\/\/meet\.google\.com\/[a-z0-9-]+/i;

// Free/shared email providers — never link a Meet invite to a lead by these.
const GENERIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "google.com",
  "calendar-notification.google.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "ymail.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
]);

const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

// US timezone abbreviations → offset from UTC (hours).
const TZ_OFFSETS: Record<string, number> = {
  EDT: -4,
  EST: -5,
  CDT: -5,
  CST: -6,
  MDT: -6,
  MST: -7,
  PDT: -7,
  PST: -8,
  AKDT: -8,
  AKST: -9,
  HST: -10,
  UTC: 0,
  GMT: 0,
};

// Strip calendar-invite noise ("Invitation from …:", "@ <date/time>") for a
// clean meeting title.
function cleanMeetingTitle(subject: string): string {
  let s = subject.replace(
    /^\s*(updated\s+|canceled:\s*|accepted:\s*)?invitation(\s+from[^:]*)?:\s*/i,
    "",
  );
  s = s.replace(/\s*@\s*(?:[A-Z][a-z]{2},?\s+)?[A-Z][a-z]{2,8}\s+\d{1,2}.*$/i, "").trim();
  return s || subject.trim();
}

// Best-effort extraction of a date/time from an invite. Google Calendar puts
// the full time in the subject ("… @ Sat Jul 11, 2026 11:30am - 12pm (EDT)"),
// so we parse it with the stated timezone applied.
function extractWhen(text: string): { iso: string | null; raw: string | null } {
  // Full: "[Weekday] Mon DD, YYYY H[:MM]am/pm" with an optional (TZ) after it.
  const dt = text.match(
    /(?:[A-Z][a-z]{2,8},?\s+)?([A-Z][a-z]{2,8})\s+(\d{1,2}),?\s+(\d{4})\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i,
  );
  if (dt) {
    const month = MONTHS[dt[1].slice(0, 3).toLowerCase()];
    if (month !== undefined) {
      const day = Number(dt[2]);
      const year = Number(dt[3]);
      let hour = Number(dt[4]) % 12;
      if (/pm/i.test(dt[6])) hour += 12;
      const minute = dt[5] ? Number(dt[5]) : 0;
      // Timezone: prefer an abbreviation appearing right after the time.
      const after = text.slice((dt.index ?? 0) + dt[0].length);
      const tzM =
        after.match(/\(([A-Z]{2,4})\)/) ??
        text.match(/\b(EDT|EST|CDT|CST|MDT|MST|PDT|PST|AKDT|AKST|HST|UTC|GMT)\b/);
      const tzKey = tzM ? tzM[1].toUpperCase() : "EDT";
      const offset = TZ_OFFSETS[tzKey] ?? -4;
      const utcMs = Date.UTC(year, month, day, hour - offset, minute);
      return {
        iso: new Date(utcMs).toISOString(),
        raw: dt[0].replace(/^[A-Za-z]{3},?\s+/, "").trim(),
      };
    }
  }

  // Fallback: a date without a time ("Mon DD, YYYY"). Anchor to noon in the
  // stated (or Eastern) timezone so it doesn't slip to the previous day.
  const dOnly = text.match(/([A-Z][a-z]{2,8})\s+(\d{1,2}),?\s+(\d{4})/);
  if (dOnly) {
    const month = MONTHS[dOnly[1].slice(0, 3).toLowerCase()];
    if (month !== undefined) {
      const tzM = text.match(/\b(EDT|EST|CDT|CST|MDT|MST|PDT|PST|AKDT|AKST|HST|UTC|GMT)\b/);
      const offset = TZ_OFFSETS[(tzM?.[1] ?? "EDT").toUpperCase()] ?? -4;
      const utcMs = Date.UTC(Number(dOnly[3]), month, Number(dOnly[2]), 12 - offset, 0);
      return { iso: new Date(utcMs).toISOString(), raw: dOnly[0].trim() };
    }
  }
  return { iso: null, raw: null };
}

type GmailPart = {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
};

function collectText(part: GmailPart | undefined): string {
  if (!part) return "";
  let out = "";
  if (part.body?.data && (part.mimeType === "text/plain" || part.mimeType === "text/html")) {
    out += decodeBase64Url(part.body.data);
  }
  for (const p of part.parts ?? []) out += "\n" + collectText(p);
  return out;
}

// ---- Detect upcoming Google Meet invites across all connected inboxes ----
export const getUpcomingMeetings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<DetectedMeeting[]> => {
    const gmailAuth = GMAIL_LOCAL_AUTH;
    const keys = await gmailKeys();
    if (!gmailAuth || keys.length === 0) return [];

    // Load leads once so we can link an invite to a matching lead by email/domain.
    const { data: leadRows } = await context.supabase
      .from("leads")
      .select("id, business_name, email, website")
      .is("deleted_at", null);
    const leadByEmail = new Map<string, { id: string; name: string }>();
    const leadByDomain = new Map<string, { id: string; name: string }>();
    for (const l of leadRows ?? []) {
      if (l.email) leadByEmail.set(l.email.toLowerCase(), { id: l.id, name: l.business_name });
      const domSrc = l.email?.split("@")[1] || l.website || "";
      const dom = domSrc
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .split("/")[0]
        .toLowerCase();
      // Only index business domains. Generic providers (gmail.com, etc.) are
      // shared by unrelated leads/organizers and would mis-link invites
      // (e.g. "Sterling Vape Shop" onto "The Glass Vault"'s Meet).
      if (dom && !GENERIC_EMAIL_DOMAINS.has(dom)) {
        leadByDomain.set(dom, { id: l.id, name: l.business_name });
      }
    }

    const now = Date.now();
    const results: DetectedMeeting[] = [];

    for (const acct of keys) {
      const accountEmail = (await fetchProfile(gmailAuth, acct.key)).email ?? "Connected inbox";
      let listRes: Response;
      try {
        listRes = await gmailFetch(
          `${GATEWAY_URL}/users/me/messages?maxResults=25&q=${encodeURIComponent(
            "meet.google.com newer_than:45d",
          )}`,
          {
            headers: {
              "X-Connection-Api-Key": acct.key,
            },
          },
        );
      } catch {
        continue;
      }
      if (!listRes.ok) continue;
      const list = (await listRes.json()) as { messages?: { id: string }[] };
      const ids = (list.messages ?? []).slice(0, 15).map((m) => m.id);

      const messages = await Promise.all(
        ids.map(async (id) => {
          try {
            const r = await gmailFetch(`${GATEWAY_URL}/users/me/messages/${id}?format=full`, {
              headers: {
                "X-Connection-Api-Key": acct.key,
              },
            });
            if (!r.ok) return null;
            return (await r.json()) as {
              id: string;
              snippet?: string;
              internalDate?: string;
              payload?: GmailPart & { headers?: { name: string; value: string }[] };
            };
          } catch {
            return null;
          }
        }),
      );

      for (const msg of messages) {
        if (!msg) continue;
        const headers = msg.payload?.headers ?? [];
        const subject =
          headers.find((h) => h.name.toLowerCase() === "subject")?.value ?? "(no subject)";
        const from = headers.find((h) => h.name.toLowerCase() === "from")?.value ?? "";
        const text = collectText(msg.payload) + "\n" + (msg.snippet ?? "");
        const meet = text.match(MEET_RE);
        if (!meet) continue;
        // The subject carries the full "@ <date> <time> (TZ)" — parse it first.
        const { iso, raw } = extractWhen(subject + "\n" + text);

        // Upcoming only: keep future meetings, or recent invites (last 3d) whose
        // time we couldn't parse (likely still upcoming).
        const receivedMs = msg.internalDate ? Number(msg.internalDate) : now;
        if (iso) {
          if (new Date(iso).getTime() < now - 60 * 60 * 1000) continue;
        } else if (now - receivedMs > 3 * 24 * 60 * 60 * 1000) {
          continue;
        }

        // Try to link to a lead — exact email first, then business domain.
        // Never match on generic/free provider domains.
        const fromEmail = (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();
        const fromDomain = fromEmail.split("@")[1] ?? "";
        const matched =
          leadByEmail.get(fromEmail) ??
          (fromDomain && !GENERIC_EMAIL_DOMAINS.has(fromDomain)
            ? leadByDomain.get(fromDomain)
            : undefined) ??
          null;

        results.push({
          id: msg.id,
          account: accountEmail,
          subject: cleanMeetingTitle(subject),
          from:
            from
              .replace(/<[^>]+>/, "")
              .replace(/"/g, "")
              .trim() || fromEmail,
          meetLink: meet[0],
          whenISO: iso,
          whenText: raw,
          snippet: (msg.snippet ?? "").slice(0, 160),
          lead_id: matched?.id ?? null,
          lead_name: matched?.name ?? null,
        });
      }
    }

    // Sort by soonest known time first, undated last.
    results.sort((a, b) => {
      const ta = a.whenISO ? new Date(a.whenISO).getTime() : Number.POSITIVE_INFINITY;
      const tb = b.whenISO ? new Date(b.whenISO).getTime() : Number.POSITIVE_INFINITY;
      return ta - tb;
    });
    // De-dupe by meet link.
    const seen = new Set<string>();
    return results.filter((r) => {
      if (seen.has(r.meetLink)) return false;
      seen.add(r.meetLink);
      return true;
    });
  });

// ---------------- Import a meeting into tasks + pipeline ----------------

const importMeetingSchema = z.object({
  org_id: z.string().uuid(),
  lead_id: z.string().uuid().nullable().optional(),
  subject: z.string().trim().min(1).max(300).default("Google Meet"),
  meetLink: z.string().trim().url().max(400),
  whenISO: z.string().nullable().optional(),
  whenText: z.string().max(200).nullable().optional(),
});

// Idempotent: creates a "meeting" task for a Meet link (dedupe by link) and
// moves any linked lead into the "Meeting Scheduled" stage.
export const importMeeting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => importMeetingSchema.parse(data))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;

    // If a task already references this Meet link, don't duplicate it —
    // just refresh its title (and time) to match what we detected.
    const { data: existing } = await supabase
      .from("tasks")
      .select("id, title, due_date")
      .eq("task_type", "meeting")
      .ilike("notes", `%${data.meetLink}%`)
      .limit(1);
    if (existing && existing.length > 0) {
      const cur = existing[0];
      const patch: { title?: string; due_date?: string | null } = {};
      if (data.subject && data.subject !== cur.title) patch.title = data.subject;
      if (data.whenISO && data.whenISO !== cur.due_date) patch.due_date = data.whenISO;
      if (Object.keys(patch).length > 0) {
        await supabase.from("tasks").update(patch).eq("id", cur.id);
      }
      return { ok: true as const, created: false, taskId: cur.id };
    }

    const { data: row, error } = await supabase
      .from("tasks")
      .insert({
        org_id: data.org_id,
        lead_id: data.lead_id ?? null,
        title: data.subject,
        task_type: "meeting",
        priority: "high",
        status: "open",
        due_date: data.whenISO || null,
        notes: `Google Meet: ${data.meetLink}${data.whenText ? `\nWhen: ${data.whenText}` : ""}`,
        created_by: userId,
        is_demo: false,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    if (data.lead_id) {
      await supabase
        .from("leads")
        .update({ status: "meeting_scheduled" })
        .eq("id", data.lead_id)
        .in("status", ["new_lead", "researching", "ready_to_contact", "contacted", "replied"]);
    }

    await logActivity(supabase, {
      org_id: data.org_id,
      lead_id: data.lead_id ?? null,
      actor_id: userId,
      action: "task_created",
      detail: `Meeting: ${data.subject}`,
    });

    return { ok: true as const, created: true, taskId: row.id };
  });

// ---------------- Scan inbound replies from leads ----------------

export type ReplyHit = {
  lead_id: string;
  business_name: string;
  email: string;
  account: string;
  when: string | null;
  moved: boolean;
};

// Statuses that a reply should advance to "replied". Anything further along
// (meeting_scheduled, negotiating, customer, etc.) is left untouched.
const REPLY_ADVANCEABLE = new Set(["new_lead", "researching", "ready_to_contact", "contacted"]);

// Statuses where a pricing/terms discussion should promote to "negotiating".
const NEGOTIATION_ADVANCEABLE = new Set([
  "new_lead",
  "researching",
  "ready_to_contact",
  "contacted",
  "replied",
  "interested",
  "meeting_scheduled",
  "sample_sent",
]);

// Strong signals — a single hit is enough to classify as negotiation.
const NEGOTIATION_STRONG = [
  "purchase order",
  "po #",
  "po number",
  "moq",
  "net 30",
  "net 15",
  "net 60",
  "wholesale price",
  "quote for",
  "invoice",
  "please send an invoice",
];
// Auto-reply signals — out-of-office / autoresponder messages should never
// advance a lead to "replied" (and should undo a previous false advance).
const AUTO_REPLY_KEYWORDS = [
  "out of office",
  "out of the office",
  "automatic reply",
  "auto-reply",
  "autoreply",
  "auto reply",
  "autoresponder",
  "auto-responder",
  "i am currently away",
  "i'm currently away",
  "currently out of",
  "on vacation",
  "on annual leave",
  "away from the office",
  "away from my desk",
  "limited access to email",
  "limited access to e-mail",
  "will return on",
  "returning to the office",
  "this is an automated response",
  "this is an automated message",
  "do not reply to this",
  "delivery status notification",
  "undeliverable",
  "mail delivery subsystem",
];
const AUTO_REPLY_HEADER_NAMES = new Set([
  "auto-submitted",
  "x-autorespond",
  "x-autoreply",
  "x-auto-response-suppress",
  "precedence",
]);

export function isAutoReplyMessage(payload: unknown, bodyText: string): boolean {
  // 1) Header-based detection (Auto-Submitted, X-Autorespond, Precedence: auto_reply/bulk/junk).
  const walk = (node: any): boolean => {
    if (!node || typeof node !== "object") return false;
    const headers: any[] = Array.isArray(node.headers) ? node.headers : [];
    for (const h of headers) {
      const name = String(h?.name ?? "").toLowerCase();
      const value = String(h?.value ?? "").toLowerCase();
      if (!AUTO_REPLY_HEADER_NAMES.has(name)) continue;
      if (name === "precedence") {
        if (
          value.includes("auto_reply") ||
          value.includes("bulk") ||
          value.includes("junk") ||
          value.includes("list")
        )
          return true;
      } else if (name === "auto-submitted") {
        if (value && value !== "no") return true;
      } else {
        return true; // presence of x-autorespond / x-autoreply / x-auto-response-suppress
      }
    }
    const parts: any[] = Array.isArray(node.parts) ? node.parts : [];
    return parts.some(walk);
  };
  if (walk(payload)) return true;
  // 2) Body keyword detection.
  const low = bodyText.toLowerCase();
  return AUTO_REPLY_KEYWORDS.some((k) => low.includes(k));
}

// Weak signals — need 2+ to promote (avoids false positives on chit-chat).
const NEGOTIATION_WEAK = [
  "price",
  "pricing",
  "discount",
  "terms",
  "payment",
  "bulk",
  "case pack",
  "pallet",
  "margin",
  "contract",
  "agreement",
  "distributor",
  "distribution",
  "ship to",
  "shipping to",
  "lead time",
  "sample",
  "minimum order",
  "per unit",
  "per case",
  "cost per",
];

// Walk a Gmail payload tree and return the best plain-text body we can find.
function extractPlainText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const p = payload as {
    mimeType?: string;
    body?: { data?: string };
    parts?: unknown[];
  };
  if (p.body?.data && (!p.mimeType || p.mimeType.startsWith("text/"))) {
    const decoded = decodeBase64Url(p.body.data);
    if (p.mimeType === "text/html") return decoded.replace(/<[^>]+>/g, " ");
    return decoded;
  }
  if (Array.isArray(p.parts) && p.parts.length) {
    const plain = p.parts.find((x) => (x as { mimeType?: string }).mimeType === "text/plain");
    if (plain) {
      const t = extractPlainText(plain);
      if (t) return t;
    }
    const html = p.parts.find((x) => (x as { mimeType?: string }).mimeType === "text/html");
    if (html) {
      const t = extractPlainText(html);
      if (t) return t;
    }
    for (const part of p.parts) {
      const t = extractPlainText(part);
      if (t) return t;
    }
  }
  return "";
}

// Reads all connected inboxes for replies coming FROM lead email addresses and
// advances matching leads to "replied" (or "negotiating" when a pricing/terms
// discussion is detected). Also sweeps every connected inbox for bounce
// notifications and flips matching leads to "bounced" so the pipeline reflects
// what actually made it through Gmail.
export const scanEmailReplies = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ org_id: z.string().uuid() }).parse(data))
  .handler(
    async ({
      context,
      data,
    }): Promise<{
      scanned: number;
      hits: ReplyHit[];
      bounced: number;
      negotiations: number;
      auto_replies: number;
    }> => {
      const gmailAuth = GMAIL_LOCAL_AUTH;
      const keys = await gmailKeys();
      if (!gmailAuth || keys.length === 0)
        return { scanned: 0, hits: [], bounced: 0, negotiations: 0, auto_replies: 0 };

      const { supabase, userId } = context;

      // Focus on leads we've actually reached out to. Page through all
      // contacted-with-email leads so bounces across the entire outreach
      // history get picked up.
      type ScanLead = {
        id: string;
        business_name: string;
        email: string | null;
        status: string;
        last_contact_at: string | null;
      };
      const leads: ScanLead[] = [];
      const PAGE = 1000;
      for (let i = 0; i < 10; i++) {
        const fromIdx = i * PAGE;
        const { data: batch } = await supabase
          .from("leads")
          .select("id, business_name, email, status, last_contact_at")
          .is("deleted_at", null)
          .not("email", "is", null)
          .not("last_contact_at", "is", null)
          .order("last_contact_at", { ascending: false })
          .range(fromIdx, fromIdx + PAGE - 1);
        const rows = ((batch ?? []) as ScanLead[]).filter((l) => l.email);
        leads.push(...rows);
        if (rows.length < PAGE) break;
      }
      if (leads.length === 0)
        return { scanned: 0, hits: [], bounced: 0, negotiations: 0, auto_replies: 0 };

      // Respect dismissed support messages and preserve explicitly handled replies.
      const ignored = new Set<string>();
      const handled = new Set<string>();
      const seenReplyStates = new Set<string>();
      for (let offset = 0; ; offset += 1000) {
        const { data: ignoredRows, error: ignoredError } = await supabase
          .from("activity_logs")
          .select("lead_id, action")
          .eq("org_id", data.org_id)
          .in("action", ["reply_ignored", "reply_handled", "reply_unhandled"])
          .order("created_at", { ascending: false })
          .range(offset, offset + 999);
        if (ignoredError) throw new Error(ignoredError.message);
        for (const row of ignoredRows ?? []) {
          if (!row.lead_id || seenReplyStates.has(row.lead_id)) continue;
          seenReplyStates.add(row.lead_id);
          if (row.action === "reply_ignored") ignored.add(row.lead_id);
          if (row.action === "reply_handled") handled.add(row.lead_id);
        }
        if ((ignoredRows ?? []).length < 1000) break;
      }

      // ============ One pass over each inbox's new mail ============
      // Read only mail received since the last scan (the first scan looks back
      // 60 days), sort bounce notices from ordinary mail, and match senders to
      // leads. This replaces one Gmail search per lead per inbox on every scan,
      // which took minutes and ran into Gmail's per-minute quota.
      const { classifyMessage, inboundRangeQuery, loadScanState, mapLimit, withRetry } =
        await import("@/lib/reply-scan");
      const { getSetting, setSetting } = await import("@/server/settings/settings.server");
      const leadsByEmail = new Set(leads.map((l) => (l.email as string).trim().toLowerCase()));
      const accountEmails = await Promise.all(
        keys.map(async (k) => (await fetchProfile(gmailAuth, k.key)).email),
      );
      const bouncedEmails = new Set<string>();
      type Found = {
        account: string;
        when: string | null;
        msgId: string;
        keyIdx: number;
        ts: number;
      };
      const latestByEmail = new Map<string, Found>();
      const scanStarted = Math.floor(Date.now() / 1000);
      const FIRST_SCAN_DAYS = 60;
      const OVERLAP_SEC = 10 * 60;
      const MAX_PAGES = 20; // up to 2,000 messages per inbox per scan

      for (let ki = 0; ki < keys.length; ki++) {
        const acct = keys[ki];
        const own = (accountEmails[ki] ?? acct.id).toLowerCase();
        const cursorKey = `gmail.reply_scan_after.${acct.id}` as const;
        let pagesLeft = MAX_PAGES;

        // Read inbound mail in (after, before), newest first. Returns whether
        // the whole range was read and the oldest time (seconds) that every
        // newer message has been read up to, so a cut-short pass can resume.
        const scanRange = async (
          after: number,
          before?: number,
        ): Promise<{ complete: boolean; doneDownTo: number | null }> => {
          const q = inboundRangeQuery(after, before);
          let pageToken: string | undefined;
          let doneDownTo: number | null = null;
          while (pagesLeft > 0) {
            pagesLeft--;
            let listRes: Response;
            try {
              listRes = await withRetry(() =>
                gmailFetch(
                  `${GATEWAY_URL}/users/me/messages?maxResults=100&q=${encodeURIComponent(q)}` +
                    (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""),
                  { headers: { "X-Connection-Api-Key": acct.key } },
                ),
              );
            } catch {
              return { complete: false, doneDownTo };
            }
            if (!listRes.ok) {
              console.warn(`[reply-scan] ${acct.id}: list failed (${listRes.status})`);
              return { complete: false, doneDownTo };
            }
            const listJson = (await listRes.json()) as {
              messages?: { id: string }[];
              nextPageToken?: string;
            };
            let misses = 0;
            let pageOldest: number | null = null;
            await mapLimit(listJson.messages ?? [], 3, async (m) => {
              try {
                const mr = await withRetry(() =>
                  gmailFetch(
                    `${GATEWAY_URL}/users/me/messages/${m.id}?format=metadata` +
                      `&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=X-Failed-Recipients`,
                    { headers: { "X-Connection-Api-Key": acct.key } },
                  ),
                );
                // A message deleted between list and read is fine to skip.
                if (mr.status === 404) return;
                if (!mr.ok) {
                  misses++;
                  return;
                }
                const mj = (await mr.json()) as {
                  snippet?: string;
                  internalDate?: string;
                  payload?: { headers?: { name?: string; value?: string }[] };
                };
                const ts = Number(mj.internalDate ?? 0);
                if (ts > 0) {
                  const sec = Math.floor(ts / 1000);
                  pageOldest = pageOldest === null ? sec : Math.min(pageOldest, sec);
                }
                const msg = classifyMessage(mj.payload?.headers ?? [], mj.snippet ?? "");
                if (msg.kind === "bounce") {
                  for (const e of msg.failed) bouncedEmails.add(e);
                  return;
                }
                if (msg.kind !== "mail" || msg.from === own || !leadsByEmail.has(msg.from)) return;
                const prev = latestByEmail.get(msg.from);
                if (!prev || ts > prev.ts)
                  latestByEmail.set(msg.from, {
                    account: accountEmails[ki] ?? "Connected inbox",
                    when: ts ? new Date(ts).toISOString() : null,
                    msgId: m.id,
                    keyIdx: ki,
                    ts,
                  });
              } catch {
                misses++;
              }
            });
            if (misses > 0) {
              // Usually Gmail's per-minute limit: stop and resume next scan.
              console.warn(`[reply-scan] ${acct.id}: ${misses} reads refused; resuming next scan`);
              return { complete: false, doneDownTo };
            }
            if (pageOldest !== null) doneDownTo = pageOldest;
            pageToken = listJson.nextPageToken;
            if (!pageToken) return { complete: true, doneDownTo };
          }
          return { complete: false, doneDownTo };
        };

        const state = loadScanState(await getSetting(cursorKey), scanStarted, FIRST_SCAN_DAYS);
        // 1. New mail since the last finished scan.
        if (state.through < scanStarted) {
          const r = await scanRange(state.through - OVERLAP_SEC);
          if (r.complete) {
            state.through = scanStarted;
          } else if (!state.gap && r.doneDownTo !== null) {
            // Newest part read; keep the unread middle as the gap to finish.
            state.gap = { lo: state.through - OVERLAP_SEC, hi: r.doneDownTo };
            state.through = scanStarted;
          }
        }
        // 2. Finish older mail a previous scan didn't get to (first 60 days, or after a limit).
        if (state.gap && state.through === scanStarted && pagesLeft > 0) {
          const r = await scanRange(state.gap.lo, state.gap.hi + 1);
          if (r.complete) state.gap = undefined;
          else if (r.doneDownTo !== null) state.gap.hi = r.doneDownTo;
        }
        await setSetting(cursorKey, JSON.stringify(state));
      }

      // Match bounced addresses back to leads and flip status.
      let bouncedCount = 0;
      const nowBounced = new Set<string>();
      if (bouncedEmails.size > 0) {
        const emailList = Array.from(bouncedEmails);
        for (let i = 0; i < emailList.length; i += 200) {
          const slice = emailList.slice(i, i + 200);
          const { data: matched } = await supabase
            .from("leads")
            .select("id, business_name, email, status, org_id")
            .in("email", slice)
            .is("deleted_at", null);
          for (const l of (matched ?? []) as {
            id: string;
            business_name: string;
            email: string | null;
            status: string;
            org_id: string;
          }[]) {
            if (l.status === "customer" || l.status === "bounced") continue;
            await supabase.from("leads").update({ status: "bounced" }).eq("id", l.id);
            await logActivity(supabase, {
              org_id: l.org_id,
              lead_id: l.id,
              actor_id: userId,
              action: "email_bounced",
              detail: `Bounce detected for ${l.email}`,
            });
            bouncedCount++;
            nowBounced.add(l.id);
          }
        }
      }

      // ============ Reply + negotiation detection ============
      const hits: ReplyHit[] = [];
      let negotiations = 0;
      let autoReplies = 0;

      for (const lead of leads) {
        if (nowBounced.has(lead.id) || lead.status === "bounced" || ignored.has(lead.id)) continue;

        const found = latestByEmail.get((lead.email as string).trim().toLowerCase());
        if (!found) continue;

        // Grab the message body, detect auto-replies, and score negotiation keywords.
        let negotiationDetected = false;
        let autoReply = false;
        let unsubscribeAsked = false;
        try {
          const mr = await gmailFetch(
            `${GATEWAY_URL}/users/me/messages/${found.msgId}?format=full`,
            {
              headers: {
                "X-Connection-Api-Key": keys[found.keyIdx].key,
              },
            },
          );
          if (mr.ok) {
            const mj = (await mr.json()) as {
              snippet?: string;
              payload?: unknown;
            };
            const bodyText = extractPlainText(mj.payload) || mj.snippet || "";
            autoReply = isAutoReplyMessage(mj.payload, bodyText);
            const subjectHeader =
              (
                (mj.payload as { headers?: { name?: string; value?: string }[] } | undefined)
                  ?.headers ?? []
              ).find((h) => h.name?.toLowerCase() === "subject")?.value ?? "";
            const { isUnsubscribeRequest } = await import("@/server/mailgun.server");
            unsubscribeAsked = !autoReply && isUnsubscribeRequest(subjectHeader, bodyText);
            if (!autoReply) {
              const low = bodyText.toLowerCase();
              const strong = NEGOTIATION_STRONG.some((k) => low.includes(k));
              const weakHits = NEGOTIATION_WEAK.reduce((n, k) => (low.includes(k) ? n + 1 : n), 0);
              negotiationDetected = strong || weakHits >= 2;
            }
          }
        } catch {
          // negotiation detection is best-effort
        }

        if (unsubscribeAsked) {
          // CAN-SPAM: honor "unsubscribe" replies (the desktop app's emails ask
          // recipients to reply instead of clicking a web link).
          const { normEmail } = await import("@/server/mailgun.server");
          await supabase.from("email_suppressions").upsert(
            {
              org_id: data.org_id,
              email: normEmail(lead.email as string),
              reason: "unsubscribe",
              detail: "Replied asking to unsubscribe",
            },
            { onConflict: "org_id,email" },
          );
          await logActivity(supabase, {
            org_id: data.org_id,
            lead_id: lead.id,
            actor_id: userId,
            action: "email_unsubscribed",
            detail: `${lead.email} replied "unsubscribe" — added to the do-not-email list`,
          });
          continue;
        }

        if (autoReply) {
          autoReplies++;
          // Undo a previous false advance: if this lead was moved to
          // replied/negotiating by an earlier scan and the latest message is
          // an auto-reply, drop it back to "contacted".
          if (
            !handled.has(lead.id) &&
            (lead.status === "replied" || lead.status === "negotiating")
          ) {
            await supabase.from("leads").update({ status: "contacted" }).eq("id", lead.id);
            await logActivity(supabase, {
              org_id: data.org_id,
              lead_id: lead.id,
              actor_id: userId,
              action: "stage_changed",
              detail: `Auto-reply from ${lead.email} — moved back to Contacted`,
            });
          }
          continue;
        }

        let newStatus: string | null = null;
        if (
          negotiationDetected &&
          NEGOTIATION_ADVANCEABLE.has(lead.status) &&
          lead.status !== "customer" &&
          lead.status !== "negotiating"
        ) {
          newStatus = "negotiating";
          negotiations++;
        } else if (REPLY_ADVANCEABLE.has(lead.status)) {
          newStatus = "replied";
        }

        if (newStatus) {
          await supabase
            .from("leads")
            .update({
              status: newStatus as "replied" | "negotiating",
              last_contact_at: found.when ?? new Date().toISOString(),
            })
            .eq("id", lead.id);

          await logActivity(supabase, {
            org_id: data.org_id,
            lead_id: lead.id,
            actor_id: userId,
            action: newStatus === "negotiating" ? "stage_changed" : "email_replied",
            detail:
              newStatus === "negotiating"
                ? `Auto-advanced to Negotiating (pricing discussion detected)`
                : `Reply from ${lead.email}`,
          });
        }

        hits.push({
          lead_id: lead.id,
          business_name: lead.business_name,
          email: lead.email as string,
          account: found.account,
          when: found.when,
          moved: !!newStatus,
        });
      }

      return {
        scanned: leads.length,
        hits,
        bounced: bouncedCount,
        negotiations,
        auto_replies: autoReplies,
      };
    },
  );

// ---- Conversation history with a specific lead across every connected inbox ----
export type ConversationMessage = {
  id: string;
  account: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  snippet: string;
  internalDate: number;
  direction: "in" | "out";
};

export const getConversationWithLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ email: z.string().email() }).parse(d))
  .handler(async ({ data }) => {
    const gmailAuth = GMAIL_LOCAL_AUTH;
    const keys = await gmailKeys();
    if (!gmailAuth || keys.length === 0) return { messages: [] as ConversationMessage[] };
    const targetEmail = data.email.toLowerCase();
    const q = encodeURIComponent(`from:${data.email} OR to:${data.email}`);
    const messages: ConversationMessage[] = [];

    for (const { key } of keys) {
      let account = "";
      try {
        account = (await fetchProfile(gmailAuth, key)).email ?? "";
      } catch {
        // ignore profile lookup failure; message list still works
      }
      const listRes = await gmailFetch(`${GATEWAY_URL}/users/me/messages?q=${q}&maxResults=25`, {
        headers: {
          "X-Connection-Api-Key": key,
        },
      });
      if (!listRes.ok) continue;
      const listJson = (await listRes.json()) as { messages?: { id: string }[] };
      const ids = (listJson.messages ?? []).slice(0, 25);
      for (const m of ids) {
        const mres = await gmailFetch(
          `${GATEWAY_URL}/users/me/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
          {
            headers: {
              "X-Connection-Api-Key": key,
            },
          },
        );
        if (!mres.ok) continue;
        const msg = (await mres.json()) as {
          id: string;
          snippet?: string;
          internalDate?: string;
          payload?: { headers?: { name?: string; value?: string }[] };
        };
        const headers = msg.payload?.headers ?? [];
        const h = (name: string) =>
          headers.find((x) => x.name?.toLowerCase() === name.toLowerCase())?.value ?? "";
        const from = h("From");
        messages.push({
          id: msg.id,
          account,
          from,
          to: h("To"),
          subject: h("Subject"),
          date: h("Date"),
          snippet: msg.snippet ?? "",
          internalDate: Number(msg.internalDate ?? 0),
          direction: from.toLowerCase().includes(targetEmail) ? "in" : "out",
        });
      }
    }
    // dedupe by id (a message can appear in multiple inboxes)
    const uniq = new Map<string, ConversationMessage>();
    for (const m of messages) uniq.set(m.id, m);
    const out = Array.from(uniq.values()).sort((a, b) => b.internalDate - a.internalDate);
    return { messages: out };
  });

// ---------------- Sync Sent folder -> activity_logs ----------------
//
// If the user sent emails to leads outside of this app (or during a period
// when logging failed), the outreach UI won't gray them out. This scans the
// Sent folder of every connected inbox, matches recipient addresses against
// leads in the org, and back-fills email_sent activity so those leads are
// treated as contacted (and float to the bottom / gray out on outreach).
export const syncSentFromGmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ org_id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }): Promise<{ scanned: number; added: number }> => {
    const gmailAuth = GMAIL_LOCAL_AUTH;
    const keys = await gmailKeys();
    if (!gmailAuth || keys.length === 0) return { scanned: 0, added: 0 };

    const { supabase, userId } = context;

    // Load every lead in this org that has an email (chunked).
    type LeadLite = { id: string; email: string | null; status: string };
    const leads: LeadLite[] = [];
    for (let i = 0; i < 20; i++) {
      const fromIdx = i * 1000;
      const { data: batch } = await supabase
        .from("leads")
        .select("id, email, status")
        .eq("org_id", data.org_id)
        .is("deleted_at", null)
        .not("email", "is", null)
        .range(fromIdx, fromIdx + 999);
      const rows = (batch ?? []) as LeadLite[];
      leads.push(...rows);
      if (rows.length < 1000) break;
    }
    if (leads.length === 0) return { scanned: 0, added: 0 };

    const normEmail = (raw: string) => {
      const e = raw.trim().toLowerCase();
      const [local, domain] = e.split("@");
      if (!domain) return e;
      const base = local.split("+")[0];
      if (domain === "gmail.com" || domain === "googlemail.com") {
        return `${base.replace(/\./g, "")}@gmail.com`;
      }
      return `${base}@${domain}`;
    };

    const leadByEmail = new Map<string, LeadLite>();
    for (const l of leads) {
      if (l.email) leadByEmail.set(normEmail(l.email), l);
    }

    // Already-logged sent emails, so we don't double-insert.
    const alreadyLogged = new Set<string>();
    for (let page = 0; ; page++) {
      const pageSize = 1000;
      const from = page * pageSize;
      const { data: logs, error } = await supabase
        .from("activity_logs")
        .select("lead_id")
        .eq("org_id", data.org_id)
        .eq("action", "email_sent")
        .not("lead_id", "is", null)
        .order("created_at", { ascending: false })
        .range(from, from + pageSize - 1);
      if (error) throw new Error(error.message);
      for (const r of logs ?? []) if (r.lead_id) alreadyLogged.add(r.lead_id);
      if ((logs ?? []).length < pageSize) break;
    }

    let scanned = 0;
    // hit: leadId -> { subject, when } (keep latest)
    const hits = new Map<string, { subject: string; when: string; email: string }>();

    for (const { key } of keys) {
      let pageToken: string | undefined;
      let pages = 0;
      // Cap at ~1000 messages/inbox (5 pages of 200) to stay fast.
      while (pages < 5) {
        const url = new URL(`${GATEWAY_URL}/users/me/messages`);
        url.searchParams.set("q", "in:sent newer_than:365d");
        url.searchParams.set("maxResults", "200");
        if (pageToken) url.searchParams.set("pageToken", pageToken);
        const res = await gmailFetch(url.toString(), {
          headers: {
            "X-Connection-Api-Key": key,
          },
        });
        if (!res.ok) break;
        const list = (await res.json()) as {
          messages?: { id: string }[];
          nextPageToken?: string;
        };
        const ids = list.messages ?? [];
        for (const m of ids) {
          scanned++;
          const mr = await gmailFetch(
            `${GATEWAY_URL}/users/me/messages/${m.id}?format=metadata&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
            {
              headers: {
                "X-Connection-Api-Key": key,
              },
            },
          );
          if (!mr.ok) continue;
          const msg = (await mr.json()) as {
            internalDate?: string;
            payload?: { headers?: { name?: string; value?: string }[] };
          };
          const headers = msg.payload?.headers ?? [];
          const h = (name: string) =>
            headers.find((x) => x.name?.toLowerCase() === name.toLowerCase())?.value ?? "";
          const to = h("To");
          const subject = h("Subject");
          const when = msg.internalDate
            ? new Date(Number(msg.internalDate)).toISOString()
            : new Date().toISOString();

          // A To header may list multiple addresses.
          const addresses = to
            .split(",")
            .map((s) => {
              const m2 = s.match(/<([^>]+)>/);
              return (m2 ? m2[1] : s).trim().toLowerCase();
            })
            .filter(Boolean);

          for (const addr of addresses) {
            const norm = normEmail(addr);
            const lead = leadByEmail.get(norm);
            if (!lead) continue;
            if (alreadyLogged.has(lead.id)) continue;
            const prev = hits.get(lead.id);
            if (!prev || prev.when < when) {
              hits.set(lead.id, { subject, when, email: addr });
            }
          }
        }
        pageToken = list.nextPageToken;
        pages++;
        if (!pageToken) break;
      }
    }

    if (hits.size === 0) return { scanned, added: 0 };

    // Insert activity_logs + bump lead.status/last_contact_at.
    const rows = Array.from(hits.entries()).map(([lead_id, v]) => ({
      org_id: data.org_id,
      lead_id,
      actor_id: userId,
      action: "email_sent" as const,
      detail: `${v.subject || "(no subject)"} → ${v.email}`,
      created_at: v.when,
    }));
    // Chunked insert to stay under payload limits.
    for (let i = 0; i < rows.length; i += 500) {
      const slice = rows.slice(i, i + 500);
      await supabase.from("activity_logs").insert(slice);
    }

    // Advance status for leads still in early stages; always bump last_contact_at.
    const ADVANCEABLE = new Set(["new_lead", "researching", "ready_to_contact"]);
    for (const [lead_id, v] of hits.entries()) {
      const lead = leads.find((l) => l.id === lead_id);
      if (!lead) continue;
      const patch: { status?: "contacted"; last_contact_at: string } = {
        last_contact_at: v.when,
      };
      if (ADVANCEABLE.has(lead.status)) patch.status = "contacted";
      await supabase.from("leads").update(patch).eq("id", lead_id);
    }

    return { scanned, added: hits.size };
  });

// Full text of the newest message a lead sent us (for the Replies inbox).
export const getLatestReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ email: z.string().email().max(255) }).parse(d))
  .handler(async ({ data }) => {
    const gmailAuth = GMAIL_LOCAL_AUTH;
    const keys = await gmailKeys();
    if (!gmailAuth || keys.length === 0) return null;
    const q = encodeURIComponent(`from:${data.email}`);
    let best: { subject: string; date: string; body: string; ts: number } | null = null;
    for (const { key } of keys) {
      const headers = { "X-Connection-Api-Key": key };
      const listRes = await gmailFetch(`${GATEWAY_URL}/users/me/messages?q=${q}&maxResults=5`, {
        headers,
      });
      if (!listRes.ok) continue;
      const ids = ((await listRes.json()) as { messages?: { id: string }[] }).messages ?? [];
      for (const m of ids) {
        const r = await gmailFetch(`${GATEWAY_URL}/users/me/messages/${m.id}?format=full`, {
          headers,
        });
        if (!r.ok) continue;
        const msg = (await r.json()) as {
          internalDate?: string;
          snippet?: string;
          payload?: { headers?: { name?: string; value?: string }[] };
        };
        const text = extractPlainText(msg.payload) || msg.snippet || "";
        if (isAutoReplyMessage(msg.payload, text)) continue;
        const ts = Number(msg.internalDate ?? 0);
        if (best && best.ts >= ts) continue;
        const h = (n: string) =>
          msg.payload?.headers?.find((x) => x.name?.toLowerCase() === n)?.value ?? "";
        // Drop the quoted thread below the reply.
        const body = text
          .split(/\n(?:On .{5,200}wrote:|-{2,} ?Original Message|From: )/)[0]
          .trim()
          .slice(0, 4000);
        best = { subject: h("subject"), date: h("date"), body, ts };
      }
    }
    return best;
  });
