// Sending mail through a connected Gmail inbox (server-only).
// Used by one-off sends from a lead's page and by cold outreach, which goes
// through Gmail when no Mailgun/Resend sender is set up.
import { buildRawEmail } from "@/lib/gmail-mime";
import { gmailFetch, listGmailAccounts } from "./gmail-oauth.server";
import { getSetting, SETTING_KEYS } from "./settings/settings.server";

const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

// Inboxes Google told to back off (429), in memory until the app restarts.
const pausedUntil = new Map<string, number>();

export function pausedGmailAccounts(): { id: string; until: number }[] {
  const now = Date.now();
  return [...pausedUntil.entries()]
    .filter(([, until]) => until > now)
    .map(([id, until]) => ({ id, until }));
}

/** Connected inbox ids, in the order they were connected. */
export async function gmailInboxIds(): Promise<string[]> {
  return (await listGmailAccounts()).map((a) => a.id);
}

/** The inbox to send from: the one asked for, else the saved choice, else the first. */
export async function pickGmailInbox(preferred?: string | null): Promise<string | null> {
  const ids = await gmailInboxIds();
  if (ids.length === 0) return null;
  if (preferred && ids.includes(preferred)) return preferred;
  const saved = await getSetting(SETTING_KEYS.sendFrom);
  if (saved && ids.includes(saved)) return saved;
  return ids[0];
}

export async function sendThroughGmail(opts: {
  accountId: string;
  to: string;
  subject: string;
  body: string;
  listUnsubscribe?: string;
}): Promise<{ messageId: string | null }> {
  const until = pausedUntil.get(opts.accountId) ?? 0;
  if (until > Date.now()) {
    const mins = Math.max(1, Math.ceil((until - Date.now()) / 60_000));
    throw new Error(`Gmail is rate-limited on ${opts.accountId}. Try again in ~${mins} min.`);
  }
  const raw = buildRawEmail(opts);
  const res = await gmailFetch(SEND_URL, {
    method: "POST",
    headers: { "X-Connection-Api-Key": opts.accountId, "Content-Type": "application/json" },
    body: JSON.stringify({ raw }),
  });
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 403 && /insufficient/i.test(text)) {
      throw new Error("Gmail send permission is missing. Reconnect Gmail with send access.");
    }
    if (res.status === 429 || (res.status === 403 && /rate ?limit|quota/i.test(text))) {
      // "Retry after 2026-07-23T05:10:26.637Z" in Google's body, else Retry-After, else 1h.
      let resume = Date.now() + 60 * 60 * 1000;
      const iso = text.match(/Retry after (\d{4}-\d{2}-\d{2}T[\d:.]+Z)/);
      const header = Number(res.headers.get("Retry-After"));
      if (iso && Number.isFinite(Date.parse(iso[1]))) resume = Date.parse(iso[1]);
      else if (Number.isFinite(header) && header > 0) resume = Date.now() + header * 1000;
      pausedUntil.set(opts.accountId, resume);
      throw new Error(
        `Gmail is rate-limited on ${opts.accountId}. Paused sending until ${new Date(resume).toLocaleTimeString()}.`,
      );
    }
    throw new Error(`Gmail send failed (${res.status}): ${text.slice(0, 240)}`);
  }
  pausedUntil.delete(opts.accountId);
  const json = (await res.json().catch(() => ({}))) as { id?: string };
  return { messageId: json.id ?? null };
}
