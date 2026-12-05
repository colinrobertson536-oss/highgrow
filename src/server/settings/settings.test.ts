// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

beforeAll(() => {
  process.env.HIGHGROW_IN_MEMORY = "1";
  process.env.APP_USER_CONNECTION_KEY_SECRET = Buffer.alloc(32, 7).toString("base64");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("app settings", () => {
  it("stores secrets encrypted and reads them back", async () => {
    const { setSetting, getSetting, SETTING_KEYS } = await import("./settings.server");
    const { getDb } = await import("@/server/db/pglite.server");
    await setSetting(SETTING_KEYS.aiApiKey, "sk-secret-value");
    await setSetting(SETTING_KEYS.aiProvider, "openai");
    expect(await getSetting(SETTING_KEYS.aiApiKey)).toBe("sk-secret-value");
    const { db } = await getDb();
    const { rows } = await db.query<{ key: string; value: string; is_secret: boolean }>(
      "SELECT key, value, is_secret FROM public.app_settings ORDER BY key",
    );
    const secret = rows.find((r) => r.key === SETTING_KEYS.aiApiKey)!;
    expect(secret.is_secret).toBe(true);
    expect(secret.value).not.toContain("sk-secret-value");
    expect(rows.find((r) => r.key === SETTING_KEYS.aiProvider)!.value).toBe("openai");
    await setSetting(SETTING_KEYS.aiApiKey, "");
    expect(await getSetting(SETTING_KEYS.aiApiKey)).toBeNull();
  });

  it("lets an environment variable override a saved value", async () => {
    const { setSetting, getSetting, SETTING_KEYS } = await import("./settings.server");
    await setSetting(SETTING_KEYS.placesKey, "saved-key");
    vi.stubEnv("GOOGLE_PLACES_API_KEY", "env-key");
    expect(await getSetting(SETTING_KEYS.placesKey)).toBe("env-key");
  });
});

describe("AI provider", () => {
  it("translates OpenAI-style requests to Anthropic and back", async () => {
    const { chatCompletion } = await import("@/server/ai-provider.server");
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({
        content: [{ type: "text", text: "Hello" }],
        usage: { input_tokens: 10, output_tokens: 2 },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const res = await chatCompletion(
      {
        messages: [
          { role: "system", content: "Be terse." },
          {
            role: "user",
            content: [
              { type: "text", text: "Read this" },
              { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
            ],
          },
        ],
        temperature: 1.5,
      },
      { provider: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "m", apiKey: "k" },
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("k");
    const body = JSON.parse(String(init.body));
    expect(body.system).toBe("Be terse.");
    expect(body.temperature).toBe(1);
    expect(body.messages[0].content[1]).toEqual({
      type: "image",
      source: { type: "base64", media_type: "image/png", data: "AAAA" },
    });
    expect(res.choices[0].message.content).toBe("Hello");
    expect(res.usage).toEqual({ prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 });
  });

  it("sends OpenAI-compatible requests unchanged with the bearer key", async () => {
    const { chatCompletion } = await import("@/server/ai-provider.server");
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ choices: [{ message: { role: "assistant", content: "OK" } }] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await chatCompletion(
      { messages: [{ role: "user", content: "hi" }] },
      { provider: "gemini", baseUrl: "https://g.example/v1", model: "gm", apiKey: "gk" },
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://g.example/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer gk");
    expect(JSON.parse(String(init.body)).model).toBe("gm");
  });

  it("explains a rejected key", async () => {
    const { chatCompletion } = await import("@/server/ai-provider.server");
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(JSON.stringify([{ error: { message: "Please pass a valid API key" } }]), {
          status: 400,
        }),
    );
    await expect(
      chatCompletion(
        { messages: [{ role: "user", content: "hi" }] },
        { provider: "gemini", baseUrl: "https://g.example/v1", model: "gm", apiKey: "bad" },
      ),
    ).rejects.toThrow(/rejected the API key/);
  });
});

describe("cross-site guard", () => {
  it("refuses other hosts and cross-site posts but allows the app itself", async () => {
    const { crossSiteRejection } = await import("@/server/db/local-request.server");
    const req = (headers: Record<string, string>, method = "POST") =>
      new Request("http://127.0.0.1:5000/_serverFn/x", { method, headers });
    expect(
      crossSiteRejection(req({ host: "127.0.0.1:5000", origin: "http://127.0.0.1:5000" })),
    ).toBeNull();
    expect(crossSiteRejection(req({ host: "evil.example:5000" }))?.status).toBe(403);
    expect(
      crossSiteRejection(req({ host: "127.0.0.1:5000", origin: "https://evil.example" }))?.status,
    ).toBe(403);
    expect(
      crossSiteRejection(
        req({
          host: "127.0.0.1:5000",
          "sec-fetch-site": "cross-site",
          "sec-fetch-mode": "no-cors",
        }),
      )?.status,
    ).toBe(403);
    // A link from Google's sign-in page back to the app is a normal navigation.
    expect(
      crossSiteRejection(
        req(
          { host: "127.0.0.1:5000", "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" },
          "GET",
        ),
      ),
    ).toBeNull();
  });
});

describe("unsubscribe without a public address", () => {
  it("uses a mailto link on this computer and a web link with a public address", async () => {
    const { unsubscribeUrl } = await import("@/server/mailgun.server");
    vi.stubEnv("PUBLIC_APP_URL", "http://127.0.0.1:5123");
    expect(unsubscribeUrl("org", "a@b.com", "me@shop.com")).toBe(
      "mailto:me@shop.com?subject=unsubscribe",
    );
    vi.stubEnv("PUBLIC_APP_URL", "https://crm.example.com");
    expect(unsubscribeUrl("org", "a@b.com", "me@shop.com")).toMatch(
      /^https:\/\/crm\.example\.com\/unsubscribe\?token=/,
    );
  });

  it("spots unsubscribe replies but not quoted footers", async () => {
    const { isUnsubscribeRequest } = await import("@/server/mailgun.server");
    expect(isUnsubscribeRequest("Re: unsubscribe", "")).toBe(true);
    expect(isUnsubscribeRequest("Re: Samples", "Unsubscribe\n\nOn Mon, Dec 1 Bob wrote:")).toBe(
      true,
    );
    expect(isUnsubscribeRequest("Re: Samples", "Please remove me from your list")).toBe(true);
    expect(
      isUnsubscribeRequest(
        "Re: Samples",
        'Sounds great, send pricing.\n\nOn Mon Bob wrote:\n> Don\'t want to hear from us? Reply "unsubscribe".',
      ),
    ).toBe(false);
  });
});

describe("Gmail sign-in", () => {
  it("builds a PKCE sign-in link back to this app's loopback address", async () => {
    const { setSetting, SETTING_KEYS } = await import("./settings.server");
    const { buildAuthUrl } = await import("@/server/gmail-oauth.server");
    await setSetting(SETTING_KEYS.googleClientId, "123-abc.apps.googleusercontent.com");
    await setSetting(SETTING_KEYS.googleClientSecret, "test-secret");
    const url = new URL(await buildAuthUrl("http://localhost:5123"));
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "http://127.0.0.1:5123/api/google-oauth-callback",
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("scope")).toContain("gmail.send");
    await expect(buildAuthUrl("https://evil.example")).rejects.toThrow(/desktop app/);
  });

  it("swaps the account id for an access token when calling Gmail", async () => {
    const { setSetting } = await import("./settings.server");
    const { gmailFetch } = await import("@/server/gmail-oauth.server");
    await setSetting(
      "gmail.token.me@shop.com",
      JSON.stringify({
        email: "me@shop.com",
        refresh_token: "r",
        access_token: "fresh-token",
        expires_at: Date.now() + 3_600_000,
      }),
    );
    const fetchMock = vi.fn(async (_u: string | URL, _i?: RequestInit) => Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    await gmailFetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
      headers: { "X-Connection-Api-Key": "me@shop.com" },
    });
    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(headers.get("authorization")).toBe("Bearer fresh-token");
    expect(headers.get("x-connection-api-key")).toBeNull();
  });
});
