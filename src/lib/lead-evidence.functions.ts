import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { emailObservation } from "@/lib/lead-evidence";

export const getLeadEvidence = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ org_id: z.string().uuid(), lead_id: z.string().uuid() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { data: lead, error: leadError } = await context.supabase
      .from("leads")
      .select("id, org_id, email")
      .eq("id", data.lead_id)
      .eq("org_id", data.org_id)
      .is("deleted_at", null)
      .maybeSingle();
    if (leadError || !lead || lead.org_id !== data.org_id)
      throw new Error("Lead evidence is not available in this workspace.");
    const { data: rows, error } = await context.supabase
      .from("activity_logs")
      .select("metadata")
      .eq("org_id", data.org_id)
      .eq("lead_id", data.lead_id)
      .eq("action", "lead_email_observed")
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw new Error("Source history could not be loaded.");
    return {
      forEmail: lead.email,
      email:
        (rows ?? []).map((row) => emailObservation(row.metadata, lead.email)).find(Boolean) ?? null,
    };
  });
