import { createHmac, timingSafeEqual } from "node:crypto";
import { installSecret } from "@/server/db/install-secret.server";

// ---------------------------------------------------------------------------
// Server-only helpers for cold-email sending through Mailgun.
// Never import this from a component — it is loaded inside server handlers.
// ---------------------------------------------------------------------------

export type Identity = {
  id: string;
  org_id: string;
  domain: string;
  from_email: string;
  from_name: string;
  reply_to: string | null;
  daily_cap: number;
  warmup_started_on: string;
  is_active: boolean;
};

/** Public origin used for unsubscribe links. */
export function appOrigin(): string {
  return process.env.PUBLIC_APP_URL ?? process.env.VITE_PUBLIC_APP_URL ?? "http://127.0.0.1:3000";
}

/**
 * Unsubscribe link for an outgoing email. The desktop app has no public web
 * address (it only listens on this computer), so recipients get a mailto:
 * link that emails the sender "unsubscribe"; reply sync then adds them to the
 * suppression list. A public address (PUBLIC_APP_URL) keeps the web link.
 */
export function unsubscribeUrl(orgId: string, email: string, replyTo: string): string {
  const origin = appOrigin();
  let loopback = true;
  try {
    loopback = ["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname);
  } catch {
    /* treat as local */
  }
  if (loopback) return `mailto:${replyTo}?subject=${encodeURIComponent("unsubscribe")}`;
  return `${origin}/unsubscribe?token=${makeUnsubToken(orgId, email.toLowerCase())}`;
}

/** Does a reply ask to stop receiving email? Looks only at the reply's own first lines. */
export function isUnsubscribeRequest(subject: string, body: string): boolean {
  if (/^\s*(re:\s*)*unsubscribe\b/i.test(subject)) return true;
  const own = body.split(/\n\s*(?:On .+wrote:|-{2,}|_{2,}|From:|>)/)[0].trim();
  const firstLines = own.split("\n").slice(0, 3).join(" ").trim();
  if (firstLines.length > 200) return false;
  return /^(please\s+)?(unsubscribe|remove me|take me off|stop emailing|opt[ -]?out)\b/i.test(
    firstLines,
  );
}

function unsubSecret(): string {
  // Per-install random secret (never a fixed string: this repo is public, so a
  // hard-coded fallback would let anyone forge unsubscribe links).
  return installSecret();
}

/** Stateless, tamper-proof unsubscribe token: <payload>.<hmac> */
export function makeUnsubToken(orgId: string, email: string): string {
  const payload = Buffer.from(JSON.stringify({ o: orgId, e: email.toLowerCase() })).toString(
    "base64url",
  );
  const sig = createHmac("sha256", unsubSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function readUnsubToken(token: string): { orgId: string; email: string } | null {
  const [payload, sig] = (token ?? "").split(".");
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", unsubSecret()).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof parsed?.o !== "string" || typeof parsed?.e !== "string") return null;
    return { orgId: parsed.o, email: parsed.e };
  } catch {
    return null;
  }
}

/** Verify a Mailgun webhook signature (timestamp + token, HMAC-SHA256). */
export function verifyMailgunSignature(sig: {
  timestamp: string;
  token: string;
  signature: string;
}): boolean {
  const key = process.env.MAILGUN_WEBHOOK_SIGNING_KEY;
  if (!key) return false;
  const expected = createHmac("sha256", key).update(`${sig.timestamp}${sig.token}`).digest("hex");
  const a = Buffer.from(sig.signature ?? "", "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Warm-up ramp. A brand-new sending domain that blasts 300/day gets burned,
 * so caps climb week by week until they reach the identity's ceiling.
 */
export function warmupCap(identity: Pick<Identity, "daily_cap" | "warmup_started_on">): number {
  const started = Date.parse(`${identity.warmup_started_on}T00:00:00Z`);
  const days = Number.isFinite(started) ? Math.floor((Date.now() - started) / 86_400_000) : 999;
  const ramp = days < 7 ? 20 : days < 14 ? 40 : days < 21 ? 80 : identity.daily_cap;
  return Math.min(ramp, identity.daily_cap);
}

/** Randomised human-ish gap between two sends from the same identity (ms). */
export function pacingGapMs(): number {
  // Account protection: never faster than one email every 5 minutes.
  return 300_000 + Math.floor(Math.random() * 90_000); // 5–6.5 min
}

/** Normalise an address for dedupe/suppression matching. */
export function normEmail(raw: string): string {
  const e = (raw ?? "").trim().toLowerCase();
  const [local, domain] = e.split("@");
  if (!domain) return e;
  const base = local.split("+")[0];
  if (domain === "gmail.com" || domain === "googlemail.com") {
    return `${base.replace(/\./g, "")}@gmail.com`;
  }
  return `${base}@${domain}`;
}

const ROLE_LOCALS = new Set([
  "info",
  "sales",
  "contact",
  "hello",
  "support",
  "admin",
  "office",
  "orders",
  "help",
  "team",
  "inquiries",
  "enquiries",
  "mail",
  "general",
]);

export function isRoleAddress(email: string): boolean {
  const local = (email ?? "").split("@")[0]?.toLowerCase() ?? "";
  return ROLE_LOCALS.has(local);
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Plain-text body -> minimal HTML with the required unsubscribe footer. */
export function renderHtml(body: string, unsubUrl: string): string {
  const isHtml = /<[a-z][\s\S]*>/i.test(body);
  const inner = isHtml
    ? body
    : `<p style="margin:0 0 14px">${escapeHtml(body)
        .split(/\n{2,}/)
        .join('</p><p style="margin:0 0 14px">')
        .replace(/\n/g, "<br/>")}</p>`;
  return `<!doctype html><html><body style="margin:0;background:#ffffff;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#111827">
<div style="max-width:560px;margin:0 auto;padding:24px">
${inner}
<div style="margin-top:28px;padding-top:14px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">
Don't want to hear from us? ${unsubUrl.startsWith("mailto:") ? `Reply "unsubscribe" or <a href="${unsubUrl}" style="color:#6b7280">click here</a>.` : `<a href="${unsubUrl}" style="color:#6b7280">Unsubscribe</a>.`}
</div>
</div></body></html>`;
}

export function textWithFooter(body: string, unsubUrl: string): string {
  const plain = /<[a-z][\s\S]*>/i.test(body)
    ? body
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    : body;
  if (unsubUrl.startsWith("mailto:"))
    return `${plain}\n\n---\nDon't want to hear from us? Reply "unsubscribe".`;
  return `${plain}\n\n---\nDon't want to hear from us? Unsubscribe: ${unsubUrl}`;
}
