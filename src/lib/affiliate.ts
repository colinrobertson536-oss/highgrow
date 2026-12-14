// Affiliate finding: what can be checked about a profile link, who is big
// enough to bother with, and the terms that go into a pitch. No server
// dependencies, so the screen and the tests can use it too.

export const DEFAULT_AFFILIATE_FLOOR = 1_000;

export const AFFILIATE_STATUSES = [
  { value: "prospect", label: "Prospect" },
  { value: "invited", label: "Invited" },
  { value: "joined", label: "Joined" },
  { value: "declined", label: "Declined" },
] as const;
export type AffiliateStatus = (typeof AFFILIATE_STATUSES)[number]["value"];

/** "found" means the account exists, not that it belongs to the named person. */
export type LinkCheck = "found" | "missing" | "unknown";

type Target = { url: string; missingStatus: number };

const NOT_A_HANDLE = new Set(["search", "home", "explore", "hashtag", "i", "intent", "share"]);

/**
 * Where to ask whether a profile exists. Only YouTube, X and TikTok give a
 * usable answer (Instagram and LinkedIn answer the same for any name), and only
 * those exact hosts are ever fetched.
 */
export function profileCheckTarget(profileUrl: string): Target | null {
  let url: URL;
  try {
    url = new URL(profileUrl);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port)
    return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const first = url.pathname.split("/")[1] ?? "";
  if (host === "youtube.com" && (/^@./.test(first) || /^(channel|c|user)$/.test(first)))
    return { url: profileUrl, missingStatus: 404 };
  if (host === "x.com" || host === "twitter.com") {
    if (!/^[A-Za-z0-9_]{1,15}$/.test(first) || NOT_A_HANDLE.has(first.toLowerCase())) return null;
    return { url: profileUrl, missingStatus: 404 };
  }
  if (host === "tiktok.com" && /^@./.test(first))
    return {
      url: `https://www.tiktok.com/oembed?url=${encodeURIComponent(`https://www.tiktok.com/${first}`)}`,
      missingStatus: 400,
    };
  return null;
}

export async function checkProfileLink(
  profileUrl: string,
  request: (url: string) => Promise<{ status: number }>,
): Promise<LinkCheck> {
  const target = profileCheckTarget(profileUrl);
  if (!target) return "unknown";
  try {
    const { status } = await request(target.url);
    if (status === 200) return "found";
    return status === target.missingStatus ? "missing" : "unknown";
  } catch {
    return "unknown";
  }
}

/** The link to keep for someone: a confirmed one first, never a dead one. */
export function chooseProfile(
  links: { url: string; check: LinkCheck }[],
): { url: string; check: LinkCheck } | null {
  return links.find((l) => l.check === "found") ?? links.find((l) => l.check === "unknown") ?? null;
}

/** Small accounts often have no known count, so only a known one can rule out. */
export function meetsFollowerFloor(followers: number | null, floor: number): boolean {
  return followers === null || followers >= floor;
}

/** The sender note for a pitch: the only terms the draft is allowed to offer. */
export function buildAffiliateNote(terms: {
  commissionRate: number | null;
  discountCode: string | null;
}): string {
  if (!terms.commissionRate) throw new Error("Set a commission rate before drafting a pitch.");
  const code = terms.discountCode?.trim();
  return [
    `I am inviting them to be an affiliate seller for Just a Pinch. I am explicitly offering ${terms.commissionRate}% commission on sales they refer.`,
    code ? `Their discount code is ${code}.` : null,
    "Say that they must clearly disclose the affiliate relationship whenever they promote it, and follow each platform's rules for cannabis accessories.",
    "Ask if they would like to join. Do not offer anything else.",
  ]
    .filter(Boolean)
    .join(" ");
}
