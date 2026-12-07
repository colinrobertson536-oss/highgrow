// The user's home base: an address saved in Settings that distance features
// (Near me, Nearest uncontacted, day routes) use when the computer can't say
// where it is. Stored as JSON in app_settings so it survives restarts.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { HomeBase } from "@/lib/geo-store";

const homeBaseSchema = z.object({
  label: z.string().min(1).max(300),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  city: z.string().nullable(),
  state: z.string().nullable(),
  stateName: z.string().nullable(),
});

export function parseHomeBase(raw: string | null): HomeBase | null {
  if (!raw) return null;
  try {
    const r = homeBaseSchema.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

export const getHomeBase = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<HomeBase | null> => {
    const { getSetting, SETTING_KEYS: K } = await import("@/server/settings/settings.server");
    return parseHomeBase(await getSetting(K.homeBase));
  });

/** Look the address up with Google Geocoding and save it; null removes it. */
export const saveHomeBase = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ address: z.string().trim().max(300).nullable() }).parse(d),
  )
  .handler(async ({ data }): Promise<HomeBase | null> => {
    const { setSetting, SETTING_KEYS: K } = await import("@/server/settings/settings.server");
    if (!data.address) {
      await setSetting(K.homeBase, null);
      return null;
    }
    const { googleMapsFetch, placesKey, PlacesNotConfiguredError } =
      await import("@/server/google.server");
    if (!(await placesKey())) throw new PlacesNotConfiguredError();
    const res = await googleMapsFetch(
      `/maps/api/geocode/json?address=${encodeURIComponent(data.address)}`,
    );
    if (!res.ok) throw new Error(`Address lookup failed (${res.status})`);
    const json = (await res.json()) as {
      status?: string;
      error_message?: string;
      results?: Array<{
        formatted_address?: string;
        geometry?: { location?: { lat?: number; lng?: number } };
        address_components?: Array<{ long_name?: string; short_name?: string; types?: string[] }>;
      }>;
    };
    const top = json.results?.[0];
    const at = top?.geometry?.location;
    if (!top || typeof at?.lat !== "number" || typeof at?.lng !== "number") {
      if (json.status && json.status !== "ZERO_RESULTS" && json.status !== "OK") {
        throw new Error(json.error_message ?? `Address lookup failed (${json.status})`);
      }
      throw new Error("Google couldn't find that address. Try adding the city and state.");
    }
    const comps = top.address_components ?? [];
    const find = (t: string) => comps.find((c) => (c.types ?? []).includes(t));
    const st = find("administrative_area_level_1");
    const city = find("locality") ?? find("sublocality") ?? find("postal_town");
    const home: HomeBase = {
      label: top.formatted_address ?? data.address,
      lat: at.lat,
      lng: at.lng,
      city: city?.long_name ?? null,
      state: st?.short_name ?? null,
      stateName: st?.long_name ?? null,
    };
    await setSetting(K.homeBase, JSON.stringify(home));
    return home;
  });
