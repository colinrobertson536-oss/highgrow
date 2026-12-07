/// <reference types="google.maps" />
import { isCreator } from "@/lib/crm-constants";
import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/app/RouteError";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { MarkerClusterer } from "@googlemaps/markerclusterer";
import { getLeads } from "@/lib/crm.functions";
import { getMapsBrowserKey } from "@/lib/connections.functions";
import { Link } from "@tanstack/react-router";
import { DayRoutePanel } from "@/components/app/DayRoutePanel";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/map")({
  head: () => ({
    meta: [
      { title: "Lead Map — Highgrow" },
      {
        name: "description",
        content: "Visualize every lead across the US, Canada, and Mexico on an interactive map.",
      },
      { property: "og:title", content: "Lead Map — Highgrow" },
      {
        property: "og:description",
        content: "See where your cannabis leads are across North America.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  errorComponent: ({ error, reset }) => <RouteError error={error} reset={reset} />,
  component: MapPage,
});

// Public GeoJSON sources (CORS-enabled via raw.githubusercontent.com).
const GEO_SOURCES: { url: string; country: "US" | "CA" | "MX" }[] = [
  {
    url: "https://raw.githubusercontent.com/PublicaMundi/MappingAPI/master/data/geojson/us-states.json",
    country: "US",
  },
  {
    url: "https://raw.githubusercontent.com/codeforgermany/click_that_hood/main/public/data/canada.geojson",
    country: "CA",
  },
  {
    url: "https://raw.githubusercontent.com/codeforgermany/click_that_hood/main/public/data/mexico.geojson",
    country: "MX",
  },
];

// Small Mexican states/federal entities to omit from the map for clarity.
const HIDE_MX_STATES = new Set(
  [
    "aguascalientes",
    "colima",
    "distrito federal",
    "ciudad de mexico",
    "ciudad de méxico",
    "morelos",
    "tlaxcala",
    "queretaro",
    "querétaro",
    "queretaro de arteaga",
    "querétaro de arteaga",
    "hidalgo",
    "mexico",
    "méxico",
    "estado de mexico",
    "estado de méxico",
  ].map((s) => s.toLowerCase()),
);

const STATUS_COLORS: Record<string, string> = {
  new: "#10b981",
  contacted: "#3b82f6",
  negotiating: "#f59e0b",
  meeting_scheduled: "#8b5cf6",
  bounced: "#ef4444",
  closed_won: "#059669",
  closed_lost: "#6b7280",
};

const STATUS_LABELS: { value: string; label: string }[] = [
  { value: "all", label: "All" },
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "negotiating", label: "Negotiating" },
  { value: "meeting_scheduled", label: "Meeting" },
  { value: "bounced", label: "Bounced" },
];

// Dark charcoal + emerald basemap style — mirrors the app's UI.
const DARK_MAP_STYLE: google.maps.MapTypeStyle[] = [
  { elementType: "geometry", stylers: [{ color: "#0f1a17" }] },
  { elementType: "labels", stylers: [{ visibility: "off" }] },
  {
    featureType: "administrative.country",
    elementType: "geometry.stroke",
    stylers: [{ color: "#10b981" }, { weight: 1.2 }],
  },
  {
    featureType: "administrative.province",
    elementType: "geometry.stroke",
    stylers: [{ color: "#065f46" }],
  },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "road", stylers: [{ visibility: "off" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  { featureType: "landscape", elementType: "geometry", stylers: [{ color: "#0f1a17" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#050c0a" }] },
  { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#334155" }] },
];

type MapsWindow = Window & { google?: typeof google; __initHighgrowMap?: () => void };
const mapsWindow = () => window as MapsWindow;

let mapsLoader: Promise<typeof google> | null = null;
function loadGoogleMaps(browserKey: string): Promise<typeof google> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  const ready = mapsWindow().google;
  if (ready?.maps) return Promise.resolve(ready);
  if (mapsLoader) return mapsLoader;
  mapsLoader = new Promise((resolve, reject) => {
    mapsWindow().__initHighgrowMap = () => resolve(mapsWindow().google!);
    const script = document.createElement("script");
    const params = new URLSearchParams({
      key: browserKey,
      loading: "async",
      callback: "__initHighgrowMap",
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
    script.async = true;
    script.onerror = () => reject(new Error("Failed to load Google Maps"));
    document.head.appendChild(script);
  });
  return mapsLoader;
}

function MapPage() {
  const fetchLeads = useServerFn(getLeads);
  const { data: leads = [], isLoading } = useQuery({
    queryKey: ["leads"],
    queryFn: () => fetchLeads({}),
  });

  const fetchMapsKey = useServerFn(getMapsBrowserKey);
  const { data: mapsKeyData, isLoading: mapsKeyLoading } = useQuery({
    queryKey: ["maps-browser-key"],
    queryFn: () => fetchMapsKey(),
    staleTime: Infinity,
  });
  const BROWSER_KEY = mapsKeyData?.key ?? null;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const clustererRef = useRef<MarkerClusterer | null>(null);
  const markersRef = useRef<google.maps.Marker[]>([]);
  const infoRef = useRef<google.maps.InfoWindow | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [routeOpen, setRouteOpen] = useState(false);

  const withCoords = useMemo(
    () =>
      leads.filter(
        (l): l is typeof l & { latitude: number; longitude: number } =>
          typeof l.latitude === "number" && typeof l.longitude === "number",
      ),
    [leads],
  );
  // Creators are social accounts with no address, so they're never plotted.
  const stores = leads.filter((l) => !isCreator(l));
  const missing = stores.filter(
    (l) => typeof l.latitude !== "number" || typeof l.longitude !== "number",
  ).length;

  // Init map once.
  useEffect(() => {
    let cancelled = false;
    if (!containerRef.current || !BROWSER_KEY) return;
    loadGoogleMaps(BROWSER_KEY)
      .then((g) => {
        if (cancelled || !containerRef.current) return;
        const map = new g.maps.Map(containerRef.current, {
          center: { lat: 39.5, lng: -98.35 },
          zoom: 4,
          minZoom: 3,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
          backgroundColor: "#0a1410",
          styles: DARK_MAP_STYLE,
        });
        mapRef.current = map;
        infoRef.current = new g.maps.InfoWindow();

        // Fit to US + Canada + Mexico.
        const bounds = new g.maps.LatLngBounds({ lat: 14.5, lng: -125 }, { lat: 60, lng: -66 });
        map.fitBounds(bounds);

        // Emerald borders, subtle fill, thicker outline on country layer.
        map.data.setStyle((feature) => {
          const isCountry = feature.getProperty("__country__isBorder") === true;
          return {
            strokeColor: "#10b981",
            strokeWeight: isCountry ? 1.6 : 0.9,
            strokeOpacity: isCountry ? 0.9 : 0.55,
            fillColor: "#10b981",
            fillOpacity: 0.04,
            clickable: false,
          };
        });

        // Load each source and tag features with their country + drop tiny MX states.
        GEO_SOURCES.forEach((s) => {
          map.data.loadGeoJson(s.url, undefined, (features) => {
            if (!features) return;
            for (const f of features) {
              f.setProperty("__country", s.country);
              const rawName =
                (f.getProperty("name") as string | undefined) ??
                (f.getProperty("NAME") as string | undefined) ??
                "";
              if (s.country === "MX" && HIDE_MX_STATES.has(rawName.trim().toLowerCase())) {
                map.data.remove(f);
              }
            }
          });
        });

        // Persistent state/province labels once features load.
        const labelMarkers: google.maps.Marker[] = [];
        map.data.addListener("addfeature", (e: any) => {
          const feature = e.feature as google.maps.Data.Feature;
          const country = feature.getProperty("__country") as "US" | "CA" | "MX" | undefined;
          const name =
            (feature.getProperty("name") as string | undefined) ??
            (feature.getProperty("NAME") as string | undefined);
          if (!name) return;
          if (country === "MX" && HIDE_MX_STATES.has(name.trim().toLowerCase())) {
            return;
          }
          const geom = feature.getGeometry();
          if (!geom) return;
          const b = new g.maps.LatLngBounds();
          geom.forEachLatLng((ll: google.maps.LatLng) => b.extend(ll));
          const center = b.getCenter();
          const marker = new g.maps.Marker({
            position: center,
            map,
            clickable: false,
            icon: {
              path: g.maps.SymbolPath.CIRCLE,
              scale: 0,
              fillOpacity: 0,
              strokeOpacity: 0,
            },
            label: {
              text: name,
              color: "#e5e7eb",
              fontSize: "10px",
              fontWeight: "600",
            },
            zIndex: 1,
          });
          labelMarkers.push(marker);
        });

        // Hide labels when very zoomed out to reduce clutter.
        map.addListener("zoom_changed", () => {
          const z = map.getZoom() ?? 4;
          const show = z >= 4;
          for (const m of labelMarkers) m.setVisible(show);
        });

        setMapReady(true);
      })
      .catch((err) => {
        console.error("[map] load failed", err);
      });
    return () => {
      cancelled = true;
    };
  }, [BROWSER_KEY]);

  // Rebuild markers on lead or filter change.
  useEffect(() => {
    const g = mapsWindow().google;
    const map = mapRef.current;
    if (!mapReady || !map || !g) return;

    clustererRef.current?.clearMarkers();
    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = [];

    const filtered =
      statusFilter === "all"
        ? withCoords
        : withCoords.filter((l: any) => l.status === statusFilter);

    const markers = filtered.map((lead: any) => {
      const color = STATUS_COLORS[lead.status] ?? "#10b981";
      const marker = new g.maps.Marker({
        position: { lat: lead.latitude, lng: lead.longitude },
        icon: {
          path: g.maps.SymbolPath.CIRCLE,
          scale: 7,
          fillColor: color,
          fillOpacity: 0.9,
          strokeColor: "#ffffff",
          strokeWeight: 1.5,
        },
        title: lead.business_name ?? "Lead",
      });
      marker.addListener("click", () => {
        const parts = [lead.city, lead.state].filter(Boolean).join(", ");
        const html = `
          <div style="min-width:210px;font-family:system-ui;padding:2px 4px;">
            <div style="font-weight:600;font-size:14px;color:#0f172a;">${escapeHtml(lead.business_name ?? "Lead")}</div>
            <div style="font-size:12px;color:#475569;margin-top:2px;text-transform:capitalize;">${escapeHtml(lead.business_type ?? "")}</div>
            <div style="font-size:12px;color:#475569;">${escapeHtml(parts)}</div>
            <div style="display:inline-block;margin-top:8px;padding:2px 8px;border-radius:9999px;background:${color}1f;color:${color};font-size:11px;font-weight:600;text-transform:capitalize;border:1px solid ${color}55;">${escapeHtml(lead.status ?? "new").replace(/_/g, " ")}</div>
          </div>
        `;
        infoRef.current?.setContent(html);
        infoRef.current?.open({ map, anchor: marker });
      });
      return marker;
    });

    markersRef.current = markers;
    clustererRef.current = new MarkerClusterer({ map, markers });
  }, [withCoords, statusFilter, mapReady]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-border/60 bg-card/40 px-6 py-4">
        <div>
          <h1 className="text-lg font-semibold">Lead Map</h1>
          <p className="text-xs text-muted-foreground">
            {isLoading
              ? "Loading leads…"
              : `${withCoords.length.toLocaleString()} of ${stores.length.toLocaleString()} stores on the map`}
            {missing > 0 && !isLoading ? ` · ${missing.toLocaleString()} without an address` : ""}
          </p>
        </div>
        <button
          onClick={() => setRouteOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-full bg-emerald px-3 py-1 text-xs font-semibold text-primary-foreground hover:opacity-90"
        >
          Plan day route
        </button>
        <div className="ml-auto flex flex-wrap gap-1.5">
          {STATUS_LABELS.map((s) => {
            const active = statusFilter === s.value;
            const color = s.value === "all" ? "#10b981" : (STATUS_COLORS[s.value] ?? "#10b981");
            return (
              <button
                key={s.value}
                onClick={() => setStatusFilter(s.value)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "border-transparent bg-foreground text-background"
                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: color }} />
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="relative flex-1">
        {!BROWSER_KEY && !mapsKeyLoading && (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <p>The map needs a Google Maps key.</p>
            <Link to="/settings" className="text-emerald underline underline-offset-4">
              Add one in Settings → Connections
            </Link>
          </div>
        )}
        {BROWSER_KEY && !mapReady && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-background/60">
            <Loader2 className="h-6 w-6 animate-spin text-emerald" />
          </div>
        )}
        <div ref={containerRef} className="h-full w-full" />
        {routeOpen && <DayRoutePanel leads={withCoords} onClose={() => setRouteOpen(false)} />}
      </div>
    </div>
  );
}

function escapeHtml(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
