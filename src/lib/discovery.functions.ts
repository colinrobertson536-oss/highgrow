import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logActivity } from "@/lib/activity";
import { proximityPriority } from "@/lib/proximity";
import { isBlockedName } from "@/lib/blocklist";
import type { Database } from "@/integrations/supabase/types";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/google_maps";

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.addressComponents",
  "places.rating",
  "places.userRatingCount",
  "places.nationalPhoneNumber",
  "places.websiteUri",
  "places.location",
  "places.primaryType",
  "places.googleMapsUri",
  "places.currentOpeningHours.openNow",
  "places.businessStatus",
].join(",");

export type DiscoveredPlace = {
  place_id: string;
  name: string;
  address: string;
  city: string | null;
  state: string | null;
  zip: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  review_count: number | null;
  latitude: number | null;
  longitude: number | null;
  primary_type: string | null;
  maps_uri: string | null;
  retrieved_at?: string | null;
  open_now: boolean | null;
  distance_meters: number | null;
  already_saved: boolean;
  inferred_type: "dispensary" | "smoke_shop";
};

// Haversine distance in meters between two lat/lng points.
function distanceMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const lat1 = toRad(aLat);
  const lat2 = toRad(bLat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

type AddressComponent = {
  types?: string[];
  longText?: string;
  shortText?: string;
};

function pickComponent(
  components: AddressComponent[] | undefined,
  type: string,
  short = false,
): string | null {
  const c = (components ?? []).find((x) => (x.types ?? []).includes(type));
  if (!c) return null;
  return (short ? c.shortText : c.longText) ?? c.longText ?? null;
}

const searchSchema = z.object({
  org_id: z.string().uuid(),
  keyword: z.string().trim().min(1).max(120),
  location: z.string().trim().max(120).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  radiusMeters: z.number().int().min(500).max(50000).default(24000),
  maxResults: z.number().int().min(1).max(20).default(20),
  minRating: z.number().min(0).max(5).default(0),
  openNow: z.boolean().default(false),
  requireWebsite: z.boolean().default(false),
  requirePhone: z.boolean().default(false),
  cannabisOnly: z.boolean().default(true),
});

// Google place types / name keywords that indicate a business is NOT a
// cannabis/smoke retail target (hydroponic + gardening + general retail).
const NON_CANNABIS_TYPES = new Set([
  "garden_center",
  "plant_nursery",
  "florist",
  "hardware_store",
  "home_improvement_store",
  "wholesaler",
  "farm",
  "grocery_store",
  "supermarket",
  "gas_station",
  "convenience_store",
  "department_store",
  "pharmacy",
  "drugstore",
  // Food / hospitality — never cannabis retail targets.
  "restaurant",
  "fast_food_restaurant",
  "meal_takeaway",
  "meal_delivery",
  "chicken_restaurant",
  "pizza_restaurant",
  "hamburger_restaurant",
  "mexican_restaurant",
  "sandwich_shop",
  "coffee_shop",
  "cafe",
  "bakery",
  "bar",
  "night_club",
  "liquor_store",
  "clothing_store",
  "shoe_store",
  "beauty_salon",
  "hair_care",
  "gym",
  "bank",
  "atm",
  "car_repair",
  "lodging",
  "hotel",
]);

const NON_CANNABIS_NAME = [
  "hydroponic",
  "hydroponics",
  "grow supply",
  "grow store",
  "garden center",
  "nursery",
  "hardware",
  "home depot",
  "lowe's",
  "lowes",
  "ace hardware",
  "agricultural",
  "landscap",
  "wingstop",
  "restaurant",
  "pizza",
  "burger",
  "taco",
  "grill",
  "deli",
  "coffee",
  "starbucks",
];

function isLikelyNonCannabis(p: { name: string; primary_type: string | null }): boolean {
  if (p.primary_type && NON_CANNABIS_TYPES.has(p.primary_type)) return true;
  const name = p.name.toLowerCase();
  return NON_CANNABIS_NAME.some((kw) => name.includes(kw));
}

// Strong signals that a place is an actual cannabis/marijuana dispensary rather
// than a tobacco/vape smoke shop. Cannabis is checked FIRST so licensed
// dispensaries don't get mislabeled as smoke shops.
const DISPENSARY_TYPES = new Set(["cannabis_store", "marijuana_dispensary"]);
const DISPENSARY_NAME = [
  "dispensary",
  "dispensaries",
  "cannabis",
  "marijuana",
  "marihuana",
  "weed",
  "recreational",
  "adult use",
  "adult-use",
  "medical marijuana",
  "mmj",
  "budtender",
  "provisioning",
  "cultivat",
  "collective",
  "wellness center",
  "the joint",
  "green ",
  "herbal",
];
const SMOKE_SHOP_NAME = [
  "smoke shop",
  "smoke & vape",
  "vape",
  "vapor",
  "tobacco",
  "cigar",
  "hookah",
  "head shop",
  "glass",
  "novelty",
  "cbd",
  "kratom",
];

// Classify a discovered place as a dispensary or a smoke shop. Dispensary
// signals win ties so licensed cannabis shops aren't mislabeled as smoke shops.
export function classifyBusinessType(p: {
  name: string;
  primary_type: string | null;
}): "dispensary" | "smoke_shop" {
  const name = p.name.toLowerCase();
  const type = p.primary_type ?? "";
  const dispScore =
    (DISPENSARY_TYPES.has(type) ? 3 : 0) + DISPENSARY_NAME.filter((kw) => name.includes(kw)).length;
  const smokeScore =
    (type === "tobacco_shop" || type === "vaporizer_store" ? 2 : 0) +
    SMOKE_SHOP_NAME.filter((kw) => name.includes(kw)).length;
  // Ties and near-ties resolve to dispensary to minimise the reported mislabel.
  return dispScore >= smokeScore && dispScore > 0
    ? "dispensary"
    : smokeScore > dispScore
      ? "smoke_shop"
      : "dispensary";
}

// A place must show at least one cannabis / smoke-retail signal to be kept
// when "cannabis only" is on — otherwise unrelated businesses (e.g. Wingstop)
// slip through and get labelled as dispensaries.
function hasCannabisSignal(p: { name: string; primary_type: string | null }): boolean {
  const name = p.name.toLowerCase();
  const type = p.primary_type ?? "";
  if (DISPENSARY_TYPES.has(type)) return true;
  if (type === "tobacco_shop" || type === "vaporizer_store") return true;
  return (
    DISPENSARY_NAME.some((kw) => name.includes(kw)) ||
    SMOKE_SHOP_NAME.some((kw) => name.includes(kw))
  );
}

// ---- Business discovery via Google Places (New) through the connector gateway ----
export const searchBusinesses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => searchSchema.parse(data))
  .handler(async ({ context, data }): Promise<DiscoveredPlace[]> => {
    const { data: workspace, error: workspaceError } = await context.supabase
      .from("organizations")
      .select("id")
      .eq("id", data.org_id)
      .maybeSingle();
    if (workspaceError || !workspace)
      throw new Error("Workspace access could not be verified. No discovery request was made.");

    const lovableKey = process.env.LOVABLE_API_KEY;
    const mapsKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!lovableKey || !mapsKey) {
      throw new Error("Business discovery is not configured.");
    }

    const hasCoords = typeof data.latitude === "number" && typeof data.longitude === "number";

    const textQuery = data.location ? `${data.keyword} in ${data.location}` : data.keyword;

    type SearchBody = {
      textQuery: string;
      maxResultCount: number;
      openNow?: boolean;
      rankPreference?: "DISTANCE" | "RELEVANCE";
      locationBias?: {
        circle: { center: { latitude: number; longitude: number }; radius: number };
      };
    };
    const body: SearchBody = {
      textQuery,
      maxResultCount: data.maxResults,
      openNow: data.openNow || undefined,
    };
    // When we have the user's coordinates, bias results to a radius around
    // them and let Google rank by distance so nearby businesses come first.
    if (hasCoords) {
      body.rankPreference = "DISTANCE";
      body.locationBias = {
        circle: {
          center: { latitude: data.latitude!, longitude: data.longitude! },
          radius: data.radiusMeters,
        },
      };
    }

    const res = await fetch(`${GATEWAY_URL}/places/v1/places:searchText`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${lovableKey}`,
        "X-Connection-Api-Key": mapsKey,
        "Content-Type": "application/json",
        "X-Goog-FieldMask": FIELD_MASK,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Places search failed (${res.status}): ${body.slice(0, 300)}`);
    }

    const json = (await res.json()) as {
      places?: Array<{
        id: string;
        displayName?: { text?: string };
        formattedAddress?: string;
        addressComponents?: AddressComponent[];
        rating?: number;
        userRatingCount?: number;
        nationalPhoneNumber?: string;
        websiteUri?: string;
        location?: { latitude?: number; longitude?: number };
        primaryType?: string;
        googleMapsUri?: string;
        currentOpeningHours?: { openNow?: boolean };
      }>;
    };

    const retrievedAt = new Date().toISOString();
    let places = (json.places ?? []).map((p): DiscoveredPlace => {
      const lat = p.location?.latitude ?? null;
      const lng = p.location?.longitude ?? null;
      const distance =
        hasCoords && lat != null && lng != null
          ? Math.round(distanceMeters(data.latitude!, data.longitude!, lat, lng))
          : null;
      return {
        place_id: p.id,
        name: p.displayName?.text ?? "Unknown business",
        address: p.formattedAddress ?? "",
        city: pickComponent(p.addressComponents, "locality"),
        state: pickComponent(p.addressComponents, "administrative_area_level_1", true),
        zip: pickComponent(p.addressComponents, "postal_code"),
        phone: p.nationalPhoneNumber ?? null,
        website: p.websiteUri ?? null,
        rating: p.rating ?? null,
        review_count: p.userRatingCount ?? null,
        latitude: lat,
        longitude: lng,
        primary_type: p.primaryType ?? null,
        maps_uri: p.googleMapsUri ?? null,
        retrieved_at: retrievedAt,
        open_now: p.currentOpeningHours?.openNow ?? null,
        distance_meters: distance,
        already_saved: false,
        inferred_type: classifyBusinessType({
          name: p.displayName?.text ?? "",
          primary_type: p.primaryType ?? null,
        }),
      };
    });

    // Apply post-filters that the Places API doesn't support directly.
    // Never surface permanently blocked businesses.
    places = places.filter((p) => !isBlockedName(p.name));

    if (data.cannabisOnly) {
      places = places.filter((p) => !isLikelyNonCannabis(p) && hasCannabisSignal(p));
    }

    if (data.minRating > 0) {
      places = places.filter((p) => (p.rating ?? 0) >= data.minRating);
    }
    if (data.requireWebsite) places = places.filter((p) => !!p.website);
    if (data.requirePhone) places = places.filter((p) => !!p.phone);

    // Proximity-first ranking: nearest businesses first, then break ties by
    // rating and review volume so strong nearby leads rise to the top.
    if (hasCoords) {
      places.sort((a, b) => {
        const da = a.distance_meters ?? Number.POSITIVE_INFINITY;
        const db = b.distance_meters ?? Number.POSITIVE_INFINITY;
        if (da !== db) return da - db;
        const ra = a.rating ?? 0;
        const rb = b.rating ?? 0;
        if (ra !== rb) return rb - ra;
        return (b.review_count ?? 0) - (a.review_count ?? 0);
      });
    }

    // Mark places already saved as leads in this workspace.
    const ids = places.map((p) => p.place_id);
    if (ids.length > 0) {
      const { data: existing, error: duplicateError } = await context.supabase
        .from("leads")
        .select("google_place_id")
        .eq("org_id", data.org_id)
        .in("google_place_id", ids);
      if (duplicateError || !existing)
        throw new Error("Saved leads could not be checked. Try discovery again before importing.");
      const saved = new Set(
        (existing ?? []).map((l) => l.google_place_id).filter((v): v is string => !!v),
      );
      places = places.map((p) => ({ ...p, already_saved: saved.has(p.place_id) }));
    }

    return places;
  });

