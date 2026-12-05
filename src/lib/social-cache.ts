// Caches the AI-generated creator / leader lists so switching tabs or coming
// back later shows results instantly instead of paying for another AI call.
import { readJSON, writeJSON } from "@/lib/local-store";

const TTL = 6 * 60 * 60 * 1000; // 6 hours
type Entry<T> = { at: number; value: T };
const key = (name: string) => `greenreach.social.${name}`;

export function readSocialCache<T>(name: string): T | null {
  const e = readJSON<Entry<T> | null>(key(name), null);
  if (!e || typeof e.at !== "number" || Date.now() - e.at > TTL) return null;
  return e.value;
}

export function writeSocialCache<T>(name: string, value: T) {
  writeJSON(key(name), { at: Date.now(), value } satisfies Entry<T>);
}

// Creators/leaders the user has X'd out as bad leads — never shown again.
const DISMISS_KEY = "greenreach.social.dismissed";

export function readDismissed(): string[] {
  const arr = readJSON<unknown>(DISMISS_KEY, []);
  return Array.isArray(arr) ? arr.map(String) : [];
}

export function writeDismissed(keys: string[]) {
  writeJSON(DISMISS_KEY, keys.slice(-2000));
}
