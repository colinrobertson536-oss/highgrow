// Connect Gmail inboxes with the user's own Google OAuth client.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Returns Google's sign-in URL; the page opens it in the user's browser. */
export const startGmailConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((targetOrigin: string) => z.string().url().parse(targetOrigin))
  .handler(async ({ data: targetOrigin }) => {
    const { buildAuthUrl } = await import("@/server/gmail-oauth.server");
    return { authorizationUrl: await buildAuthUrl(targetOrigin) };
  });

export const listConnectedGmailAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { listGmailAccounts } = await import("@/server/gmail-oauth.server");
    return (await listGmailAccounts()).map((a) => ({ id: a.id, email: a.email }));
  });

export const disconnectGmailAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().min(3).max(320) }).parse(input))
  .handler(async ({ data }) => {
    const { disconnectGmail } = await import("@/server/gmail-oauth.server");
    await disconnectGmail(data.id);
    return { ok: true };
  });

export const getGoogleOAuthClient = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { getSetting, SETTING_KEYS: K } = await import("@/server/settings/settings.server");
    return {
      clientId: (await getSetting(K.googleClientId)) ?? "",
      hasSecret: !!(await getSetting(K.googleClientSecret)),
    };
  });

export const saveGoogleOAuthClient = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        clientId: z.string().trim().max(300),
        /** undefined keeps the saved secret */
        clientSecret: z.string().trim().max(300).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { setSetting, SETTING_KEYS: K } = await import("@/server/settings/settings.server");
    if (data.clientId && !/\.apps\.googleusercontent\.com$/.test(data.clientId))
      throw new Error(
        "That doesn't look like a Google OAuth Client ID (…apps.googleusercontent.com).",
      );
    await setSetting(K.googleClientId, data.clientId || null);
    if (data.clientSecret !== undefined)
      await setSetting(K.googleClientSecret, data.clientSecret || null);
    return { ok: true };
  });