const businessTypeValues = [
  "dispensary",
  "smoke_shop",
  "cultivator",
  "processor",
  "manufacturer",
  "distributor",
  "other",
] as const;

const placeInputSchema = z.object({
  place_id: z.string(),
  name: z.string().min(1),
  address: z.string(),
  city: z.string().nullable().optional(),
  state: z.string().nullable().optional(),
  zip: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  website: z.string().nullable().optional(),
  rating: z.number().nullable().optional(),
  review_count: z.number().nullable().optional(),
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  primary_type: z.string().nullable().optional(),
});

// ---- Save discovered businesses as leads (with duplicate detection) ----
export const importDiscovered = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        org_id: z.string().uuid(),
        // "auto" classifies each place individually (dispensary vs smoke shop).
        business_type: z.enum([...businessTypeValues, "auto"]).default("auto"),
        // Optional user location → sets lead priority by proximity.
        user_lat: z.number().nullable().optional(),
        user_lng: z.number().nullable().optional(),
        places: z.array(placeInputSchema).min(1).max(1000),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;

    const { data: workspace, error: workspaceError } = await supabase
      .from("organizations")
      .select("id")
      .eq("id", data.org_id)
      .maybeSingle();
    if (workspaceError || !workspace)
      throw new Error("Workspace access could not be verified. No leads were imported.");

    const ids = data.places.map((p) => p.place_id);
    const { data: existing, error: duplicateError } = await supabase
      .from("leads")
      .select("google_place_id")
      .eq("org_id", data.org_id)
      .in("google_place_id", ids);
    if (duplicateError || !existing)
      throw new Error("Saved leads could not be checked. No leads were imported; try again.");
    const saved = new Set(
      (existing ?? []).map((l) => l.google_place_id).filter((v): v is string => !!v),
    );

    type LeadInsert = Database["public"]["Tables"]["leads"]["Insert"];
    const toInsert: LeadInsert[] = [];
    let duplicates = 0;

    for (const p of data.places) {
      if (isBlockedName(p.name)) continue;
      if (saved.has(p.place_id)) {
        duplicates++;
        continue;
      }
      saved.add(p.place_id);
      const resolvedType =
        data.business_type === "auto"
          ? classifyBusinessType({ name: p.name, primary_type: p.primary_type ?? null })
          : data.business_type;
      // Priority from proximity when we know the user's location.
      let priority: "high" | "medium" | "low" = "medium";
      if (
        typeof data.user_lat === "number" &&
        typeof data.user_lng === "number" &&
        p.latitude != null &&
        p.longitude != null
      ) {
        priority = proximityPriority(
          distanceMeters(data.user_lat, data.user_lng, p.latitude, p.longitude),
        );
      }
      toInsert.push({
        org_id: data.org_id,
        created_by: userId,
        business_name: p.name,
        business_type: resolvedType,
        address: p.address || null,
        city: p.city ?? null,
        state: p.state ?? null,
        zip: p.zip ?? null,
        phone: p.phone ?? null,
        website: p.website ?? null,
        rating: p.rating ?? null,
        review_count: p.review_count ?? null,
        latitude: p.latitude ?? null,
        longitude: p.longitude ?? null,
        google_place_id: p.place_id,
        source: "discovery",
        status: "new_lead",
        priority,
        tags: [],
        estimated_revenue: 0,
        is_demo: false,
      });
    }

    let imported = 0;
    if (toInsert.length > 0) {
      const { data: rows, error } = await supabase
        .from("leads")
        .insert(toInsert)
        .select("id, business_name");
      if (error) throw new Error(error.message);
      imported = rows?.length ?? 0;
      for (const row of rows ?? []) {
        await logActivity(supabase, {
          org_id: data.org_id,
          lead_id: row.id,
          actor_id: userId,
          action: "lead_created",
          detail: `${row.business_name} (discovered)`,
        });
      }
    }

    return { imported, duplicates };
  });

