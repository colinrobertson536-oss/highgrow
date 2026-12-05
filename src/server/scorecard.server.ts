import type { SupabaseClient } from "@supabase/supabase-js";

// Highlands Ranch, CO — server has no live location, so "nearest" is measured from home base.
const HOME = { lat: 39.5361, lng: -104.9827 };
const DAY = 86400000;

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = (x: number) => (x * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLng = r(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export async function buildScorecard(supabase: SupabaseClient, orgId: string) {
  const since60 = new Date(Date.now() - 60 * DAY).toISOString();
  const weekAgo = Date.now() - 7 * DAY;
  const [{ data: logs }, { data: leads }] = await Promise.all([
    supabase
      .from("activity_logs")
      .select("action, created_at")
      .eq("org_id", orgId)
      .in("action", ["email_sent", "call_made", "email_replied"])
      .gte("created_at", since60)
      .limit(5000),
    supabase
      .from("leads")
      .select("business_name, status, city, state, phone, latitude, longitude, updated_at")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .limit(20000),
  ]);
  const rows = logs ?? [];
  const week = rows.filter((r) => +new Date(r.created_at) >= weekAgo);
  const count = (a: string) => week.filter((r) => r.action === a).length;

  const days = new Set(
    rows.filter((r) => r.action !== "email_replied").map((r) => dayKey(new Date(r.created_at))),
  );
  let streak = 0;
  const d = new Date();
  if (!days.has(dayKey(d))) d.setUTCDate(d.getUTCDate() - 1);
  while (days.has(dayKey(d))) {
    streak++;
    d.setUTCDate(d.getUTCDate() - 1);
  }

  const all = leads ?? [];
  const meetings = all.filter((l) => l.status === "meeting_scheduled").length;
  const newCustomers = all.filter(
    (l) => l.status === "customer" && +new Date(l.updated_at) >= weekAgo,
  );
  const nearest = all
    .filter(
      (l) =>
        (l.status === "new_lead" || l.status === "researching") &&
        l.latitude != null &&
        l.longitude != null,
    )
    .map((l) => ({ l, dist: km(HOME, { lat: l.latitude!, lng: l.longitude! }) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 5);

  const lines = [
    "Hey Colin, here's your week in Just a Pinch outreach.",
    "",
    `Emails sent: ${count("email_sent")}`,
    `Calls made: ${count("call_made")}`,
    `Replies: ${count("email_replied")}`,
    `Meetings booked: ${meetings}`,
    `New customers: ${newCustomers.length}${newCustomers.length ? ` (${newCustomers.map((c) => c.business_name).join(", ")})` : ""}`,
    `Outreach streak: ${streak} day${streak === 1 ? "" : "s"}`,
    "",
    "Start the week with these 5 nearby stores you haven't contacted:",
    ...(nearest.length
      ? nearest.map(
          ({ l, dist }, i) =>
            `${i + 1}. ${l.business_name} (${[l.city, l.state].filter(Boolean).join(", ")}, ${Math.round(dist * 0.621)} mi)${l.phone ? ` ${l.phone}` : ""}`,
        )
      : ["None left nearby. Try Discover for new ones."]),
    "",
    streak === 0 ? "One email or call today restarts your streak." : "Keep the streak going today.",
  ];
  return {
    subject: `Your week: ${count("email_sent")} emails, ${count("email_replied")} replies, ${streak}-day streak`,
    body: lines.join("\n"),
  };
}

export async function sendScorecard(supabase: SupabaseClient, orgId: string, to: string) {
  const { unsubscribeUrl } = await import("@/server/mailgun.server");
  const { sendOutreachEmail } = await import("@/server/transports.server");
  const { data: idents } = await supabase
    .from("sending_identities")
    .select("*")
    .eq("org_id", orgId)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(1);
  const identity = idents?.[0];
  if (!identity)
    throw new Error("No sending identity configured. Add one in Settings → Sending domains.");
  const { subject, body } = await buildScorecard(supabase, orgId);
  const unsubUrl = unsubscribeUrl(orgId, to, identity.reply_to || identity.from_email);
  await sendOutreachEmail(supabase, orgId, {
    identity,
    to,
    subject,
    body,
    unsubUrl,
    vars: { org_id: orgId, kind: "scorecard" },
  });
  return { subject };
}
