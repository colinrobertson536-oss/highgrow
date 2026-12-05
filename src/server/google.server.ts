// Google Places (New) and Geocoding, called directly with the user's own key
// from Settings → Connections. Searches are billed to the user's Google Cloud
// account, so callers keep field masks narrow.
import { getSetting, SETTING_KEYS } from "@/server/settings/settings.server";

export class PlacesNotConfiguredError extends Error {
  constructor() {
    super("Store search needs a Google Places API key. Add one in Settings → Connections.");
    this.name = "PlacesNotConfiguredError";
  }
}

export async function placesKey(): Promise<string | null> {
  return getSetting(SETTING_KEYS.placesKey);
}

/**
 * Fetch a Google Maps Platform path with the user's key.
 * `/places/v1/...` goes to places.googleapis.com (key in a header);
 * `/maps/api/...` goes to maps.googleapis.com (key in the query string).
 */
export async function googleMapsFetch(
  pathAndQuery: string,
  init: RequestInit = {},
  key?: string | null,
): Promise<Response> {
  const k = key ?? (await placesKey());
  if (!k) throw new PlacesNotConfiguredError();
  const headers = new Headers(init.headers);
  let url: string;
  if (pathAndQuery.startsWith("/places/")) {
    url = `https://places.googleapis.com${pathAndQuery.slice("/places".length)}`;
    headers.set("X-Goog-Api-Key", k);
  } else if (pathAndQuery.startsWith("/maps/api/")) {
    const u = new URL(`https://maps.googleapis.com${pathAndQuery}`);
    u.searchParams.set("key", k);
    url = u.toString();
  } else {
    throw new Error(`Unsupported Google Maps path: ${pathAndQuery}`);
  }
  return fetch(url, { ...init, headers });
}
