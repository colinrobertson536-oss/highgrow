import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const contactInput = z.object({
  name: z.string().min(1).max(120),
  role: z.string().max(120).optional().nullable(),
  email: z.string().email().max(255).optional().or(z.literal("")).nullable(),
  phone: z.string().max(40).optional().nullable(),
  is_primary: z.boolean().optional(),
});

export const createContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    contactInput.extend({ lead_id: z.string().uuid() }).parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { lead_id, ...fields } = data;
    const { data: lead } = await supabase
      .from("leads")
      .select("org_id")
      .eq("id", lead_id)
      .maybeSingle();
    if (!lead) throw new Error("Lead not found");

    const { data: row, error } = await supabase
      .from("contacts")
      .insert({
        lead_id,
        org_id: lead.org_id,
        created_by: userId,
        name: fields.name,
        role: fields.role || null,
        email: fields.email || null,
        phone: fields.phone || null,
        is_primary: fields.is_primary ?? false,
        is_demo: false,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const updateContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    contactInput.partial().extend({ id: z.string().uuid() }).parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { id, ...fields } = data;
    const patch: {
      name?: string;
      role?: string | null;
      email?: string | null;
      phone?: string | null;
      is_primary?: boolean;
    } = {};
    if (fields.name !== undefined) patch.name = fields.name;
    if (fields.role !== undefined) patch.role = fields.role || null;
    if (fields.email !== undefined) patch.email = fields.email || null;
    if (fields.phone !== undefined) patch.phone = fields.phone || null;
    if (fields.is_primary !== undefined) patch.is_primary = fields.is_primary;
    const { error } = await supabase.from("contacts").update(patch).eq("id", id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { error } = await supabase.from("contacts").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
