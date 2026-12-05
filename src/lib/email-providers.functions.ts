import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Thin wrapper module: runtime helpers live in src/server/*.server.ts.

export const getEmailProviders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { org_id: string }) => data)
  .handler(async ({ data, context }) => {
    const { providerReadiness } = await import("@/server/transports.server");
    const { data: rows } = await context.supabase
      .from("email_provider_keys")
      .select("id, provider, region, is_active, updated_at")
      .eq("org_id", data.org_id);
    const readiness = await providerReadiness(context.supabase, data.org_id);
    return { keys: rows ?? [], readiness };
  });

const keySchema = z.object({
  org_id: z.string().uuid(),
  provider: z.enum(["mailgun", "resend"]),
  api_key: z.string().trim().min(10).max(500),
  region: z.enum(["us", "eu"]).nullable().optional(),
  is_active: z.boolean().default(true),
});

export const saveEmailProviderKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => keySchema.parse(data))
  .handler(async ({ data, context }) => {
    const { encryptConnectionKey } = await import("@/server/connectionKeyCrypto.server");
    const { error } = await context.supabase.from("email_provider_keys").upsert(
      {
        org_id: data.org_id,
        provider: data.provider,
        api_key_ciphertext: encryptConnectionKey(data.api_key),
        region: data.region ?? null,
        is_active: data.is_active,
        created_by: context.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "org_id,provider" },
    );
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

export const removeEmailProviderKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { org_id: string; provider: "mailgun" | "resend" }) => data)
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("email_provider_keys")
      .delete()
      .eq("org_id", data.org_id)
      .eq("provider", data.provider);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

const testSchema = z.object({
  org_id: z.string().uuid(),
  provider: z.enum(["mailgun", "resend"]),
  to: z.string().trim().email(),
  from_email: z.string().trim().email(),
  from_name: z.string().trim().min(1).max(80).default("Just a Pinch"),
  domain: z.string().trim().min(3).max(120).optional(),
});

export const sendProviderTestEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => testSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { sendOutreachEmail } = await import("@/server/transports.server");
    const { makeUnsubToken, appOrigin, normEmail } = await import("@/server/mailgun.server");
    const target = normEmail(data.to);
    const unsubUrl = `${appOrigin()}/unsubscribe?token=${makeUnsubToken(data.org_id, target)}`;
    const domain = data.domain ?? data.from_email.split("@")[1];
    const { messageId, provider } = await sendOutreachEmail(context.supabase, data.org_id, {
      identity: {
        id: "test",
        org_id: data.org_id,
        domain,
        from_email: data.from_email,
        from_name: data.from_name,
        reply_to: null,
        daily_cap: 1,
        warmup_started_on: new Date().toISOString().slice(0, 10),
        is_active: true,
        provider: data.provider,
      },
      to: data.to,
      subject: "Test email from your CRM",
      body: "This is a test send. If you're reading this, your sending provider is wired up correctly.",
      unsubUrl,
      vars: { org_id: data.org_id, test: "1" },
    });
    return { ok: true as const, provider, message_id: messageId };
  });
