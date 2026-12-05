// Heuristic "will this land and get a real reply?" score for a lead's email.
// No network calls — pure signals from the address itself and the lead record.

export type DeliverTier = "good" | "fair" | "risky";

export type DeliverScore = {
  tier: DeliverTier;
  score: number; // 0 (worst) .. 100 (best)
  reason: string;
};

// Free mailbox providers: deliverable, but usually a personal inbox that a
// shop owner actually reads. Not a bounce risk, mild reply risk.
const FREE_MAIL = new Set([
  "gmail.com",
  "yahoo.com",
  "hotmail.com",
  "outlook.com",
  "aol.com",
  "icloud.com",
  "live.com",
  "msn.com",
  "comcast.net",
  "protonmail.com",
  "me.com",
]);

// Addresses that very often bounce or route to a black hole.
const HIGH_RISK_LOCAL = new Set([
  "noreply",
  "no-reply",
  "donotreply",
  "do-not-reply",
  "postmaster",
  "abuse",
  "webmaster",
  "root",
  "admin",
  "test",
  "example",
  "email",
  "your",
  "yourname",
  "name",
  "username",
  "user",
  "someone",
  "mail",
]);

// Generic shared boxes: deliverable but low genuine-reply rate.
const ROLE_LOCAL = new Set([
  "info",
  "contact",
  "hello",
  "support",
  "help",
  "sales",
  "orders",
  "team",
  "office",
  "general",
  "inquiries",
  "enquiries",
  "customerservice",
  "service",
  "shop",
  "store",
]);

// Names that show up when a scraper grabbed a placeholder from template markup.
const PLACEHOLDER_DOMAINS = [
  "website.com",
  "example.com",
  "domain.com",
  "yourdomain.com",
  "email.com",
  "company.com",
  "sentry.io",
  "wixpress.com",
  "squarespace.com",
  "godaddy.com",
  "shopify.com",
  "sentry-next.wixpress.com",
];

// Better-than-average local parts: a named human or a decision maker.
const GOOD_LOCAL_HINTS = ["owner", "buyer", "purchasing", "manager", "gm", "founder"];

function domainOf(email: string) {
  return email.split("@")[1]?.toLowerCase().trim() ?? "";
}

function localOf(email: string) {
  return email.split("@")[0]?.toLowerCase().trim() ?? "";
}

export function scoreEmail(input: {
  email?: string | null;
  website?: string | null;
}): DeliverScore {
  const email = (input.email ?? "").trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) {
    return { tier: "risky", score: 0, reason: "Invalid address" };
  }

  const local = localOf(email);
  const domain = domainOf(email);
  const localBase = local.replace(/[._-].*$/, "");

  if (PLACEHOLDER_DOMAINS.some((d) => domain === d || domain.endsWith("." + d))) {
    return { tier: "risky", score: 5, reason: "Placeholder domain — likely bounces" };
  }
  if (HIGH_RISK_LOCAL.has(local) || HIGH_RISK_LOCAL.has(localBase)) {
    return { tier: "risky", score: 10, reason: "Unmonitored / placeholder mailbox" };
  }
  if (/^[0-9a-f]{16,}$/.test(local) || local.length > 40) {
    return { tier: "risky", score: 15, reason: "Machine-generated address" };
  }

  let score = 60;
  const notes: string[] = [];

  const isRole = ROLE_LOCAL.has(local) || ROLE_LOCAL.has(localBase);
  const isFree = FREE_MAIL.has(domain);
  const looksPersonal = /^[a-z]+([._-][a-z]+)+$/.test(local) || (!isRole && local.length <= 14);

  if (isFree) {
    score += 10;
    notes.push("personal inbox");
  }
  if (isRole) {
    score -= 20;
    notes.push("shared inbox");
  }
  if (looksPersonal && !isRole) {
    score += 20;
    notes.push("named contact");
  }
  if (GOOD_LOCAL_HINTS.some((h) => local.includes(h))) {
    score += 10;
    notes.push("decision maker");
  }

  // A business address whose domain matches the lead's own website is the
  // strongest signal that the mailbox really exists.
  const site = (input.website ?? "").toLowerCase();
  if (!isFree && site) {
    const host = site
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0];
    if (host && (host === domain || host.endsWith("." + domain) || domain.endsWith("." + host))) {
      score += 15;
      notes.push("matches website");
    }
  } else if (!isFree && !site) {
    score -= 10;
    notes.push("unverified domain");
  }

  score = Math.max(0, Math.min(100, score));
  const tier: DeliverTier = score >= 70 ? "good" : score >= 45 ? "fair" : "risky";
  return {
    tier,
    score,
    reason: notes.length ? notes.join(", ") : "Standard business address",
  };
}

export const TIER_LABEL: Record<DeliverTier, string> = {
  good: "Likely reply",
  fair: "Fair",
  risky: "Bounce risk",
};

export const TIER_CLASS: Record<DeliverTier, string> = {
  good: "border-emerald/40 bg-emerald/10 text-emerald",
  fair: "border-amber-500/40 bg-amber-500/10 text-amber-500",
  risky: "border-destructive/40 bg-destructive/10 text-destructive",
};
