import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const actions = ["reply_handled", "reply_unhandled", "reply_ignored"] as const;

export const getReplyInboxStates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ org_id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const states: Record<string, { action: (typeof actions)[number]; at: string }> = {};
    for (let offset = 0; ; offset += 1000) {
      const { data: rows, error } = await context.supabase
        .from("activity_logs")
        .select("lead_id, action, created_at")
        .eq("org_id", data.org_id)
        .in("action", [...actions])
        .order("created_at", { ascending: false })
        .range(offset, offset + 999);
      if (error) throw new Error(error.message);
      for (const row of rows ?? []) {
        if (row.lead_id && !states[row.lead_id]) {
          states[row.lead_id] = {
            action: row.action as (typeof actions)[number],
            at: row.created_at,
          };
        }
      }
      if ((rows ?? []).length < 1000) break;
    }
    return states;
  });

export const setReplyInboxState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ lead_id: z.string().uuid(), action: z.enum(actions) }).parse(data),
  )
  .handler(async ({ context, data }) => {
    const { data: lead, error: leadError } = await context.supabase
      .from("leads")
      .select("org_id")
      .eq("id", data.lead_id)
      .is("deleted_at", null)
      .maybeSingle();
    if (leadError || !lead) throw new Error(leadError?.message ?? "Store not found");
    const { error } = await context.supabase.from("activity_logs").insert({
      org_id: lead.org_id,
      lead_id: data.lead_id,
      actor_id: context.userId,
      action: data.action,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
