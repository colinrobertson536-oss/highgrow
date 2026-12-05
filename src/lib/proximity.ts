// Client-safe proximity helpers shared by Discover and Leads.

export type ProximityPriority = "high" | "medium" | "low";

// Map a distance (meters) from the user to a lead priority.
// Closer businesses are higher priority — easier to visit and service.
export function proximityPriority(meters: number | null | undefined): ProximityPriority {
  if (meters == null) return "medium";
  const miles = meters / 1609.34;
  if (miles <= 30) return "high";
  if (miles <= 100) return "medium";
  return "low";
}

export function formatDistance(meters: number): string {
  const miles = meters / 1609.34;
  if (miles < 0.1) return `${Math.round(meters * 3.28084)} ft`;
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

// Great-circle distance between two lat/lng points, in meters.
export function haversineMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const lat1 = toRad(aLat);
  const lat2 = toRad(bLat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
