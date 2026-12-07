import { useEffect, useSyncExternalStore } from "react";
import { getHomeBase } from "@/lib/home-base.functions";

// Shared, app-wide user-location store so "Use my location" / "Near me" stays
// on as the user moves between pages.
//
// Where the location comes from, in order:
//   1. the computer's location services ("device"),
//   2. the home base address saved in Settings ("home"),
//   3. nothing: distance features ask the user to set a home base.

export type GeoSource = "device" | "home";

export type GeoState = {
  coords: { lat: number; lng: number } | null;
  state: string | null; // 2-letter code, e.g. "CO"
  stateName: string | null;
  city: string | null;
  source: GeoSource | null;
};

export type HomeBase = {
  label: string;
  lat: number;
  lng: number;
  city: string | null;
  state: string | null;
  stateName: string | null;
};

const EMPTY: GeoState = { coords: null, state: null, stateName: null, city: null, source: null };
const STORAGE_KEY = "highgrow.userLocation";

function load(): GeoState {
  if (typeof sessionStorage === "undefined") return EMPTY;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) return { ...EMPTY, ...(JSON.parse(raw) as Partial<GeoState>) };
  } catch {
    /* ignore */
  }
  return EMPTY;
}

let current: GeoState = load();
let home: HomeBase | null = null;
let homeLoaded = false;
let homeHydrating: Promise<HomeBase | null> | null = null;
const listeners = new Set<() => void>();

function emit() {
  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    } catch {
      /* ignore */
    }
  }
  listeners.forEach((l) => l());
}

export function setUserLocation(next: Partial<GeoState>) {
  current = { ...current, ...next };
  emit();
}

export function clearUserLocation() {
  current = EMPTY;
  emit();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** The current location outside React (e.g. right after requestUserLocation). */
export function geoSnapshot(): GeoState {
  return current;
}

export function useUserLocation(): GeoState {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}

// ---- Home base (saved in the app's database, see Settings) ----

function hydrateHome(): Promise<HomeBase | null> {
  if (homeLoaded) return Promise.resolve(home);
  if (!homeHydrating && typeof window !== "undefined") {
    homeHydrating = getHomeBase()
      .then((h) => {
        home = h;
        homeLoaded = true;
        listeners.forEach((l) => l());
        return h;
      })
      .catch(() => {
        homeHydrating = null;
        return null;
      });
  }
  return homeHydrating ?? Promise.resolve(null);
}

/** Called by Settings after the home base is saved or removed. */
export function setHomeBase(next: HomeBase | null) {
  home = next;
  homeLoaded = true;
  // A location that came from the old home base is out of date now.
  if (current.source === "home") {
    current = next ? homeAsLocation(next) : EMPTY;
    emit();
  } else {
    listeners.forEach((l) => l());
  }
}

export function useHomeBase(): HomeBase | null {
  useEffect(() => {
    void hydrateHome();
  }, []);
  return useSyncExternalStore(
    subscribe,
    () => home,
    () => home,
  );
}

function homeAsLocation(h: HomeBase): GeoState {
  return {
    coords: { lat: h.lat, lng: h.lng },
    city: h.city,
    state: h.state,
    stateName: h.stateName,
    source: "home",
  };
}

// ---- Locating ----

function devicePosition(): Promise<{ lat: number; lng: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    // getCurrentPosition can stay silent forever (for example while macOS is
    // still waiting for the user to allow location), so stop waiting ourselves.
    const giveUp = setTimeout(() => resolve(null), 8000);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(giveUp);
        resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        clearTimeout(giveUp);
        resolve(null);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60 * 1000 },
    );
  });
}

export type LocateResult = "device" | "home" | "none";

/**
 * Find the user: the computer's location first, else the saved home base.
 * Updates the shared store and says which one was used.
 */
export async function requestUserLocation(): Promise<LocateResult> {
  const pos = await devicePosition();
  if (pos) {
    setUserLocation({ coords: pos, city: null, state: null, stateName: null, source: "device" });
    return "device";
  }
  const h = await hydrateHome();
  if (h) {
    setUserLocation(homeAsLocation(h));
    return "home";
  }
  return "none";
}

/** Short message for a toast after requestUserLocation. */
export function locateMessage(result: LocateResult): string {
  if (result === "device") return "Using your current location.";
  if (result === "home") return `Location unavailable, so using your home base.`;
  return "Couldn't get your location. Add a home base in Settings to sort by distance.";
}

/** How to describe where distances are measured from. */
export function locationLabel(loc: GeoState): string {
  if (!loc.coords) return "No location set";
  if (loc.source === "home") return `From your home base${loc.city ? ` (${loc.city})` : ""}`;
  return loc.city ? `From ${loc.city}` : "From your location";
}

let autoRequested = false;

// Like useUserLocation, but finds the user once per session when there's no
// location yet. Pages that sort or filter by distance should use this.
export function useEnsureLocation(): GeoState {
  const loc = useUserLocation();
  useEffect(() => {
    if (!loc.coords && !autoRequested) {
      autoRequested = true;
      // Show distances from the home base straight away, then switch to the
      // computer's location if it answers.
      void hydrateHome().then((h) => {
        if (h && !current.coords) setUserLocation(homeAsLocation(h));
        void requestUserLocation();
      });
    }
  }, [loc.coords]);
  return loc;
}
