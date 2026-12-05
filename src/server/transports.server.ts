// ---------------------------------------------------------------------------
// Pluggable outreach email transports.
//
// One entry point — sendOutreachEmail() — picks the right provider for the
// sending identity, using the workspace's own (encrypted) API key when one is
// stored, and falling back to the Lovable connector gateway otherwise.
//
// Server-only: never import this from a component.
// ---------------------------------------------------------------------------

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  GATEWAY_URL as MAILGUN_GATEWAY,
  mailgunCreds,
  renderHtml,
  textWithFooter,
  type Identity,
} from "./mailgun.server";
import { decryptConnectionKey } from "./connectionKeyCrypto.server";

export type Provider = "mailgun" | "resend";

export type SendArgs = {
  identity: Identity & { provider?: string | null };
  to: string;
  subject: string;
  body: string;
  unsubUrl: string;
  vars: Record<string, string>;
};

export type SendResult = { messageId: string | null; provider: Provider };

export function normalizeProvider(raw: string | null | undefined): Provider {
  return raw === "resend" ? "resend" : "mailgun";
}

/** Decrypted BYO API key for a provider, or null when none is stored. */
export async function getProviderKey(
  supabase: SupabaseClient,
  orgId: string,
  provider: Provider,
): Promise<{ apiKey: string; region: string | null } | null> {
  const { data } = await supabase
    .from("email_provider_keys")
    .select("api_key_ciphertext, region, is_active")
    .eq("org_id", orgId)
    .eq("provider", provider)
    .maybeSingle();
  if (!data || !data.is_active) return null;
  try {
    return { apiKey: decryptConnectionKey(data.api_key_ciphertext), region: data.region ?? null };
  } catch {
    return null;
  }
}

// ---- Mailgun --------------------------------------------------------------

async function sendViaMailgun(
  args: SendArgs,
  byoKey: { apiKey: string; region: string | null } | null,
): Promise<SendResult> {
  const form = new URLSearchParams({
    from: `${args.identity.from_name} <${args.identity.from_email}>`,
    to: args.to,
    subject: args.subject,
    text: textWithFooter(args.body, args.unsubUrl),
    html: renderHtml(args.body, args.unsubUrl),
    "h:List-Unsubscribe": `<${args.unsubUrl}>`,
    "h:List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    "o:tracking-clicks": "no",
    "o:tracking-opens": "yes",
  });
  if (args.identity.reply_to) form.set("h:Reply-To", args.identity.reply_to);
  for (const [k, v] of Object.entries(args.vars)) form.append(`v:${k}`, v);

  let url: string;
  let headers: Record<string, string>;

  if (byoKey) {
    const base =
      byoKey.region === "eu" ? "https://api.eu.mailgun.net/v3" : "https://api.mailgun.net/v3";
    url = `${base}/${args.identity.domain}/messages`;
    headers = {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`api:${byoKey.apiKey}`).toString("base64")}`,
    };
  } else {
    const creds = mailgunCreds();
    if (!creds) {
      throw new Error(
        "Mailgun isn't set up yet. Add a Mailgun API key in Settings → Email sending.",
      );
    }
    url = `${MAILGUN_GATEWAY}/${args.identity.domain}/messages`;
    headers = {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Bearer ${creds.lovableKey}`,
      "X-Connection-Api-Key": creds.connKey,
    };
  }

  const res = await fetch(url, { method: "POST", headers, body: form });
  if (!res.ok) {
    const text = await res.text();
    console.error(`Mailgun send failed [${res.status}]: ${text}`);
    throw new Error(`Mailgun send failed (${res.status}): ${text.slice(0, 300)}`);
  }
  const json = (await res.json().catch(() => ({}))) as { id?: string };
  return { messageId: json.id ?? null, provider: "mailgun" };
}

// ---- Resend ---------------------------------------------------------------

async function sendViaResend(
  args: SendArgs,
  byoKey: { apiKey: string } | null,
): Promise<SendResult> {
  const apiKey = byoKey?.apiKey ?? process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("Resend isn't set up yet. Add a Resend API key in Settings → Email sending.");
  }
  const payload: Record<string, unknown> = {
    from: `${args.identity.from_name} <${args.identity.from_email}>`,
    to: [args.to],
    subject: args.subject,
    text: textWithFooter(args.body, args.unsubUrl),
    html: renderHtml(args.body, args.unsubUrl),
    headers: {
      "List-Unsubscribe": `<${args.unsubUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
    tags: Object.entries(args.vars)
      .filter(([, v]) => !!v)
      .map(([name, value]) => ({ name, value: String(value).slice(0, 200) })),
  };
  if (args.identity.reply_to) payload.reply_to = args.identity.reply_to;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text();
    console.error(`Resend send failed [${res.status}]: ${text}`);
    throw new Error(`Resend send failed (${res.status}): ${text.slice(0, 300)}`);
  }
  const json = (await res.json().catch(() => ({}))) as { id?: string };
  return { messageId: json.id ?? null, provider: "resend" };
}

// ---- Entry point ----------------------------------------------------------

export async function sendOutreachEmail(
  supabase: SupabaseClient,
  orgId: string,
  args: SendArgs,
): Promise<SendResult> {
  const provider = normalizeProvider(args.identity.provider);
  const byoKey = await getProviderKey(supabase, orgId, provider);
  return provider === "resend" ? sendViaResend(args, byoKey) : sendViaMailgun(args, byoKey);
}

/** Is any transport usable right now? */
export async function providerReadiness(supabase: SupabaseClient, orgId: string) {
  const [mg, rs] = await Promise.all([
    getProviderKey(supabase, orgId, "mailgun"),
    getProviderKey(supabase, orgId, "resend"),
  ]);
  return {
    mailgun: { byo_key: !!mg, gateway: !!mailgunCreds() },
    resend: { byo_key: !!rs, gateway: !!process.env.RESEND_API_KEY },
  };
}
