// Gmail through the user's own Google Cloud OAuth client ("Desktop app" type).
// Sign-in opens in the user's normal browser and Google redirects back to this
// app's loopback address (http://127.0.0.1:<port>/api/google-oauth-callback),
// which Google allows for desktop clients on any port. Refresh tokens are
// stored encrypted in app_settings under gmail.token.<email>.
import { createHash, randomBytes } from "node:crypto";
import {
  getSetting,
  listSettingKeys,
  setSetting,
  SETTING_KEYS,
} from "@/server/settings/settings.server";

export const GMAIL_API = "https://gmail.googleapis.com/gmail/v1";
export const GMAIL_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.compose",
];
export const OAUTH_CALLBACK_PATH = "/api/google-oauth-callback";
const TOKEN_PREFIX = "gmail.token.";

type StoredToken = {
  email: string;
  refresh_token: string;
  access_token?: string;
  expires_at?: number;
};

export type GmailAccount = { id: string; email: string };

async function clientCreds() {
  const clientId = await getSetting(SETTING_KEYS.googleClientId);
  const clientSecret = await getSetting(SETTING_KEYS.googleClientSecret);
  if (!clientId || !clientSecret)
    throw new Error(
      "Gmail needs your Google OAuth client. Add its Client ID and secret in Settings first.",
    );
  return { clientId, clientSecret };
}

// Sign-ins in progress: state -> PKCE verifier. Expire after 15 minutes.
const pending = new Map<string, { verifier: string; redirectUri: string; at: number }>();

function b64url(buf: Buffer) {
  return buf.toString("base64url");
}

/** Start a sign-in. `origin` is the app's own address (http://127.0.0.1:<port>). */
export async function buildAuthUrl(origin: string): Promise<string> {
  const { clientId } = await clientCreds();
  const u = new URL(origin);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname))
    throw new Error("Gmail sign-in only works from the desktop app.");
  for (const [k, v] of pending) if (Date.now() - v.at > 15 * 60_000) pending.delete(k);
  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  // Google treats 127.0.0.1 loopback redirects as allowed on any port.
  const redirectUri = `http://127.0.0.1:${u.port || "80"}${OAUTH_CALLBACK_PATH}`;
  pending.set(state, { verifier, redirectUri, at: Date.now() });
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent select_account",
    include_granted_scopes: "true",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  return auth.toString();
}

async function tokenRequest(params: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    const err = new Error(json.error_description || json.error || `Google said ${res.status}`);
    (err as Error & { code?: string }).code = json.error;
    throw err;
  }
  return json;
}

/** Finish a sign-in from Google's redirect. Returns the connected address. */
export async function completeSignIn(callbackUrl: URL): Promise<string> {
  const error = callbackUrl.searchParams.get("error");
  if (error) throw new Error(error === "access_denied" ? "Sign-in was cancelled." : error);
  const state = callbackUrl.searchParams.get("state") ?? "";
  const code = callbackUrl.searchParams.get("code") ?? "";
  const p = pending.get(state);
  if (!p || !code) throw new Error("This sign-in link has expired. Start again from Settings.");
  pending.delete(state);
  const { clientId, clientSecret } = await clientCreds();
  const tok = await tokenRequest({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    code_verifier: p.verifier,
    redirect_uri: p.redirectUri,
    grant_type: "authorization_code",
  });
  if (!tok.refresh_token)
    throw new Error("Google didn't grant offline access. Remove Highgrow's access and try again.");
  const prof = await fetch(`${GMAIL_API}/users/me/profile`, {
    headers: { Authorization: `Bearer ${tok.access_token}` },
  });
  if (!prof.ok)
    throw new Error(
      "Signed in, but Gmail refused access. Make sure the Gmail API is enabled in your Google Cloud project.",
    );
  const email = ((await prof.json()) as { emailAddress?: string }).emailAddress?.toLowerCase();
  if (!email) throw new Error("Couldn't read the Gmail address.");
  const stored: StoredToken = {
    email,
    refresh_token: tok.refresh_token,
    access_token: tok.access_token,
    expires_at: Date.now() + (tok.expires_in ?? 3600) * 1000,
  };
  await setSetting(`${TOKEN_PREFIX}${email}`, JSON.stringify(stored));
  return email;
}

async function readToken(id: string): Promise<StoredToken | null> {
  const raw = await getSetting(`${TOKEN_PREFIX}${id}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredToken;
  } catch {
    return null;
  }
}

export async function listGmailAccounts(): Promise<GmailAccount[]> {
  const keys = await listSettingKeys(TOKEN_PREFIX);
  return keys
    .map((k) => k.slice(TOKEN_PREFIX.length))
    .sort()
    .map((id) => ({ id, email: id }));
}

const refreshing = new Map<string, Promise<string>>();

async function accessToken(id: string, force = false): Promise<string> {
  const t = await readToken(id);
  if (!t) throw new Error(`${id} isn't connected any more. Reconnect it in Settings.`);
  if (!force && t.access_token && (t.expires_at ?? 0) - 60_000 > Date.now()) return t.access_token;
  const running = refreshing.get(id);
  if (running) return running;
  const job = (async () => {
    const { clientId, clientSecret } = await clientCreds();
    try {
      const tok = await tokenRequest({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: t.refresh_token,
        grant_type: "refresh_token",
      });
      await setSetting(
        `${TOKEN_PREFIX}${id}`,
        JSON.stringify({
          ...t,
          refresh_token: tok.refresh_token ?? t.refresh_token,
          access_token: tok.access_token,
          expires_at: Date.now() + (tok.expires_in ?? 3600) * 1000,
        } satisfies StoredToken),
      );
      return tok.access_token!;
    } catch (e) {
      if ((e as { code?: string }).code === "invalid_grant")
        throw new Error(
          `Google access for ${id} has expired. Reconnect it in Settings. If this happens every week, your Google app is still in Testing: publish it (Google Auth Platform → Audience → Publish app).`,
        );
      throw e;
    }
  })().finally(() => refreshing.delete(id));
  refreshing.set(id, job);
  return job;
}

/**
 * fetch() for a Gmail API URL on behalf of a connected account. The account id
 * is passed in the X-Connection-Api-Key header (the shape the hosted version's
 * calls already used) and swapped for a fresh OAuth access token here.
 */
export async function gmailFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const id = headers.get("X-Connection-Api-Key") ?? "";
  headers.delete("X-Connection-Api-Key");
  const send = async (force: boolean) => {
    headers.set("Authorization", `Bearer ${await accessToken(id, force)}`);
    return fetch(input, { ...init, headers });
  };
  const res = await send(false);
  return res.status === 401 ? send(true) : res;
}

export async function disconnectGmail(id: string): Promise<void> {
  const t = await readToken(id);
  if (t?.refresh_token) {
    await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: t.refresh_token }),
    }).catch(() => undefined);
  }
  await setSetting(`${TOKEN_PREFIX}${id}`, null);
}
