import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Bell, MessageSquareReply, MapPin, Phone, Mail, Check } from "lucide-react";
import { logCall, updateLead } from "@/lib/crm.functions";
import { useEnsureLocation } from "@/lib/geo-store";
import { haversineMeters, formatDistance } from "@/lib/proximity";
import { isCleanEmail } from "@/lib/email-sanitize";

type L = {
  id: string;
  business_name: string;
  status: string;
  phone: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  next_follow_up: string | null;
  latitude: number | null;
  longitude: number | null;
};

const CLOSED = new Set(["customer", "closed_lost", "archived", "bounced"]);

export function NextActionStrip({ leads, onOpen }: { leads: L[]; onOpen: (l: any) => void }) {
  const loc = useEnsureLocation();
  const qc = useQueryClient();
  const call = useServerFn(logCall);
  const update = useServerFn(updateLead);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["leads"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  const callM = useMutation({
    mutationFn: (id: string) => call({ data: { id } }),
    onSuccess: () => {
      toast.success("Call logged");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const doneM = useMutation({
    mutationFn: (id: string) => update({ data: { id, next_follow_up: null } }),
    onSuccess: () => {
      toast.success("Follow-up cleared");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const { due, replies, nearby } = useMemo(() => {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    const due = leads
      .filter((l) => l.next_follow_up && new Date(l.next_follow_up) <= end && !CLOSED.has(l.status))
      .sort((a, b) => +new Date(a.next_follow_up!) - +new Date(b.next_follow_up!))
      .slice(0, 5);
    const replies = leads.filter((l) => l.status === "replied").slice(0, 5);
    const c = loc.coords;
    const nearby = !c
      ? []
      : leads
          .filter(
            (l) =>
              (l.status === "new_lead" || l.status === "researching") &&
              l.latitude != null &&
              l.longitude != null,
          )
          .map((l) => ({ l, d: haversineMeters(c.lat, c.lng, l.latitude!, l.longitude!) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, 5);
    return { due, replies, nearby };
  }, [leads, loc.coords]);

  const Row = ({ l, meta, done }: { l: L; meta?: string; done?: boolean }) => (
    <li className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-accent/50">
      <button type="button" onClick={() => onOpen(l)} className="min-w-0 flex-1 text-left">
        <div className="truncate text-sm font-medium">{l.business_name}</div>
        <div className="truncate text-xs text-muted-foreground">
          {meta ?? [l.city, l.state].filter(Boolean).join(", ")}
        </div>
      </button>
      {l.phone && (
        <a
          href={`tel:${l.phone}`}
          onClick={() => callM.mutate(l.id)}
          title="Call & log"
          className="rounded-md p-1.5 text-muted-foreground hover:bg-emerald/15 hover:text-emerald"
        >
          <Phone className="h-3.5 w-3.5" />
        </a>
      )}
      {isCleanEmail(l.email) && (
        <Link
          to="/outreach"
          title="Email from Outreach"
          className="rounded-md p-1.5 text-muted-foreground hover:bg-emerald/15 hover:text-emerald"
        >
          <Mail className="h-3.5 w-3.5" />
        </Link>
      )}
      {done && (
        <button
          type="button"
          onClick={() => doneM.mutate(l.id)}
          title="Mark done"
          className="rounded-md p-1.5 text-muted-foreground hover:bg-emerald/15 hover:text-emerald"
        >
          <Check className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  );

  const Col = ({ title, icon: Icon, count, children, empty }: any) => (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
          <Icon className="h-4 w-4" />
        </span>
        <h3 className="font-display text-sm font-semibold">{title}</h3>
        <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
          {count}
        </span>
      </div>
      {count === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul>{children}</ul>
      )}
    </div>
  );

  return (
    <div>
      <h2 className="mb-2 font-display text-lg font-semibold">Next actions</h2>
      <div className="grid gap-4 lg:grid-cols-3">
        <Col title="Follow-ups due" icon={Bell} count={due.length} empty="No follow-ups due today.">
          {due.map((l) => (
            <Row key={l.id} l={l} done />
          ))}
        </Col>
        <Col
          title="Replies waiting"
          icon={MessageSquareReply}
          count={replies.length}
          empty="No replies waiting."
        >
          {replies.map((l) => (
            <Row key={l.id} l={l} />
          ))}
        </Col>
        <Col
          title={`Nearest uncontacted${loc.city ? ` · ${loc.city}` : ""}`}
          icon={MapPin}
          count={nearby.length}
          empty={
            loc.coords
              ? "No uncontacted stores with a location."
              : "Turn on location, or add a home base in Settings."
          }
        >
          {nearby.map(({ l, d }) => (
            <Row
              key={l.id}
              l={l}
              meta={`${formatDistance(d)} · ${[l.city, l.state].filter(Boolean).join(", ")}`}
            />
          ))}
        </Col>
      </div>
    </div>
  );
}
