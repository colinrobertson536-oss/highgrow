import { useAuth } from "@/lib/auth";
import { readPersonal } from "@/lib/browser-drafts";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Route as RouteIcon,
  X,
  Sparkles,
  Loader2,
  Navigation,
  Check,
  Phone,
  LocateFixed,
} from "lucide-react";
import { logCall, getMyContext } from "@/lib/crm.functions";
import { scheduleDayRoute, createTask } from "@/lib/tasks.functions";
import { visitBrief } from "@/lib/field-ai.functions";
import {
  useUserLocation,
  setUserLocation,
  applyFallbackLocation,
  FALLBACK_COORDS,
} from "@/lib/geo-store";
import { haversineMeters, formatDistance } from "@/lib/proximity";
import { generateCallScript } from "@/lib/call-script";
import { Button } from "@/components/ui/button";

type L = {
  id: string;
  org_id?: string | null;
  business_name: string;
  status: string;
  buyer_name: string | null;
  owner_name: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  business_type?: string | null;
  products_sold?: string | null;
  rating?: number | null;
  latitude: number;
  longitude: number;
};

// Greedy nearest-neighbour loop starting at the user's location.
function orderRoute(start: { lat: number; lng: number }, stops: L[]) {
  const left = [...stops];
  const out: { l: L; leg: number }[] = [];
  let cur = start;
  while (left.length) {
    let bi = 0,
      bd = Infinity;
    left.forEach((s, i) => {
      const d = haversineMeters(cur.lat, cur.lng, s.latitude, s.longitude);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    });
    const [s] = left.splice(bi, 1);
    out.push({ l: s, leg: bd });
    cur = { lat: s.latitude, lng: s.longitude };
  }
  return out;
}

