// Permanently blocked businesses / email addresses.
// These are never discovered, imported, enriched, or emailed again.

const BLOCKED_NAME_PATTERNS = [
  /potomac\s*holistic/i,
  /^md\s+tobacco\s+shop/i,
  /^vape\s+loft\s+md/i,
];

const BLOCKED_EMAILS = new Set(["info@potomacholistics.com", "vapeloftmd@yahoo.com"]);

const BLOCKED_DOMAINS = ["potomacholistics.com"];

export function isBlockedName(name?: string | null): boolean {
  const n = (name ?? "").trim();
  if (!n) return false;
  return BLOCKED_NAME_PATTERNS.some((re) => re.test(n));
}

export function isBlockedEmail(email?: string | null): boolean {
  const e = (email ?? "").trim().toLowerCase();
  if (!e) return false;
  if (BLOCKED_EMAILS.has(e)) return true;
  const domain = e.split("@")[1] ?? "";
  return BLOCKED_DOMAINS.some((d) => domain === d || domain.endsWith("." + d));
}

export function isBlocked(input: {
  business_name?: string | null;
  name?: string | null;
  email?: string | null;
}): boolean {
  return isBlockedName(input.business_name ?? input.name) || isBlockedEmail(input.email);
}
