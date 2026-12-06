// One place for browser-saved state: SSR-safe, never throws.
export function readJSON<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : ((JSON.parse(raw) as T) ?? fallback);
  } catch {
    return fallback;
  }
}
export function writeJSON(key: string, value: unknown) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota / private mode */
  }
}
export function readSet(key: string): Set<string> {
  const arr = readJSON<unknown>(key, []);
  return new Set(Array.isArray(arr) ? arr.map(String) : []);
}
export function writeSet(key: string, s: Set<string>, max = 5000) {
  writeJSON(key, [...s].slice(-max));
}
