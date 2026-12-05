import { useEffect, useSyncExternalStore } from "react";

// Shared, app-wide user-location store so "Use my location" / "Near me" stays
// activated as the user moves between Discover and Leads (and across reloads).

// Fallback address used when the browser's geolocation is disabled or denied.
// Coordinates approximate 9988 Foxborough Cir, Highlands Ranch, CO 80130.
export const FALLBACK_ADDRESS = "9988 Foxborough Circle";
export const FALLBACK_COORDS = { lat: 39.5361, lng: -104.9827 };
export const FALLBACK_LOCATION: GeoState = {
  coords: FALLBACK_COORDS,
  state: "CO",
  stateName: "Colorado",
  city: "Highlands Ranch",
};

// Apply the fallback (Foxborough Cir) as the current user location.
export function applyFallbackLocation() {
  setUserLocation(FALLBACK_LOCATION);
}

export type GeoState = {
  coords: { lat: number; lng: number } | null;
  state: string | null; // 2-letter code, e.g. "CO"
  stateName: string | null;
  city: string | null;
};

const STORAGE_KEY = "greenreach.userLocation";

function load(): GeoState {
  if (typeof sessionStorage === "undefined") {
    return { coords: null, state: null, stateName: null, city: null };
  }
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as GeoState;
  } catch {
    /* ignore */
  }
  return { coords: null, state: null, stateName: null, city: null };
}

let current: GeoState = load();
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
  current = { coords: null, state: null, stateName: null, city: null };
  emit();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useUserLocation(): GeoState {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}

// Ask the browser for the real position; on denial/unavailable, fall back to
// Highlands Ranch so distance-based features still work.
export function requestUserLocation() {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    applyFallbackLocation();
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) =>
      setUserLocation({
        coords: { lat: pos.coords.latitude, lng: pos.coords.longitude },
        city: null,
        state: null,
        stateName: null,
      }),
    () => applyFallbackLocation(),
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 },
  );
}

let autoRequested = false;

// Like useUserLocation, but asks for the real position once per session when
// we don't have one yet. Pages that sort/filter by distance should use this.
export function useEnsureLocation(): GeoState {
  const loc = useUserLocation();
  useEffect(() => {
    if (!loc.coords && !autoRequested) {
      autoRequested = true;
      requestUserLocation();
    }
  }, [loc.coords]);
  return loc;
}
