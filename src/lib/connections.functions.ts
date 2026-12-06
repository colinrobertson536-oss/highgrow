// Settings → Connections: the user's own API keys. Keys go in, but only
// "is a key saved?" comes back out; the browser never sees a saved secret
// (except the Maps display key, which Google's map script needs in the page).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { AI_PRESETS, type AiProviderId } from "@/lib/ai-presets";

const providerIds = Object.keys(AI_PRESETS) as [AiProviderId, ...AiProviderId[]];

export type ConnectionsView = {
  ai: {
    provider: AiProviderId | null;
    baseUrl: string;
    model: string;
    hasKey: boolean;
    ready: boolean;
  };
  places: { hasKey: boolean };
  maps: { hasOwnKey: boolean };
  google: { clientId: string; hasSecret: boolean };
  mailgun: { hasKey: boolean; region: "us" | "eu" };
};

export const getConnections = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<ConnectionsView> => {
    const { getSettings, SETTING_KEYS: K } = await import("@/server/settings/settings.server");
    const { getAiConfig } = await import("@/server/ai-provider.server");
    const s = await getSettings([
      K.aiProvider,
      K.aiBaseUrl,
      K.aiModel,
      K.aiApiKey,
      K.placesKey,
      K.mapsBrowserKey,
      K.googleClientId,
      K.googleClientSecret,
      K.mailgunApiKey,
      K.mailgunRegion,
    ]);
    const provider = (s[K.aiProvider] as AiProviderId | null) ?? null;
    return {
      ai: {
        provider: provider && AI_PRESETS[provider] ? provider : null,
        baseUrl: s[K.aiBaseUrl] ?? "",
        model: s[K.aiModel] ?? "",
        hasKey: !!s[K.aiApiKey],
        ready: !!(await getAiConfig()),
      },
      places: { hasKey: !!s[K.placesKey] },
      maps: { hasOwnKey: !!s[K.mapsBrowserKey] },
      google: { clientId: s[K.googleClientId] ?? "", hasSecret: !!s[K.googleClientSecret] },
      mailgun: { hasKey: !!s[K.mailgunApiKey], region: s[K.mailgunRegion] === "eu" ? "eu" : "us" },
    };
  });

const aiSchema = z.object({
  provider: z.enum(providerIds),
  baseUrl: z.string().trim().max(300).optional().default(""),
  model: z.string().trim().max(200).optional().default(""),
  /** undefined = keep the saved key; "" = remove it. */
  apiKey: z.string().trim().max(500).optional(),
});

function checkBaseUrl(url: string) {
  if (!url) return;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error("The server address isn't a valid URL.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:")
    throw new Error("The server address must start with http:// or https://.");
}

async function aiConfigFrom(input: z.infer<typeof aiSchema>) {
  const { getSetting, SETTING_KEYS: K } = await import("@/server/settings/settings.server");
  const preset = AI_PRESETS[input.provider];
  checkBaseUrl(input.baseUrl);
  const apiKey = input.apiKey === undefined ? await getSetting(K.aiApiKey) : input.apiKey || null;
  return {
    provider: input.provider,
    baseUrl: (input.baseUrl || preset.baseUrl).replace(/\/+$/, ""),
    model: input.model || preset.defaultModel,
    apiKey,
  };
}

export const saveAiConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => aiSchema.parse(d))
  .handler(async ({ data }) => {
    const { setSetting, SETTING_KEYS: K } = await import("@/server/settings/settings.server");
    checkBaseUrl(data.baseUrl);
    const preset = AI_PRESETS[data.provider];
    if (data.provider === "custom" && !data.baseUrl)
      throw new Error("Enter the server address for a custom provider.");
    if (data.provider === "custom" && !data.model) throw new Error("Enter a model name.");
    await setSetting(K.aiProvider, data.provider);
    // Store only values that differ from the preset, so preset updates apply.
    await setSetting(
      K.aiBaseUrl,
      data.baseUrl && data.baseUrl !== preset.baseUrl ? data.baseUrl : null,
    );
    await setSetting(
      K.aiModel,
      data.model && data.model !== preset.defaultModel ? data.model : null,
    );
    if (data.apiKey !== undefined) await setSetting(K.aiApiKey, data.apiKey || null);
    return { ok: true };
  });

export const removeAiConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { setSetting, SETTING_KEYS: K } = await import("@/server/settings/settings.server");
    for (const k of [K.aiProvider, K.aiBaseUrl, K.aiModel, K.aiApiKey]) await setSetting(k, null);
    return { ok: true };
  });

export const testAiConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => aiSchema.parse(d))
  .handler(async ({ data }) => {
    const { chatCompletion, chatText } = await import("@/server/ai-provider.server");
    const cfg = await aiConfigFrom(data);
    if (AI_PRESETS[cfg.provider].needsKey && !cfg.apiKey)
      throw new Error("Enter an API key first.");
    const started = Date.now();
    const res = await chatCompletion(
      {
        // Room for models that think before answering (Gemini 3, o-series).
        max_tokens: 400,
        messages: [{ role: "user", content: "Reply with exactly the word OK." }],
      },
      cfg,
    );
    return { reply: chatText(res).trim().slice(0, 80), ms: Date.now() - started, model: cfg.model };
  });

const keySchema = z.object({ key: z.string().trim().max(500) });

export const savePlacesKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => keySchema.parse(d))
  .handler(async ({ data }) => {
    const { setSetting, SETTING_KEYS: K } = await import("@/server/settings/settings.server");
    await setSetting(K.placesKey, data.key || null);
    return { ok: true };
  });

export const testPlacesKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ key: z.string().trim().max(500).optional() }).parse(d))
  .handler(async ({ data }) => {
    const { googleMapsFetch, placesKey } = await import("@/server/google.server");
    const key = data.key || (await placesKey());
    if (!key) throw new Error("Enter a Google Places API key first.");
    const res = await googleMapsFetch(
      "/places/v1/places:searchText",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-FieldMask": "places.id" },
        body: JSON.stringify({ textQuery: "dispensary in Denver, CO", maxResultCount: 1 }),
      },
      key,
    );
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new Error(`Google said: ${j?.error?.message ?? res.status}`);
    }
    return { ok: true };
  });

export const saveMapsBrowserKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => keySchema.parse(d))
  .handler(async ({ data }) => {
    const { setSetting, SETTING_KEYS: K } = await import("@/server/settings/settings.server");
    await setSetting(K.mapsBrowserKey, data.key || null);
    return { ok: true };
  });

/** Key for the Google Maps script on the Map page: its own key, else the Places key. */
export const getMapsBrowserKey = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { getSetting, SETTING_KEYS: K } = await import("@/server/settings/settings.server");
    return { key: (await getSetting(K.mapsBrowserKey)) ?? (await getSetting(K.placesKey)) };
  });

/** Which connected Gmail inbox email goes out from (kept in the app's database). */
export const getSendFrom = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { getSetting, SETTING_KEYS: K } = await import("@/server/settings/settings.server");
    return { id: await getSetting(K.sendFrom) };
  });

export const saveSendFrom = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().max(320).nullable() }).parse(d))
  .handler(async ({ data }) => {
    const { setSetting, SETTING_KEYS: K } = await import("@/server/settings/settings.server");
    await setSetting(K.sendFrom, data.id);
    return { ok: true };
  });