export function DayRoutePanel({ leads, onClose }: { leads: L[]; onClose: () => void }) {
  const { user } = useAuth();
  const loc = useUserLocation();
  const [locating, setLocating] = useState(false);
  const start = loc.coords ?? FALLBACK_COORDS;
  const usingFallback = !loc.coords;

  const requestLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      applyFallbackLocation();
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setUserLocation({
          coords: { lat: pos.coords.latitude, lng: pos.coords.longitude },
          city: null,
        });
      },
      () => {
        setLocating(false);
        applyFallbackLocation();
        toast.info("Couldn't get your location — using Highlands Ranch.");
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 },
    );
  };

  // Ask for the real location as soon as the panel opens, if we don't have one.
  useEffect(() => {
    if (!loc.coords) requestLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [count, setCount] = useState(8);
  const [visited, setVisited] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<string | null>(null);
  const [briefs, setBriefs] = useState<
    Record<string, { sells: string; ask_for: string; opener: string } | "loading">
  >({});
  const brief = useServerFn(visitBrief);
  const getBrief = async (l: L) => {
    if (briefs[l.id]) {
      setBriefs((b) => {
        const n = { ...b };
        delete n[l.id];
        return n;
      });
      return;
    }
    setBriefs((b) => ({ ...b, [l.id]: "loading" }));
    try {
      const personal =
        user && l.org_id ? readPersonal({ userId: user.id, orgId: l.org_id }, l.id) : null;
      const r = await brief({
        data: {
          business_name: l.business_name,
          business_type: l.business_type ?? null,
          city: l.city,
          contact: l.buyer_name ?? l.owner_name,
          products: l.products_sold ?? null,
          rating: l.rating != null ? Number(l.rating) : null,
          personal,
          org_id: l.org_id ?? null,
          lead_id: l.id,
        },
      });
      setBriefs((b) => ({ ...b, [l.id]: r }));
    } catch (e) {
      setBriefs((b) => {
        const n = { ...b };
        delete n[l.id];
        return n;
      });
      toast.error((e as Error).message);
    }
  };
  const qc = useQueryClient();
  const call = useServerFn(logCall);
  const saveRoute = useServerFn(scheduleDayRoute);
  const [scheduled, setScheduled] = useState(false);
  const scheduleM = useMutation({
    mutationFn: (ids: string[]) => saveRoute({ data: { lead_ids: ids } }),
    onSuccess: (result) => {
      setScheduled(true);
      toast.success(
        result.created
          ? `${result.created} route stops added to Tasks`
          : "Route already saved for today",
      );
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const fetchCtx = useServerFn(getMyContext);
  const { data: myCtx } = useQuery({ queryKey: ["my-context"], queryFn: () => fetchCtx() });
  const newTask = useServerFn(createTask);
  const visitM = useMutation({
    mutationFn: (id: string) => call({ data: { id } }),
    onSuccess: (_d, id) => {
      setVisited((v) => new Set(v).add(id));
      qc.invalidateQueries({ queryKey: ["leads"] });
      // A visit without a follow-up usually dies — schedule one 3 days out.
      const orgId = myCtx?.currentOrgId;
      const lead = leads.find((x) => x.id === id);
      if (orgId && lead) {
        const due = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
        newTask({
          data: {
            org_id: orgId,
            lead_id: id,
            title: `Follow up with ${lead.business_name}`,
            task_type: "call",
            priority: "medium",
            due_date: due,
            notes: "auto:visit-followup",
          },
        })
          .then(() => {
            toast.success("Visit logged — follow-up set for 3 days out");
            qc.invalidateQueries({ queryKey: ["tasks"] });
          })
          .catch(() => toast.success("Visit logged"));
      } else {
        toast.success("Visit logged");
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const route = useMemo(() => {
    const pool = leads
      .filter((l) => l.status === "new_lead" || l.status === "researching")
      .map((l) => ({ l, d: haversineMeters(start.lat, start.lng, l.latitude, l.longitude) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, count)
      .map((x) => x.l);
    return orderRoute(start, pool);
  }, [leads, start.lat, start.lng, count]);

  useEffect(() => {
    setScheduled(false);
  }, [count, start.lat, start.lng]);

  const total = route.reduce((n, r) => n + r.leg, 0);
  const dest = (l: L) =>
    encodeURIComponent(
      l.address ? `${l.address}, ${l.city ?? ""} ${l.state ?? ""}` : `${l.latitude},${l.longitude}`,
    );
  // Google Maps allows up to 9 waypoints in a shared directions link.
  const fullLink = route.length
    ? `https://www.google.com/maps/dir/?api=1&origin=${start.lat},${start.lng}&destination=${dest(route[route.length - 1].l)}&travelmode=driving${
        route.length > 1
          ? `&waypoints=${route
              .slice(0, -1)
              .slice(0, 9)
              .map((r) => dest(r.l))
              .join("%7C")}`
          : ""
      }`
    : "";

  return (
    <div className="absolute right-3 top-3 bottom-3 z-20 flex w-[360px] max-w-[calc(100%-1.5rem)] flex-col rounded-2xl border border-border bg-card shadow-card">
      <div className="flex items-center gap-2 border-b border-border p-3">
        <RouteIcon className="h-4 w-4 text-emerald" />
        <h3 className="font-display text-sm font-semibold">Day route</h3>
        <select
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
          className="ml-auto rounded-md border border-border bg-background px-2 py-1 text-xs"
        >
          {[5, 8, 10].map((n) => (
            <option key={n} value={n}>
              {n} stops
            </option>
          ))}
        </select>
        <button onClick={onClose} className="rounded-md p-1 text-muted-foreground hover:bg-accent">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-muted-foreground">
        <span className="flex min-w-0 items-center gap-1.5">
          <button
            onClick={requestLocation}
            disabled={locating}
            title="Use my current location"
            className="shrink-0 rounded-md p-1 text-emerald hover:bg-accent disabled:opacity-50"
          >
            <LocateFixed className={`h-3.5 w-3.5 ${locating ? "animate-pulse" : ""}`} />
          </button>
          <span className="truncate">
            From {loc.city ?? (usingFallback ? "Highlands Ranch (fallback)" : "your location")} · ~
            {formatDistance(total)} straight-line
          </span>
        </span>
        {fullLink && (
          <a
            href={fullLink}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium text-emerald hover:underline"
          >
            <Navigation className="h-3 w-3" /> Open in Maps
          </a>
        )}
      </div>
      {route.length > 0 && (
        <div className="border-b border-border px-3 pb-2">
          <Button
            size="sm"
            className="w-full"
            disabled={scheduleM.isPending || scheduled}
            onClick={() => scheduleM.mutate(route.map(({ l }) => l.id))}
          >
            {scheduled ? <Check /> : <RouteIcon />}
            {scheduled
              ? "Scheduled for today"
              : scheduleM.isPending
                ? "Saving route…"
                : "Schedule today's route"}
          </Button>
        </div>
      )}
      <ol className="flex-1 space-y-2 overflow-y-auto px-3 pb-3">
        {route.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No uncontacted stores with a location.
          </p>
        )}
        {route.map(({ l, leg }, i) => {
          const done = visited.has(l.id);
          return (
            <li
              key={l.id}
              className={`rounded-xl border border-border p-3 ${done ? "opacity-50" : ""}`}
            >
              <div className="flex items-start gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald/15 text-xs font-semibold text-emerald">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{l.business_name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {formatDistance(leg)} leg · {[l.city, l.state].filter(Boolean).join(", ")}
                  </div>
                  {(l.buyer_name || l.owner_name) && (
                    <div className="text-xs">Ask for {l.buyer_name ?? l.owner_name}</div>
                  )}
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant={done ? "secondary" : "default"}
                  disabled={done || visitM.isPending}
                  onClick={() => visitM.mutate(l.id)}
                >
                  <Check className="h-3.5 w-3.5" /> {done ? "Visited" : "Log visit"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => getBrief(l)}
                  disabled={briefs[l.id] === "loading"}
                >
                  {briefs[l.id] === "loading" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}{" "}
                  Brief
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setExpanded(expanded === l.id ? null : l.id)}
                >
                  Script
                </Button>
                {l.phone && (
                  <Button size="sm" variant="ghost" asChild>
                    <a href={`tel:${l.phone}`}>
                      <Phone className="h-3.5 w-3.5" />
                    </a>
                  </Button>
                )}
              </div>
              {briefs[l.id] &&
                briefs[l.id] !== "loading" &&
                (() => {
                  const b = briefs[l.id] as { sells: string; ask_for: string; opener: string };
                  return (
                    <div className="mt-2 space-y-1 rounded-lg border border-emerald/30 bg-emerald/5 p-2 text-xs">
                      <div>
                        <span className="font-semibold">Products on file:</span> {b.sells}
                      </div>
                      <div>
                        <span className="font-semibold">Contact / question:</span> {b.ask_for}
                      </div>
                      <div>
                        <span className="font-semibold">Say:</span> "{b.opener}"
                      </div>
                    </div>
                  );
                })()}
              {expanded === l.id && (
                <p className="mt-2 whitespace-pre-line rounded-lg bg-muted/40 p-2 text-xs">
                  {(() => {
                    const c = generateCallScript(l);
                    return `${c.opener}\n\n${c.pitch}\n\n${c.ask}`;
                  })()}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