// ---- Reverse geocode coordinates to a US state / city (for "near me" UX) ----
export type ReverseGeoResult = {
  city: string | null;
  state: string | null; // 2-letter code, e.g. "CO"
  state_name: string | null;
  formatted: string | null;
};

export const reverseGeocode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<ReverseGeoResult> => {
    const lovableKey = process.env.LOVABLE_API_KEY;
    const mapsKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!lovableKey || !mapsKey) {
      throw new Error("Location lookup is not configured.");
    }

    const url = `${GATEWAY_URL}/maps/api/geocode/json?latlng=${data.latitude},${data.longitude}&result_type=administrative_area_level_1|locality`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${lovableKey}`,
        "X-Connection-Api-Key": mapsKey,
      },
    });
    if (!res.ok) {
      throw new Error(`Location lookup failed (${res.status})`);
    }

    const json = (await res.json()) as {
      results?: Array<{
        formatted_address?: string;
        address_components?: Array<{
          long_name?: string;
          short_name?: string;
          types?: string[];
        }>;
      }>;
    };

    const components = (json.results ?? []).flatMap((r) => r.address_components ?? []);
    const findComp = (type: string) => components.find((c) => (c.types ?? []).includes(type));

    const stateComp = findComp("administrative_area_level_1");
    const cityComp = findComp("locality") ?? findComp("sublocality");

    return {
      city: cityComp?.long_name ?? null,
      state: stateComp?.short_name ?? null,
      state_name: stateComp?.long_name ?? null,
      formatted: json.results?.[0]?.formatted_address ?? null,
    };
  });
