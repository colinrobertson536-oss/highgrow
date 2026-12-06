// Pure helpers for the Gmail reply scan (no network, easy to test).

type Header = { name?: string; value?: string };

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

const BOUNCE_SUBJECT =
  /delivery status notification|undelivered mail returned to sender|address not found|mail delivery failed|undeliverable|delivery has failed/i;

function header(headers: Header[], name: string): string {
  const low = name.toLowerCase();
  return headers.find((h) => h.name?.toLowerCase() === low)?.value ?? "";
}

/** The address part of a From header: `"Jo Shop" <Jo@Shop.com>` → `jo@shop.com`. */
export function parseAddress(value: string): string | null {
  const angled = /<([^>]+)>/.exec(value);
  const raw = (angled ? angled[1] : value).trim();
  const m = raw.match(EMAIL_RE);
  return m ? m[0].toLowerCase() : null;
}

export type ScannedMessage =
  { kind: "bounce"; failed: string[] } | { kind: "mail"; from: string } | { kind: "other" };

/**
 * Sort one inbox message into a bounce notice (with the addresses that
 * failed) or ordinary mail (with its sender).
 */
export function classifyMessage(headers: Header[], snippet = ""): ScannedMessage {
  const from = header(headers, "From");
  const subject = header(headers, "Subject");
  const fromLow = from.toLowerCase();
  const isBounce =
    fromLow.includes("mailer-daemon") ||
    fromLow.includes("postmaster") ||
    BOUNCE_SUBJECT.test(subject);
  if (isBounce) {
    const hay = `${header(headers, "X-Failed-Recipients")} ${subject} ${snippet}`;
    const failed = new Set<string>();
    for (const e of hay.match(EMAIL_RE) ?? []) {
      const low = e.toLowerCase();
      if (
        low.includes("mailer-daemon") ||
        low.includes("postmaster") ||
        low.startsWith("noreply@") ||
        low.startsWith("no-reply@")
      )
        continue;
      failed.add(low);
    }
    return { kind: "bounce", failed: [...failed] };
  }
  const sender = parseAddress(from);
  return sender ? { kind: "mail", from: sender } : { kind: "other" };
}

/** Gmail search for inbound mail in (after, before) seconds (own sent mail excluded). */
export function inboundRangeQuery(afterEpochSec: number, beforeEpochSec?: number): string {
  const q = `-in:sent -in:drafts -in:chats after:${Math.floor(afterEpochSec)}`;
  return beforeEpochSec ? `${q} before:${Math.ceil(beforeEpochSec)}` : q;
}

/**
 * Where an inbox's reply scan stands: every inbound message after `through`
 * has been read, and so has everything up to `gap.lo`; `gap` (when set) is
 * older mail still to read.
 */
export type ScanState = { through: number; gap?: { lo: number; hi: number } };

/** Read a saved scan state; with none, start with the last `firstDays` days as the gap. */
export function loadScanState(raw: string | null, now: number, firstDays: number): ScanState {
  const fresh: ScanState = { through: now, gap: { lo: now - firstDays * 86_400, hi: now } };
  if (!raw) return fresh;
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return { through: n };
  try {
    const v = JSON.parse(raw) as Partial<ScanState>;
    if (typeof v.through !== "number" || !(v.through > 0)) return fresh;
    const g = v.gap;
    if (g && typeof g.lo === "number" && typeof g.hi === "number" && g.hi > g.lo)
      return { through: v.through, gap: { lo: g.lo, hi: g.hi } };
    return { through: v.through };
  } catch {
    return fresh;
  }
}

/** Run `fn` over `items` with at most `limit` running at once. */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

/**
 * Call `run` again (up to `tries` times, waiting longer each time) when Gmail
 * answers with a rate limit (429/403 quota) or a server error.
 */
export async function withRetry(
  run: () => Promise<Response>,
  tries = 4,
  baseDelayMs = 1000,
): Promise<Response> {
  let res = await run();
  for (let attempt = 1; attempt < tries; attempt++) {
    const retryable =
      res.status === 429 || res.status >= 500 || (res.status === 403 && (await isQuota(res)));
    if (!retryable) return res;
    await new Promise((r) => setTimeout(r, baseDelayMs * 2 ** (attempt - 1)));
    res = await run();
  }
  return res;
}

async function isQuota(res: Response): Promise<boolean> {
  try {
    return /quota|rate ?limit/i.test(await res.clone().text());
  } catch {
    return false;
  }
}
