import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { Handshake, Phone, Mail, CalendarCheck } from "lucide-react";
import { isCleanEmail } from "@/lib/email-sanitize";

type L = {
  id: string;
  business_name: string;
  status: string;
  phone: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  updated_at?: string | null;
};

const DAY = 86400000;

// Stores closest to money: negotiating or with a meeting on the books,
// sorted by how long they've been sitting in that stage.
export function DealsToClose({ leads, onOpen }: { leads: L[]; onOpen: (l: any) => void }) {
  const deals = useMemo(
    () =>
      leads
        .filter((l) => l.status === "negotiating" || l.status === "meeting_scheduled")
        .map((l) => ({
          l,
          days: l.updated_at
            ? Math.max(0, Math.floor((Date.now() - +new Date(l.updated_at)) / DAY))
            : 0,
        }))
        .sort((a, b) => b.days - a.days)
        .slice(0, 6),
    [leads],
  );

  if (deals.length === 0) return null;

  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
          <Handshake className="h-4 w-4" />
        </span>
        <h3 className="font-display text-sm font-semibold">Deals to close</h3>
        <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
          {deals.length}
        </span>
      </div>
      <ul className="space-y-1">
        {deals.map(({ l, days }) => (
          <li
            key={l.id}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-accent/50"
          >
            <button type="button" onClick={() => onOpen(l)} className="min-w-0 flex-1 text-left">
              <div className="truncate text-sm font-medium">{l.business_name}</div>
              <div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                {l.status === "meeting_scheduled" ? (
                  <span className="inline-flex items-center gap-1 text-emerald">
                    <CalendarCheck className="h-3 w-3" /> Meeting set
                  </span>
                ) : (
                  <span className="text-emerald">Negotiating</span>
                )}
                <span>· {days === 0 ? "today" : `${days}d in stage`}</span>
              </div>
            </button>
            {l.phone && (
              <a
                href={`tel:${l.phone}`}
                title="Call"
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
          </li>
        ))}
      </ul>
    </div>
  );
}
