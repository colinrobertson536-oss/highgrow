import { createHmac, timingSafeEqual } from "node:crypto";

// ---------------------------------------------------------------------------
// Server-only helpers for cold-email sending through Mailgun.
// Never import this from a component — it is loaded inside server handlers.
// ---------------------------------------------------------------------------

export const GATEWAY_URL = "https://connector-gateway.lovable.dev/mailgun";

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

/** Mailgun connector credentials, or null when it hasn't been connected yet. */
export function mailgunCreds(): { lovableKey: string; connKey: string } | null {
  const lovableKey = process.env.LOVABLE_API_KEY;
  const connKey =
    process.env.MAILGUN_API_KEY ??
    process.env.MAILGUN_CONNECTION_KEY ??
    process.env.MAILGUN_API_KEY_1;
  if (!lovableKey || !connKey) return null;
  return { lovableKey, connKey };
}

/** Public origin used for unsubscribe links. */
export function appOrigin(): string {
  return (
    process.env.PUBLIC_APP_URL ??
    process.env.VITE_PUBLIC_APP_URL ??
    "https://highgrow-connect.lovable.app"
  );
}

function unsubSecret(): string {
  // Reuse the server-only encryption secret Lovable provisions; it never
  // leaves the server and is stable across deploys.
  return (
    process.env.APP_USER_CONNECTION_KEY_SECRET ??
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    "greenreach-fallback-unsubscribe-secret"
  );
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
Don't want to hear from us? <a href="${unsubUrl}" style="color:#6b7280">Unsubscribe</a>.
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
  return `${plain}\n\n---\nDon't want to hear from us? Unsubscribe: ${unsubUrl}`;
}

/** Send one message through the Mailgun connector gateway. */
export async function mailgunSend(opts: {
  identity: Identity;
  to: string;
  subject: string;
  body: string;
  unsubUrl: string;
  vars: Record<string, string>;
}): Promise<{ messageId: string | null }> {
  const creds = mailgunCreds();
  if (!creds) {
    throw new Error("Mailgun isn't connected yet. Connect it in Settings before sending.");
  }
  const form = new URLSearchParams({
    from: `${opts.identity.from_name} <${opts.identity.from_email}>`,
    to: opts.to,
    subject: opts.subject,
    text: textWithFooter(opts.body, opts.unsubUrl),
    html: renderHtml(opts.body, opts.unsubUrl),
    "h:List-Unsubscribe": `<${opts.unsubUrl}>`,
    "h:List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    "o:tracking-clicks": "no",
    "o:tracking-opens": "yes",
  });
  if (opts.identity.reply_to) form.set("h:Reply-To", opts.identity.reply_to);
  for (const [k, v] of Object.entries(opts.vars)) form.append(`v:${k}`, v);

  const res = await fetch(`${GATEWAY_URL}/${opts.identity.domain}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Bearer ${creds.lovableKey}`,
      "X-Connection-Api-Key": creds.connKey,
    },
    body: form,
  });

  if (!res.ok) {
    const text = await res.text();
    console.error(`Mailgun send failed [${res.status}]: ${text}`);
    throw new Error(`Mailgun send failed (${res.status}): ${text.slice(0, 300)}`);
  }
  const json = (await res.json().catch(() => ({}))) as { id?: string };
  return { messageId: json.id ?? null };
}
