// Result provenance is supplied by the server at retrieval time, never inferred
// from the time a cached result is displayed or imported.
export function discoveryEvidence(
  place: { maps_uri?: string | null; retrieved_at?: string | null },
  now = Date.now(),
) {
  let sourceUrl: string | null = null;
  try {
    const url = new URL(place.maps_uri ?? "");
    const isMaps =
      url.hostname === "maps.google.com" ||
      url.hostname === "maps.app.goo.gl" ||
      (["google.com", "www.google.com"].includes(url.hostname) &&
        (url.pathname === "/maps" || url.pathname.startsWith("/maps/")));
    if (url.protocol === "https:" && !url.username && !url.password && isMaps)
      sourceUrl = url.toString();
  } catch {
    // Missing or unsafe links stay unknown, including legacy snapshots.
  }
  const value = place.retrieved_at;
  const timestamp = typeof value === "string" ? Date.parse(value) : NaN;
  const retrievedAt =
    Number.isFinite(timestamp) && timestamp <= now && new Date(timestamp).toISOString() === value
      ? value!
      : null;
  return {
    sourceUrl,
    retrievedAt,
    olderThanDay: retrievedAt !== null && now - timestamp >= 24 * 60 * 60 * 1000,
  };
}
