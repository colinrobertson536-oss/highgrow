// Local app settings (provider choices and the user's own API keys).
// Server-only. Secrets are encrypted at rest with the per-install secret and
// never sent to the browser: the UI only learns whether a key is saved.
import { getDb } from "@/server/db/pglite.server";
import { decryptConnectionKey, encryptConnectionKey } from "@/server/connectionKeyCrypto.server";

export const SETTING_KEYS = {
  aiProvider: "ai.provider",
  aiBaseUrl: "ai.base_url",
  aiModel: "ai.model",
  aiApiKey: "ai.api_key",
  placesKey: "google.places_key",
  mapsBrowserKey: "google.maps_browser_key",
  googleClientId: "google.oauth_client_id",
  googleClientSecret: "google.oauth_client_secret",
  mailgunApiKey: "mailgun.api_key",
  mailgunRegion: "mailgun.region",
  sendFrom: "gmail.send_from",
  homeBase: "location.home_base",
} as const;

export type SettingKey =
  | (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS]
  | `gmail.token.${string}`
  | `gmail.reply_scan_after.${string}`
  | `gmail.sent_scan_after.${string}`;

const SECRET_KEYS = new Set<string>([
  SETTING_KEYS.aiApiKey,
  SETTING_KEYS.placesKey,
  SETTING_KEYS.googleClientSecret,
  SETTING_KEYS.mailgunApiKey,
]);
export function isSecretKey(key: string) {
  return SECRET_KEYS.has(key) || key.startsWith("gmail.token.");
}

/** Environment overrides, for people running from source with a .env file. */
const ENV_FALLBACK: Partial<Record<string, string[]>> = {
  [SETTING_KEYS.placesKey]: ["GOOGLE_PLACES_API_KEY", "GOOGLE_MAPS_API_KEY"],
  [SETTING_KEYS.mapsBrowserKey]: ["GOOGLE_MAPS_BROWSER_KEY"],
  [SETTING_KEYS.mailgunApiKey]: ["MAILGUN_API_KEY"],
  [SETTING_KEYS.googleClientId]: ["GOOGLE_OAUTH_CLIENT_ID"],
  [SETTING_KEYS.googleClientSecret]: ["GOOGLE_OAUTH_CLIENT_SECRET"],
};

let cache: Map<string, string> | null = null;

async function load(): Promise<Map<string, string>> {
  if (cache) return cache;
  const { db } = await getDb();
  const { rows } = await db.query<{ key: string; value: string; is_secret: boolean }>(
    "SELECT key, value, is_secret FROM public.app_settings",
  );
  const map = new Map<string, string>();
  for (const r of rows) {
    if (!r.is_secret) {
      map.set(r.key, r.value);
      continue;
    }
    try {
      map.set(r.key, decryptConnectionKey(r.value));
    } catch {
      // Encrypted with a different install secret (copied data folder): treat
      // as unset so the user is asked to enter it again.
    }
  }
  cache = map;
  return map;
}

/** A setting's value. An environment variable (for people running from source) wins. */
export async function getSetting(key: SettingKey): Promise<string | null> {
  for (const name of ENV_FALLBACK[key] ?? []) {
    const e = process.env[name];
    if (e) return e;
  }
  return (await load()).get(key) ?? null;
}

export async function getSettings<K extends SettingKey>(
  keys: K[],
): Promise<Record<K, string | null>> {
  const out = {} as Record<K, string | null>;
  for (const k of keys) out[k] = await getSetting(k);
  return out;
}

/** Save a value; null or "" deletes it. */
export async function setSetting(key: SettingKey, value: string | null): Promise<void> {
  const { db } = await getDb();
  const v = value?.trim() ?? "";
  if (!v) {
    await db.query("DELETE FROM public.app_settings WHERE key = $1", [key]);
  } else {
    const secret = isSecretKey(key);
    await db.query(
      `INSERT INTO public.app_settings (key, value, is_secret, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value,
         is_secret = EXCLUDED.is_secret, updated_at = now()`,
      [key, secret ? encryptConnectionKey(v) : v, secret],
    );
  }
  cache = null;
}

/** Keys whose names start with a prefix (for per-account Gmail tokens). */
export async function listSettingKeys(prefix: string): Promise<string[]> {
  return [...(await load()).keys()].filter((k) => k.startsWith(prefix));
}
