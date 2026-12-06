import { useEffect, useMemo, useState } from "react";
import { Flame, Phone, Mail, X } from "lucide-react";
import { readSet, writeSet } from "@/lib/local-store";

type L = {
  id: string;
  business_name: string;
  status: string;
  city: string | null;
  phone?: string | null;
  email?: string | null;
  updated_at?: string | null;
};

const HOT = new Set(["replied", "meeting_scheduled", "negotiating"]);
const WINDOW_MS = 48 * 3600 * 1000;
const SEEN_KEY = "greenreach.hot.dismissed";

// Gold banner for stores that just warmed up (replied / meeting / negotiating in the last 48h).
export function HotLeadBanner({ leads, onOpen }: { leads: L[]; onOpen: (l: any) => void }) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  useEffect(() => setDismissed(readSet(SEEN_KEY)), []);

  const hot = useMemo(
    () =>
      leads
        .filter(
          (l) =>
            HOT.has(l.status) &&
            l.updated_at &&
            Date.now() - +new Date(l.updated_at) < WINDOW_MS &&
            !dismissed.has(`${l.id}:${l.status}`),
        )
        .sort((a, b) => +new Date(b.updated_at!) - +new Date(a.updated_at!))
        .slice(0, 5),
    [leads, dismissed],
  );

  if (hot.length === 0) return null;

  const dismiss = (l: L) => {
    const n = new Set(dismissed);
    n.add(`${l.id}:${l.status}`);
    writeSet(SEEN_KEY, n);
    setDismissed(n);
  };

  return (
    <div className="rounded-2xl border border-gold/40 bg-gold/10 p-4">
      <div className="mb-2 flex items-center gap-2">
        <Flame className="h-4 w-4 text-gold" />
        <h3 className="font-display text-sm font-semibold">Hot leads — answer fast</h3>
        <span className="text-xs text-muted-foreground">Warmed up in the last 48 hours</span>
      </div>
      <ul className="space-y-1.5">
        {hot.map((l) => (
          <li key={l.id} className="flex items-center gap-2 rounded-xl bg-card/70 px-3 py-2">
            <button type="button" onClick={() => onOpen(l)} className="min-w-0 flex-1 text-left">
              <div className="truncate text-sm font-medium hover:text-gold">{l.business_name}</div>
              <div className="truncate text-xs text-muted-foreground">
                {l.status === "replied"
                  ? "Replied"
                  : l.status === "meeting_scheduled"
                    ? "Meeting set"
                    : "Negotiating"}
                {l.city ? ` · ${l.city}` : ""}
              </div>
            </button>
            {l.phone && (
              <a
                href={`tel:${l.phone}`}
                title="Call"
                className="rounded-full border border-border p-1.5 hover:border-gold hover:text-gold"
              >
                <Phone className="h-3.5 w-3.5" />
              </a>
            )}
            {l.email && (
              <a
                href={`mailto:${l.email}`}
                title="Email"
                className="rounded-full border border-border p-1.5 hover:border-gold hover:text-gold"
              >
                <Mail className="h-3.5 w-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={() => dismiss(l)}
              title="Got it"
              className="rounded-full p-1.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
