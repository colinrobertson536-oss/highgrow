// ---------------------------------------------------------------------------
// Account-protection guard for cold email.
//
// Google disabled this workspace's sending account once already, so every send
// path (Mailgun *and* Gmail) runs through these limits:
//   - a minimum 5 minute gap between two sends,
//   - a rolling 24 hour cap,
//   - a rolling 7 day cap,
//   - an optional hard cooldown with a countdown before sending may resume.
// ---------------------------------------------------------------------------

import { outboundSendStamps } from "@/lib/outbound-send-stamps";

export const MIN_SEND_GAP_MS = 5 * 60_000; // 5 minutes between sends
export const SEND_GAP_JITTER_MS = 90_000; // + up to 90s of human-ish jitter

export const DEFAULT_DAILY_CAP = 25;
export const DEFAULT_WEEKLY_CAP = 100;

/** Gap the UI/pacer should wait before the next send in a batch. */
export function sendGapMs(): number {
  return MIN_SEND_GAP_MS + Math.floor(Math.random() * SEND_GAP_JITTER_MS);
}

export type SendGuard = {
  blocked: boolean;
  reason: string | null;
  /** ISO timestamp when sending may resume, if blocked. */
  resume_at: string | null;
  resume_in_ms: number;
  sent_24h: number;
  sent_7d: number;
  daily_cap: number;
  weekly_cap: number;
  remaining_today: number;
  remaining_week: number;
  /** Most a single batch may attempt right now. */
  allowance: number;
  last_send_at: string | null;
  next_send_in_ms: number;
  min_gap_ms: number;
};

type Db = {
  from: (t: string) => any;
};

/**
 * Count every outbound cold email in a window, across both send paths.
 * Mailgun writes `email_events.event = 'sent'`; Gmail writes an
 * `activity_logs` row with action `email_sent`.
 */
async function countSends(supabase: Db, orgId: string, sinceIso: string) {
  const [mailgun, gmail] = await Promise.all([
    supabase
      .from("email_events")
      .select("occurred_at, provider_message_id")
      .eq("org_id", orgId)
      .eq("event", "sent")
      .gte("occurred_at", sinceIso)
      .limit(5000),
    supabase
      .from("activity_logs")
      .select("created_at, metadata")
      .eq("org_id", orgId)
      .eq("action", "email_sent")
      .gte("created_at", sinceIso)
      .limit(5000),
  ]);
  if (mailgun.error || gmail.error || !mailgun.data || !gmail.data) {
    throw new Error(
      "Sending checks unavailable — could not verify recent sends. Nothing was sent.",
    );
  }
  const mg = mailgun.data;
  const gm = gmail.data;
  return outboundSendStamps(mg, gm);
}

export async function evaluateSendGuard(supabase: Db, orgId: string): Promise<SendGuard> {
  const now = Date.now();
  const weekAgo = new Date(now - 7 * 86_400_000).toISOString();

  const [settings, stamps] = await Promise.all([
    supabase
      .from("send_guard")
      .select("daily_cap, weekly_cap, cooldown_until, reason")
      .eq("org_id", orgId)
      .maybeSingle(),
    countSends(supabase, orgId, weekAgo),
  ]);
  if (settings.error) {
    throw new Error(
      "Sending checks unavailable — could not verify caps and cooldown. Nothing was sent.",
    );
  }
  const cfg = settings.data;

  const dailyCap = cfg?.daily_cap ?? DEFAULT_DAILY_CAP;
  const weeklyCap = cfg?.weekly_cap ?? DEFAULT_WEEKLY_CAP;

  const sent7d = stamps.length;
  const sent24h = stamps.filter((t) => t >= now - 86_400_000).length;
  const lastSend = stamps.length ? Math.max(...stamps) : 0;

  const remainingToday = Math.max(0, dailyCap - sent24h);
  const remainingWeek = Math.max(0, weeklyCap - sent7d);

  // Hard cooldown wins over everything else.
  const cooldownUntil = cfg?.cooldown_until ? Date.parse(cfg.cooldown_until as string) : 0;

  let blocked = false;
  let reason: string | null = null;
  let resumeAt = 0;

  if (cooldownUntil > now) {
    blocked = true;
    reason =
      (cfg?.reason as string | null) ?? "Sending is paused while your sender reputation recovers.";
    resumeAt = cooldownUntil;
  } else if (remainingWeek === 0) {
    blocked = true;
    reason = `Weekly send cap reached (${sent7d}/${weeklyCap} in the last 7 days).`;
    // The oldest send in the window falls off first.
    const oldest = stamps.sort((a, b) => a - b)[0] ?? now;
    resumeAt = oldest + 7 * 86_400_000;
  } else if (remainingToday === 0) {
    blocked = true;
    reason = `Daily send cap reached (${sent24h}/${dailyCap} in the last 24 hours).`;
    const oldest24 = stamps.filter((t) => t >= now - 86_400_000).sort((a, b) => a - b)[0] ?? now;
    resumeAt = oldest24 + 86_400_000;
  }

  const nextSendIn = lastSend ? Math.max(0, lastSend + MIN_SEND_GAP_MS - now) : 0;

  return {
    blocked,
    reason,
    resume_at: resumeAt ? new Date(resumeAt).toISOString() : null,
    resume_in_ms: resumeAt ? Math.max(0, resumeAt - now) : 0,
    sent_24h: sent24h,
    sent_7d: sent7d,
    daily_cap: dailyCap,
    weekly_cap: weeklyCap,
    remaining_today: remainingToday,
    remaining_week: remainingWeek,
    allowance: Math.min(remainingToday, remainingWeek),
    last_send_at: lastSend ? new Date(lastSend).toISOString() : null,
    next_send_in_ms: nextSendIn,
    min_gap_ms: MIN_SEND_GAP_MS,
  };
}

function human(ms: number): string {
  const mins = Math.ceil(ms / 60_000);
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${mins % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

/** Throws when a send must not happen right now. */
export async function assertCanSend(supabase: Db, orgId: string) {
  const guard = await evaluateSendGuard(supabase, orgId);
  if (guard.blocked) {
    throw new Error(`${guard.reason} Sending resumes in ${human(guard.resume_in_ms)}.`);
  }
  if (guard.next_send_in_ms > 0) {
    throw new Error(
      `Pacing — next send available in ${Math.ceil(guard.next_send_in_ms / 1000)}s. Emails go out at least 5 minutes apart.`,
    );
  }
  return guard;
}
