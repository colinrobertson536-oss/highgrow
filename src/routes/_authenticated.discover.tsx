import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/app/RouteError";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Search,
  Star,
  Phone,
  Globe,
  MapPin,
  Check,
  Plus,
  Compass,
  Loader2,
  LocateFixed,
  Navigation,
  Sparkles,
  ArrowRight,
} from "lucide-react";
import {
  searchBusinesses,
  importDiscovered,
  reverseGeocode,
  type DiscoveredPlace,
} from "@/lib/discovery.functions";
import { getDiscoverSnapshot, setDiscoverSnapshot } from "@/lib/discover-store";
import {
  useUserLocation,
  setUserLocation,
  applyFallbackLocation,
  FALLBACK_COORDS,
  FALLBACK_ADDRESS,
  clearUserLocation,
} from "@/lib/geo-store";
import { stateName, suggestNextStates, STATE_NAMES } from "@/lib/us-states";
import { addSearchedState, useSearchedStates } from "@/lib/searched-states";
import { getMyContext, getLeads } from "@/lib/crm.functions";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { DiscoveryEvidence } from "@/components/app/DiscoveryEvidence";
import { discoveryEvidence } from "@/lib/discovery-evidence";

export const Route = createFileRoute("/_authenticated/discover")({
  head: () => ({
    meta: [
      { title: "Discover Leads — Highgrow" },
      {
        name: "description",
        content:
          "Find dispensaries and smoke shops near you and add them straight into your pipeline.",
      },
      { property: "og:title", content: "Discover Leads — Highgrow" },
      {
        property: "og:description",
        content:
          "Find dispensaries and smoke shops near you and add them straight into your pipeline.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  errorComponent: ({ error, reset }) => <RouteError error={error} reset={reset} />,
  component: DiscoverPage,
});

// "Cannabis dispensary" and "Marijuana dispensary" mean the same thing, so we
// only list one category for it. "Smoke shop" and "Vape shop" are also merged
// into one category since they're the same kind of retail target.
const KEYWORD_PRESETS = [
  "Cannabis dispensary",
  "Smoke & vape shop",
  "CBD store",
  "Head shop",
  "Dispensary delivery",
];

// Some category chips expand to multiple underlying Google search queries.
const PRESET_QUERIES: Record<string, string[]> = {
  "Smoke & vape shop": ["Smoke shop", "Vape shop"],
};

// Meters -> human-friendly imperial distance.
function formatDistance(meters: number): string {
  const miles = meters / 1609.34;
  if (miles < 0.1) return `${Math.round(meters * 3.28084)} ft`;
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

function DiscoverPage() {
  const qc = useQueryClient();
  const runSearch = useServerFn(searchBusinesses);
  const runImport = useServerFn(importDiscovered);
  const runReverseGeo = useServerFn(reverseGeocode);
  const fetchContext = useServerFn(getMyContext);

  const { data: context } = useQuery({
    queryKey: ["my-context"],
    queryFn: () => fetchContext(),
  });
  const orgId = context?.currentOrgId ?? null;

  // Restore the last session snapshot so results/filters survive navigation.
  const snap = getDiscoverSnapshot();
  const [keywords, setKeywords] = useState<string[]>(snap.keywords);

  const [location, setLocation] = useState(snap.location);
  const [minRating, setMinRating] = useState(snap.minRating);
  const [openNow, setOpenNow] = useState(snap.openNow);
  const [requireWebsite, setRequireWebsite] = useState(snap.requireWebsite);
  const [requirePhone, setRequirePhone] = useState(snap.requirePhone);
  const [cannabisOnly, setCannabisOnly] = useState(snap.cannabisOnly);

  const [results, setResults] = useState<DiscoveredPlace[]>(snap.results);
  const [selected, setSelected] = useState<Set<string>>(new Set(snap.selected));
  const [searched, setSearched] = useState(snap.searched);
  const [geoLoading, setGeoLoading] = useState(false);

  // Shared, persisted location so "Use my location" stays activated (and keeps
  // the Leads "Near me" toggle active too).
  const geo = useUserLocation();
  const coords = geo.coords;
  const detectedState = geo.state;
  const detectedCity = geo.city;

  // Persist the working snapshot whenever anything meaningful changes.
  useEffect(() => {
    setDiscoverSnapshot({
      keywords,
      location,
      minRating,
      openNow,
      requireWebsite,
      requirePhone,
      cannabisOnly,
      results,
      selected: Array.from(selected),
      searched,
    });
  }, [
    keywords,
    location,
    minRating,
    openNow,
    requireWebsite,
    requirePhone,
    cannabisOnly,
    results,
    selected,
    searched,
  ]);

  // Every category the search should cover.
  const effectiveKeywords = () => [...keywords];

  const searchM = useMutation({
    mutationFn: async (
      override?: { coords?: { lat: number; lng: number } | null; location?: string } | null,
    ) => {
      if (!orgId) throw new Error("Select a workspace before searching.");
      const c = override === undefined ? coords : (override?.coords ?? null);
      const locText = override?.location !== undefined ? override.location : location;
      const list = effectiveKeywords();
      if (list.length === 0) throw new Error("Pick at least one category to search.");
      // Expand combined categories (e.g. Smoke & vape shop) into their
      // underlying Google queries, then de-duplicate.
      const queries = Array.from(new Set(list.flatMap((kw) => PRESET_QUERIES[kw] ?? [kw])));
      // Run each query and merge, de-duplicating by place.
      const batches = await Promise.all(
        queries.map((kw) =>
          runSearch({
            data: {
              org_id: orgId,
              keyword: kw,
              location: locText.trim() || null,
              latitude: c?.lat ?? null,
              longitude: c?.lng ?? null,
              radiusMeters: 24000,
              maxResults: 20,
              minRating: Number(minRating) || 0,
              openNow,
              requireWebsite,
              requirePhone,
              cannabisOnly,
            },
          }),
        ),
      );
      const map = new Map<string, DiscoveredPlace>();
      for (const arr of batches) {
        for (const p of arr) if (!map.has(p.place_id)) map.set(p.place_id, p);
      }
      const merged = Array.from(map.values());
      if (c) {
        merged.sort(
          (a, b) =>
            (a.distance_meters ?? Number.POSITIVE_INFINITY) -
            (b.distance_meters ?? Number.POSITIVE_INFINITY),
        );
      } else {
        merged.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
      }
      return { results: merged, locText };
    },
    onSuccess: ({ results: data, locText }) => {
      setResults(data);
      setSelected(new Set());
      setSearched(true);
      // Record every US state we touched with this search so future
      // "expand into a nearby state" suggestions skip ground we've covered.
      const seen = new Set<string>();
      for (const p of data) {
        if (p.state) seen.add(p.state.toUpperCase());
      }
      // Also parse a state code/name out of the searched location (handles
      // "Denver, CO" and "Colorado" alike).
      const loc = locText.trim();
      if (loc) {
        const parts = loc
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        for (const part of parts) {
          const up = part.toUpperCase();
          if (STATE_NAMES[up]) seen.add(up);
          else {
            const found = Object.entries(STATE_NAMES).find(
              ([, n]) => n.toLowerCase() === part.toLowerCase(),
            );
            if (found) seen.add(found[0]);
          }
        }
      }
      seen.forEach((s) => addSearchedState(s));
      if (data.length === 0) toast.info("No businesses matched your search.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const useMyLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error("Geolocation isn't supported on this device.");
      return;
    }
    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const c = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserLocation({ coords: c });
        setGeoLoading(false);
        toast.success("Location found — showing recommendations near you.");
        // Reverse geocode so the "Where" box reflects the user's state/city.
        runReverseGeo({ data: { latitude: c.lat, longitude: c.lng } })
          .then((g) => {
            if (!g) return;
            setUserLocation({
              state: g.state ?? null,
              stateName: g.state_name ?? null,
              city: g.city ?? null,
            });
            const label = [g.city, g.state].filter(Boolean).join(", ");
            if (label) setLocation(label);
          })
          .catch(() => {});
        searchM.mutate({ coords: c });
      },
      (err) => {
        setGeoLoading(false);
        // Location services off — fall back to a known base address so
        // "Near me" / recommendations still work.
        applyFallbackLocation();
        const c = FALLBACK_COORDS;
        setLocation("Highlands Ranch, CO");
        toast.info(
          err.code === err.PERMISSION_DENIED
            ? `Location off — using ${FALLBACK_ADDRESS} as your base.`
            : `Couldn't get your location — using ${FALLBACK_ADDRESS} as your base.`,
        );
        searchM.mutate({ coords: c });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  // Search a whole state by name (used by the "expand into" suggestions).
  const searchInState = (code: string) => {
    const name = stateName(code);
    setLocation(name);
    // Pass the new location explicitly — React state hasn't re-rendered yet,
    // so the mutation's closure would otherwise use the previous "Where" text.
    searchM.mutate({ coords: null, location: name });
  };

  const fetchLeads = useServerFn(getLeads);
  const { data: leadsForStates } = useQuery({
    queryKey: ["leads", "states-only"],
    queryFn: () => fetchLeads(),
    staleTime: 60_000,
  });
  const searchedStates = useSearchedStates();
  const coveredStates = useMemo(() => {
    const s = new Set<string>();
    searchedStates.forEach((c) => s.add(c));
    for (const l of leadsForStates ?? []) {
      if (l.state) {
        const up = String(l.state).toUpperCase();
        if (STATE_NAMES[up]) s.add(up);
      }
    }
    return s;
  }, [searchedStates, leadsForStates]);

  const nextStates = suggestNextStates(detectedState, 4, coveredStates);

  const toggleKeyword = (k: string) =>
    setKeywords((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));

  const importM = useMutation({
    mutationFn: async () => {
      if (!orgId) throw new Error("No workspace found");
      const places = results.filter((r) => selected.has(r.place_id) && !r.already_saved);
      // Import in chunks so any number of selected leads goes through.
      let imported = 0;
      let duplicates = 0;
      for (let i = 0; i < places.length; i += 50) {
        const chunk = places.slice(i, i + 50);
        const res = await runImport({
          data: {
            org_id: orgId,
            business_type: "auto",
            user_lat: coords?.lat ?? null,
            user_lng: coords?.lng ?? null,
            places: chunk,
          },
        });
        imported += res.imported;
        duplicates += res.duplicates;
      }
      return { imported, duplicates };
    },
    onSuccess: (res) => {
      const parts = [`${res.imported} saved to leads`];
      if (res.duplicates) parts.push(`${res.duplicates} already existed`);
      toast.success(parts.join(" · "));
      // Mark imported ones as saved in place.
      setResults((prev) =>
        prev.map((r) => (selected.has(r.place_id) ? { ...r, already_saved: true } : r)),
      );
      setSelected(new Set());
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Hide places that are already in your leads — only show fresh finds.
  const visibleResults = useMemo(() => results.filter((r) => !r.already_saved), [results]);

  const selectableIds = useMemo(() => visibleResults.map((r) => r.place_id), [visibleResults]);
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(selectableIds));

  const selectedCount = selected.size;

  return (
    <div className="mx-auto max-w-[1200px] space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald/15 text-emerald">
          <Compass className="h-5 w-5" />
        </span>
        <div>
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Discover</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Find real cannabis & smoke businesses and save them straight to your pipeline.
          </p>
        </div>
      </div>

      {/* Search panel */}
      <div className="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-card">
        <div className="grid gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">
              Where? (city, ZIP, county, state)
            </Label>
            <div className="relative">
              <MapPin className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Denver, CO"
                className="pl-9"
                onKeyDown={(e) => e.key === "Enter" && searchM.mutate(undefined)}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={coords ? "default" : "glass"}
            size="sm"
            onClick={useMyLocation}
            disabled={geoLoading || searchM.isPending}
          >
            {geoLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LocateFixed className="h-4 w-4" />
            )}
            {coords ? "Update my location" : "Use my location"}
          </Button>
          {coords && (
            <>
              <Badge variant="outline" className="border-emerald/30 bg-emerald/10 text-emerald">
                <Navigation className="mr-1 h-3 w-3" /> Sorting by distance
              </Badge>
              <button
                type="button"
                onClick={() => {
                  clearUserLocation();
                  toast.message("Location cleared. Results now rank by relevance.");
                }}
                className="text-xs text-muted-foreground underline-offset-2 hover:underline"
              >
                Clear
              </button>
            </>
          )}
        </div>

        {detectedState && (
          <div className="rounded-xl border border-emerald/25 bg-emerald/5 p-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <MapPin className="h-4 w-4 text-emerald" />
              You're in {detectedCity ? `${detectedCity}, ` : ""}
              {stateName(detectedState)}
            </div>
            {nextStates.length > 0 && (
              <div className="mt-2">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-gold" />
                  Expand your pipeline into a nearby state:
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {nextStates.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => searchInState(code)}
                      className="group inline-flex items-center gap-1 rounded-full border border-emerald/30 bg-emerald/10 px-3 py-1 text-xs font-medium text-emerald transition-colors hover:bg-emerald/20"
                    >
                      {stateName(code)}
                      <ArrowRight className="h-3 w-3 opacity-60 transition-transform group-hover:translate-x-0.5" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Categories (pick one or more)</Label>
          <div className="flex flex-wrap gap-1.5">
            {KEYWORD_PRESETS.map((k) => {
              const on = keywords.includes(k);
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => toggleKeyword(k)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                    on
                      ? "border-emerald/40 bg-emerald/15 text-emerald"
                      : "border-border text-muted-foreground hover:bg-accent",
                  )}
                >
                  {on && <Check className="h-3 w-3" />}
                  {k}
                </button>
              );
            })}
            {keywords
              .filter((k) => !KEYWORD_PRESETS.includes(k))
              .map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => toggleKeyword(k)}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald/40 bg-emerald/15 px-3 py-1 text-xs font-medium text-emerald"
                >
                  <Check className="h-3 w-3" />
                  {k}
                </button>
              ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <Label className="text-xs text-muted-foreground">Min rating</Label>
            <Select value={minRating} onValueChange={setMinRating}>
              <SelectTrigger className="w-[110px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">Any</SelectItem>
                <SelectItem value="3">3.0+</SelectItem>
                <SelectItem value="4">4.0+</SelectItem>
                <SelectItem value="4.5">4.5+</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <FilterToggle label="Cannabis only" checked={cannabisOnly} onChange={setCannabisOnly} />
          <FilterToggle label="Open now" checked={openNow} onChange={setOpenNow} />
          <FilterToggle label="Has website" checked={requireWebsite} onChange={setRequireWebsite} />
          <FilterToggle label="Has phone" checked={requirePhone} onChange={setRequirePhone} />
          <Button
            variant="hero"
            className="ml-auto"
            onClick={() => searchM.mutate(undefined)}
            disabled={searchM.isPending || effectiveKeywords().length === 0}
          >
            {searchM.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            Search
          </Button>
        </div>
      </div>

      {/* Action bar */}
      {visibleResults.length > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card/95 p-3 shadow-card backdrop-blur">
          <Button variant="ghost" size="sm" onClick={toggleAll}>
            {allSelected ? "Clear all" : "Select all"}
          </Button>
          <span className="text-sm text-muted-foreground">
            {selectedCount} selected · {visibleResults.length} found
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="hero"
              size="sm"
              disabled={selectedCount === 0 || importM.isPending}
              onClick={() => importM.mutate()}
            >
              {importM.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Save {selectedCount > 0 ? selectedCount : ""} to leads
            </Button>
          </div>
        </div>
      )}

      {/* Results */}
      {searchM.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
      ) : visibleResults.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {visibleResults.map((r) => (
            <PlaceCard
              key={r.place_id}
              place={r}
              selected={selected.has(r.place_id)}
              onToggle={() => toggle(r.place_id)}
            />
          ))}
        </div>
      ) : searched ? (
        <EmptyState
          title="No new results"
          subtitle="Everything nearby is already in your leads, or try a broader keyword or a different location."
        />
      ) : (
        <EmptyState
          title="Start discovering"
          subtitle="Tap “Use my location” for nearby recommendations, or search a business type and a city."
        />
      )}
    </div>
  );
}

function PlaceCard({
  place,
  selected,
  onToggle,
}: {
  place: DiscoveredPlace;
  selected: boolean;
  onToggle: () => void;
}) {
  const disabled = place.already_saved;
  const hasRetrievalDate = !!discoveryEvidence(place).retrievedAt;
  return (
    <div
      role={disabled ? undefined : "button"}
      tabIndex={disabled ? undefined : 0}
      onClick={disabled ? undefined : onToggle}
      onKeyDown={
        disabled
          ? undefined
          : (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onToggle();
              }
            }
      }
      className={cn(
        "flex flex-col rounded-2xl border bg-card p-4 shadow-card transition-colors",
        disabled ? "" : "cursor-pointer hover:border-emerald/40",
        selected && !disabled ? "border-emerald/50 ring-1 ring-emerald/30" : "border-border",
      )}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5">
          {disabled ? (
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-emerald/15 text-emerald">
              <Check className="h-3.5 w-3.5" />
            </span>
          ) : (
            <Checkbox
              checked={selected}
              onCheckedChange={onToggle}
              aria-label={selected ? "Deselect" : "Select"}
              className="pointer-events-none"
            />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate font-medium">{place.name}</h3>
            {place.rating != null && (
              <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-gold">
                <Star className="h-3.5 w-3.5 fill-gold" />
                {place.rating.toFixed(1)}
                <span className="text-muted-foreground">({place.review_count ?? 0})</span>
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{place.address}</p>
          {place.distance_meters != null && (
            <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-emerald">
              <Navigation className="h-3 w-3" /> {formatDistance(place.distance_meters)} away
            </span>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {place.phone && (
          <span className="flex items-center gap-1.5">
            <Phone className="h-3 w-3" /> {place.phone}
          </span>
        )}
        {place.website && (
          <a
            href={place.website}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="flex items-center gap-1.5 hover:text-emerald"
          >
            <Globe className="h-3 w-3" /> Website
          </a>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Badge
          variant="outline"
          className={
            place.inferred_type === "dispensary"
              ? "border-emerald/30 bg-emerald/10 text-emerald"
              : "border-gold/30 bg-gold/10 text-gold"
          }
        >
          {place.inferred_type === "dispensary" ? "Dispensary" : "Smoke shop"}
        </Badge>
        {place.open_now != null && (
          <Badge
            variant="outline"
            className={
              place.open_now
                ? "border-emerald/30 bg-emerald/10 text-emerald"
                : "border-border bg-muted text-muted-foreground"
            }
          >
            {hasRetrievalDate
              ? place.open_now
                ? "Open when retrieved"
                : "Closed when retrieved"
              : "Opening status date unknown"}
          </Badge>
        )}
        {disabled && (
          <Badge variant="outline" className="border-emerald/30 bg-emerald/10 text-emerald">
            <Check className="mr-1 h-3 w-3" /> In your leads
          </Badge>
        )}
      </div>
      <DiscoveryEvidence place={place} />
    </div>
  );
}

function FilterToggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(!!v)} />
      <span className="text-muted-foreground">{label}</span>
    </label>
  );
}

function EmptyState({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border p-16 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald/10 text-emerald">
        <Compass className="h-6 w-6" />
      </span>
      <h3 className="mt-3 font-medium">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{subtitle}</p>
    </div>
  );
}
