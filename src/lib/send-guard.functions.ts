import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Thin wrapper: runtime lives in src/server/send-guard.server.ts.

export const getSendGuard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { org_id: string }) => data)
  .handler(async ({ data, context }) => {
    const { evaluateSendGuard } = await import("@/server/send-guard.server");
    return evaluateSendGuard(context.supabase, data.org_id);
  });

const settingsSchema = z.object({
  org_id: z.string().uuid(),
  daily_cap: z.number().int().min(1).max(200).optional(),
  weekly_cap: z.number().int().min(1).max(1000).optional(),
  /** Hours to hard-block sending for. 0 clears the cooldown. */
  cooldown_hours: z
    .number()
    .int()
    .min(0)
    .max(24 * 30)
    .optional(),
  reason: z.string().max(300).optional(),
});

export const updateSendGuard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => settingsSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { evaluateSendGuard } = await import("@/server/send-guard.server");
    const patch: {
      org_id: string;
      daily_cap?: number;
      weekly_cap?: number;
      cooldown_until?: string | null;
      reason?: string | null;
    } = { org_id: data.org_id };
    if (data.daily_cap !== undefined) patch.daily_cap = data.daily_cap;
    if (data.weekly_cap !== undefined) patch.weekly_cap = data.weekly_cap;
    if (data.cooldown_hours !== undefined) {
      patch.cooldown_until =
        data.cooldown_hours > 0
          ? new Date(Date.now() + data.cooldown_hours * 3600_000).toISOString()
          : null;
      patch.reason = data.cooldown_hours > 0 ? (data.reason ?? "Manual pause.") : null;
    }
    const { error } = await context.supabase
      .from("send_guard")
      .upsert(patch, { onConflict: "org_id" });
    if (error) throw new Error(error.message);
    return evaluateSendGuard(context.supabase, data.org_id);
  });
