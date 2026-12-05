import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logActivity } from "@/lib/activity";

export const createNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ lead_id: z.string().uuid(), body: z.string().min(1).max(5000) }).parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { data: lead } = await supabase
      .from("leads")
      .select("org_id, business_name")
      .eq("id", data.lead_id)
      .maybeSingle();
    if (!lead) throw new Error("Lead not found");

    const { data: row, error } = await supabase
      .from("notes")
      .insert({
        lead_id: data.lead_id,
        org_id: lead.org_id,
        body: data.body,
        created_by: userId,
        is_demo: false,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);

    await logActivity(supabase, {
      org_id: lead.org_id,
      lead_id: data.lead_id,
      actor_id: userId,
      action: "note_added",
      detail: data.body.slice(0, 80),
    });
    return row;
  });

export const updateNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().uuid(), body: z.string().min(1).max(5000) }).parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { error } = await supabase
      .from("notes")
      .update({ body: data.body, updated_at: new Date().toISOString() })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const togglePinNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().uuid(), is_pinned: z.boolean() }).parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { error } = await supabase
      .from("notes")
      .update({ is_pinned: data.is_pinned })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { error } = await supabase.from("notes").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
