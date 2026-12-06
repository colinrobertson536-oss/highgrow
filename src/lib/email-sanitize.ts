// Single gate every scraped / imported / AI-suggested email must pass before it
// is written to a lead. Catches the artifacts we actually saw in the database:
// trailing backslashes, markdown fragments glued onto the address, IP-literal
// domains from misconfigured hosts, and non-ASCII encoding damage.

const STRICT =
  /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,24}$/;

// Hosts that are never a real mailbox target.
const BAD_HOST = /^(localhost|.*\.local|.*\.test|.*\.invalid|.*\.example)$/;

export function sanitizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;

  // Cut at the first whitespace/markdown boundary — scrapers sometimes glue
  // the next paragraph onto the address.
  let e = raw.split(/[\s<>"'(),;\\|]/)[0] ?? "";
  e = e.trim().toLowerCase();
  // Strip wrapping punctuation and trailing separators.
  e = e.replace(/^[.\-_:]+/, "").replace(/[.\-_:]+$/, "");
  if (!e || e.length > 254) return null;
  // Any non-ASCII means encoding damage, not a real address.
  if (/[^\x20-\x7e]/.test(e)) return null;
  if (!STRICT.test(e)) return null;

  const domain = e.split("@")[1] ?? "";
  // IP-literal domain (e.g. info@68.183.131.246) — a server default, not a mailbox.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(domain)) return null;
  if (BAD_HOST.test(domain)) return null;
  // Image/asset filenames that look like addresses after markup stripping.
  if (/\.(png|jpe?g|gif|webp|svg|css|js|woff2?)$/.test(domain)) return null;

  return e;
}

export function isCleanEmail(raw: unknown): boolean {
  return sanitizeEmail(raw) !== null;
}
