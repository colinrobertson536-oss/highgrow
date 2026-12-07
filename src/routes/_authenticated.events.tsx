import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/app/RouteError";
import {
  CalendarDays,
  MapPin,
  ExternalLink,
  Users,
  Search,
  CalendarPlus,
  Navigation,
  AlertCircle,
} from "lucide-react";
import {
  CANNABIS_EVENTS,
  EVENT_CATEGORY_LABEL,
  EVENTS_VERIFIED_AT,
  eventCoords,
  type CannabisEvent,
  type EventCategory,
} from "@/lib/cannabis-events";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useEnsureLocation } from "@/lib/geo-store";
import { haversineMeters, formatDistance } from "@/lib/proximity";

export const Route = createFileRoute("/_authenticated/events")({
  head: () => ({
    meta: [
      { title: "Cannabis Events — Highgrow" },
      {
        name: "description",
        content:
          "A consolidated calendar of cannabis trade shows, conferences, festivals and competitions worth attending.",
      },
      { property: "og:title", content: "Cannabis Events — Highgrow" },
      {
        property: "og:description",
        content: "Every major cannabis trade show, expo and festival in one place, sorted by date.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  errorComponent: ({ error, reset }) => <RouteError error={error} reset={reset} />,
  component: EventsPage,
});

const FILTERS: { key: "all" | EventCategory | "b2b"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "b2b", label: "Buyer-heavy" },
  { key: "trade_show", label: "Trade shows" },
  { key: "conference", label: "Conferences" },
  { key: "festival", label: "Festivals" },
  { key: "competition", label: "Competitions" },
  { key: "networking", label: "Networking" },
];

type RegionKey = "all" | "USA" | "Canada" | "Other";
const REGIONS: { key: RegionKey; label: string }[] = [
  { key: "all", label: "Everywhere" },
  { key: "USA", label: "USA" },
  { key: "Canada", label: "Canada" },
  { key: "Other", label: "International" },
];

function formatRange(e: CannabisEvent) {
  const s = new Date(`${e.start}T12:00:00`);
  const en = new Date(`${e.end}T12:00:00`);
  const month = (d: Date) => d.toLocaleDateString(undefined, { month: "short" });
  if (e.start === e.end) {
    return `${month(s)} ${s.getDate()}, ${s.getFullYear()}`;
  }
  if (s.getMonth() === en.getMonth()) {
    return `${month(s)} ${s.getDate()}–${en.getDate()}, ${s.getFullYear()}`;
  }
  return `${month(s)} ${s.getDate()} – ${month(en)} ${en.getDate()}, ${en.getFullYear()}`;
}

function daysAway(e: CannabisEvent) {
  const diff = Math.ceil((new Date(`${e.start}T12:00:00`).getTime() - Date.now()) / 86400000);
  if (diff < 0) return "Past";
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff < 60) return `In ${diff} days`;
  return `In ${Math.round(diff / 30)} months`;
}

function monthKey(iso: string) {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function icsDate(iso: string, addDay = false) {
  const d = new Date(`${iso}T12:00:00`);
  if (addDay) d.setDate(d.getDate() + 1);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

function downloadIcs(e: CannabisEvent) {
  const esc = (s: string) => s.replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Highgrow//Cannabis Events//EN",
    "BEGIN:VEVENT",
    `UID:${e.id}@greenreach`,
    `DTSTAMP:${icsDate(new Date().toISOString().slice(0, 10))}T000000Z`,
    `DTSTART;VALUE=DATE:${icsDate(e.start)}`,
    `DTEND;VALUE=DATE:${icsDate(e.end, true)}`,
    `SUMMARY:${esc(e.name)}`,
    `LOCATION:${esc(`${e.city}, ${e.state}`)}`,
    `DESCRIPTION:${esc(`${e.blurb}\n${e.url}`)}`,
    `URL:${e.url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${e.id}.ics`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function EventsPage() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  const [region, setRegion] = useState<RegionKey>("all");
  const [q, setQ] = useState("");
  const { coords } = useEnsureLocation();

  const events = useMemo(() => {
    const term = q.trim().toLowerCase();
    return CANNABIS_EVENTS.filter((e) => {
      if (region !== "all" && e.country !== region) return false;
      if (filter === "b2b" && !e.b2b) return false;
      if (filter !== "all" && filter !== "b2b" && e.category !== filter) return false;
      if (!term) return true;
      return (
        e.name.toLowerCase().includes(term) ||
        e.city.toLowerCase().includes(term) ||
        e.state.toLowerCase().includes(term) ||
        e.country.toLowerCase().includes(term)
      );
    }).sort((a, b) => a.start.localeCompare(b.start));
  }, [filter, region, q]);

  const now = Date.now();
  const upcoming = events.filter((e) => new Date(`${e.end}T23:59:59`).getTime() >= now);
  const past = events.filter((e) => new Date(`${e.end}T23:59:59`).getTime() < now);

  const groups = useMemo(() => {
    const map = new Map<string, CannabisEvent[]>();
    upcoming.forEach((e) => {
      const k = monthKey(e.start);
      const arr = map.get(k);
      if (arr) arr.push(e);
      else map.set(k, [e]);
    });
    return [...map.entries()];
  }, [upcoming]);

  const distanceFor = (e: CannabisEvent) => {
    if (!coords) return null;
    const c = eventCoords(e);
    if (!c) return null;
    return formatDistance(haversineMeters(coords.lat, coords.lng, c.lat, c.lng));
  };

  let index = 0;

  const renderCard = (e: CannabisEvent, isPast: boolean) => {
    index += 1;
    const dist = distanceFor(e);
    return (
      <article
        key={e.id}
        className={cn(
          "flex flex-col rounded-2xl border bg-card p-5 shadow-sm transition-shadow hover:shadow-md",
          isPast && "opacity-55",
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="flex items-start gap-2 font-display text-base font-semibold leading-snug">
            <span className="mt-0.5 shrink-0 text-xs font-bold text-muted-foreground">
              {index}.
            </span>
            {e.name}
          </h3>
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {EVENT_CATEGORY_LABEL[e.category]}
          </span>
        </div>

        <div className="mt-3 space-y-1.5 text-sm text-muted-foreground">
          <p className="flex flex-wrap items-center gap-2">
            <CalendarDays className="h-4 w-4 shrink-0" />
            {formatRange(e)}
            <span className="text-xs text-muted-foreground/70">· {daysAway(e)}</span>
          </p>
          {e.dateConfirmed === false && (
            <p className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              Approximate window — confirm with the organizer
            </p>
          )}
          <p className="flex flex-wrap items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0" />
            {e.city}, {e.state} · {e.country}
            {dist && (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px]">
                <Navigation className="h-3 w-3" />
                {dist} away
              </span>
            )}
          </p>
          {e.b2b && (
            <p className="flex items-center gap-2 text-emerald">
              <Users className="h-4 w-4 shrink-0" />
              Retail buyers attend
            </p>
          )}
        </div>

        <p className="mt-3 flex-1 text-sm leading-relaxed">{e.blurb}</p>

        <div className="mt-4 flex items-center gap-4">
          <a
            href={e.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald hover:underline"
          >
            Official site
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <button
            type="button"
            onClick={() => downloadIcs(e)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground hover:underline"
          >
            <CalendarPlus className="h-3.5 w-3.5" />
            Add to calendar
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 p-4 sm:p-6 lg:p-8">
      <header className="space-y-1">
        <h1 className="font-display text-2xl font-bold">Events</h1>
        <p className="text-sm text-muted-foreground">
          Cannabis trade shows, expos, festivals and competitions in one place. Buyer-heavy shows
          are the fastest path to shelf space.
        </p>
        <p className="text-xs text-muted-foreground/70">
          {CANNABIS_EVENTS.length} events · dates cross-checked{" "}
          {new Date(`${EVENTS_VERIFIED_AT}T12:00:00`).toLocaleDateString(undefined, {
            month: "long",
            day: "numeric",
            year: "numeric",
          })}{" "}
          — always confirm on the official site before booking travel.
        </p>
      </header>

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by event, city or state"
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {REGIONS.map((r) => (
              <Button
                key={r.key}
                size="sm"
                variant={region === r.key ? "secondary" : "ghost"}
                onClick={() => setRegion(r.key)}
              >
                {r.label}
              </Button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Button
              key={f.key}
              size="sm"
              variant={filter === f.key ? "default" : "outline"}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </Button>
          ))}
        </div>
      </div>

      {upcoming.length === 0 && past.length === 0 && (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          No events match that search.
        </p>
      )}

      {groups.map(([month, list]) => (
        <section key={month} className="space-y-3">
          <div className="flex items-center gap-3">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              {month}
            </h2>
            <span className="text-xs text-muted-foreground/60">
              {list.length} event{list.length === 1 ? "" : "s"}
            </span>
            <div className="h-px flex-1 bg-border" />
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {list.map((e) => renderCard(e, false))}
          </div>
        </section>
      ))}

      {past.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-3">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Already happened
            </h2>
            <div className="h-px flex-1 bg-border" />
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {past.map((e) => renderCard(e, true))}
          </div>
        </section>
      )}
    </div>
  );
}
