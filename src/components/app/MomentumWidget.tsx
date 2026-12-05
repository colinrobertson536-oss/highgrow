import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Flame, Send, MessageSquareReply, CalendarCheck, Trophy } from "lucide-react";
import { getMomentum } from "@/lib/field-ai.functions";
import { sendScorecardNow } from "@/lib/scorecard.functions";

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const WIN_KEY = "greenreach.customers.seen";

export function MomentumWidget({ orgId, leads }: { orgId?: string | null; leads: { id: string; business_name: string; status: string }[] }) {
  const fetchM = useServerFn(getMomentum);
  const mail = useServerFn(sendScorecardNow);
  const [mailing, setMailing] = useState(false);
  const emailMe = async () => {
    if (!orgId) return;
    setMailing(true);
    try {
      const r = await mail({ data: { org_id: orgId } });
      toast.success(`Scorecard sent to ${r.to}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMailing(false);
    }
  };
  const { data } = useQuery({
    queryKey: ["momentum", orgId],
    queryFn: () => fetchM({ data: { org_id: orgId! } }),
    enabled: !!orgId,
    staleTime: 60_000,
  });

  const stats = useMemo(() => {
    const rows = data ?? [];
    const weekAgo = Date.now() - 7 * 86400000;
    const week = rows.filter((r) => +new Date(r.created_at) >= weekAgo);
    const outreachDays = new Set(
      rows.filter((r) => r.action !== "email_replied").map((r) => dayKey(new Date(r.created_at))),
    );
    // Streak counts back from today; if nothing yet today, start from yesterday.
    let streak = 0;
    const d = new Date();
    if (!outreachDays.has(dayKey(d))) d.setDate(d.getDate() - 1);
    while (outreachDays.has(dayKey(d))) {
      streak++;
      d.setDate(d.getDate() - 1);
    }
    return {
      sent: week.filter((r) => r.action === "email_sent").length,
      calls: week.filter((r) => r.action === "call_made").length,
      replies: week.filter((r) => r.action === "email_replied").length,
      meetings: leads.filter((l) => l.status === "meeting_scheduled").length,
      streak,
      today: outreachDays.has(dayKey(new Date())),
    };
  }, [data, leads]);

  // Celebrate stores that became customers since the last visit.
  useEffect(() => {
    if (!leads.length) return;
    const now = leads.filter((l) => l.status === "customer");
    const raw = localStorage.getItem(WIN_KEY);
    if (raw) {
      const seen = new Set<string>(JSON.parse(raw));
      const fresh = now.filter((l) => !seen.has(l.id));
      if (fresh.length === 1) toast.success(`🎉 ${fresh[0].business_name} is now a customer!`);
      else if (fresh.length > 1) toast.success(`🎉 ${fresh.length} new customers!`);
    }
    localStorage.setItem(WIN_KEY, JSON.stringify(now.map((l) => l.id)));
  }, [leads]);

  const tiles = [
    { icon: Flame, label: "Day streak", value: stats.streak, hint: stats.today ? "Done today" : "Send or call today to keep it" },
    { icon: Send, label: "Emails · 7d", value: stats.sent, hint: `${stats.calls} calls` },
    { icon: MessageSquareReply, label: "Replies · 7d", value: stats.replies, hint: "" },
    { icon: CalendarCheck, label: "Meetings booked", value: stats.meetings, hint: "" },
  ];

  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
      <div className="mb-3 flex items-center gap-2">
        <Trophy className="h-4 w-4 text-emerald" />
        <h2 className="font-display text-sm font-semibold">Your momentum</h2>
        <button onClick={emailMe} disabled={mailing || !orgId} className="ml-auto text-xs text-muted-foreground underline-offset-2 hover:underline disabled:opacity-50" title="Also arrives every Monday morning">
          {mailing ? "Sending…" : "Email me my weekly scorecard"}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl bg-muted/40 p-3">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <t.icon className="h-3.5 w-3.5" /> {t.label}
            </div>
            <div className="mt-1 font-display text-2xl font-bold">{t.value}</div>
            {t.hint && <div className="text-[11px] text-muted-foreground">{t.hint}</div>}
          </div>
        ))}
      </div>
    </section>
  );
}
