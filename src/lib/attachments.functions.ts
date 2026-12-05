import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logActivity } from "@/lib/activity";

const BUCKET = "lead-attachments";

// List attachments for a lead (with fresh signed URLs).
export const getAttachments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ lead_id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { data: rows, error } = await supabase
      .from("attachments")
      .select("*")
      .eq("lead_id", data.lead_id)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);

    const withUrls = await Promise.all(
      (rows ?? []).map(async (r) => {
        const { data: signed } = await supabase.storage
          .from(BUCKET)
          .createSignedUrl(r.storage_path, 60 * 60);
        return { ...r, url: signed?.signedUrl ?? null };
      }),
    );
    return withUrls;
  });

// Record an attachment row after the file has been uploaded to storage.
export const createAttachment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        lead_id: z.string().uuid(),
        file_name: z.string().min(1).max(255),
        file_type: z.string().max(120).optional().nullable(),
        file_size: z.number().int().min(0).optional().nullable(),
        storage_path: z.string().min(1).max(500),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { data: lead } = await supabase
      .from("leads")
      .select("org_id")
      .eq("id", data.lead_id)
      .maybeSingle();
    if (!lead) throw new Error("Lead not found");

    const { data: row, error } = await supabase
      .from("attachments")
      .insert({
        org_id: lead.org_id,
        lead_id: data.lead_id,
        created_by: userId,
        file_name: data.file_name,
        file_type: data.file_type ?? null,
        file_size: data.file_size ?? null,
        storage_path: data.storage_path,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);

    await logActivity(supabase, {
      org_id: lead.org_id,
      lead_id: data.lead_id,
      actor_id: userId,
      action: "attachment_added",
      detail: data.file_name,
    });
    return row;
  });

export const deleteAttachment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { data: row } = await supabase
      .from("attachments")
      .select("storage_path")
      .eq("id", data.id)
      .maybeSingle();
    if (row?.storage_path) {
      await supabase.storage.from(BUCKET).remove([row.storage_path]);
    }
    const { error } = await supabase.from("attachments").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
