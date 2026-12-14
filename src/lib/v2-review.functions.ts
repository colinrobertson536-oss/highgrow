import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { canQualifyV2, readV2Confirmation, V2_CONFIRMATION_FIELD } from "./v2-review";

const confirmationSchema = z.object({
  person: z.string().trim().min(1).max(120),
  buyerGroup: z.string().trim().min(1).max(150),
  nextStep: z.string().trim().min(1).max(240),
  agreedOn: z.string().length(10),
  evidence: z.string().trim().min(1).max(500),
});

export const saveV2Confirmation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        confirmation: z.union([
          confirmationSchema.extend({ theyAgreed: z.literal(true) }),
          z.null(),
        ]),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { data: lead, error } = await supabase
      .from("leads")
      .select(
        "id,org_id,business_name,business_type,is_demo,deleted_at,source,tags,status,custom_fields,updated_at",
      )
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (
      !lead ||
      lead.is_demo !== false ||
      lead.deleted_at ||
      (data.confirmation && !canQualifyV2(lead))
    ) {
      throw new Error("This lead cannot be qualified.");
    }
    const fields = lead.custom_fields;
    if (fields != null && (typeof fields !== "object" || Array.isArray(fields))) {
      throw new Error("This lead has legacy custom data that cannot be updated safely.");
    }
    const next: Record<string, Json | undefined> = { ...(fields ?? {}) };
    if (data.confirmation) {
      const { theyAgreed: _agreed, ...entry } = data.confirmation;
      if (!readV2Confirmation({ [V2_CONFIRMATION_FIELD]: entry })) {
        throw new Error("Enter a real confirmation date and all the agreed-step details.");
      }
      next[V2_CONFIRMATION_FIELD] = entry;
    } else {
      delete next[V2_CONFIRMATION_FIELD];
    }
    const { data: saved, error: saveError } = await supabase
      .from("leads")
      .update({ custom_fields: next })
      .eq("id", lead.id)
      .eq("org_id", lead.org_id)
      .eq("updated_at", lead.updated_at)
      .eq("is_demo", false)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (saveError) throw new Error(saveError.message);
    if (!saved) throw new Error("The lead changed during editing. Reopen it and try again.");
    return { saved: true };
  });
