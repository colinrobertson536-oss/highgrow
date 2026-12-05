import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logActivity } from "@/lib/activity";
import { PIPELINE_STAGES, type LeadStatus } from "@/lib/crm-constants";

const leadStatusValues = PIPELINE_STAGES.map((s) => s.value) as [LeadStatus, ...LeadStatus[]];
const priorityValues = ["low", "medium", "high"] as const;
const taskTypeValues = [
  "call",
  "email",
  "meeting",
  "visit_store",
  "send_sample",
  "check_in",
  "other",
] as const;

// Bulk update stage / priority / tags across many leads at once.
export const bulkUpdateLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(1000),
        status: z.enum(leadStatusValues).optional(),
        priority: z.enum(priorityValues).optional(),
        add_tags: z.array(z.string().max(40)).optional(),
        remove_tags: z.array(z.string().max(40)).optional(),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { ids } = data;

    const { data: rows, error } = await supabase
      .from("leads")
      .select("id, org_id, status, tags, business_name")
      .in("id", ids);
    if (error) throw new Error(error.message);

    for (const row of rows ?? []) {
      const patch: Record<string, unknown> = {};
      if (data.status) patch.status = data.status;
      if (data.priority) patch.priority = data.priority;
      if (data.add_tags?.length || data.remove_tags?.length) {
        const next = new Set(row.tags ?? []);
        (data.add_tags ?? []).forEach((t) => next.add(t));
        (data.remove_tags ?? []).forEach((t) => next.delete(t));
        patch.tags = Array.from(next);
      }
      if (Object.keys(patch).length === 0) continue;
      await supabase
        .from("leads")
        .update(patch as never)
        .eq("id", row.id);

      if (data.status && data.status !== row.status) {
        await logActivity(supabase, {
          org_id: row.org_id,
          lead_id: row.id,
          actor_id: userId,
          action: "stage_changed",
          detail: `Bulk → ${data.status}`,
        });
      }
      if (data.add_tags?.length) {
        await logActivity(supabase, {
          org_id: row.org_id,
          lead_id: row.id,
          actor_id: userId,
          action: "tag_added",
          detail: data.add_tags.join(", "),
        });
      }
    }
    return { updated: (rows ?? []).length };
  });

// Bulk archive (soft delete).
export const bulkArchiveLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ ids: z.array(z.string().uuid()).min(1).max(1000) }).parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { error } = await supabase
      .from("leads")
      .update({ deleted_at: new Date().toISOString() })
      .in("id", data.ids);
    if (error) throw new Error(error.message);
    return { archived: data.ids.length };
  });

// Bulk permanent delete.
export const bulkDeleteLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ ids: z.array(z.string().uuid()).min(1).max(1000) }).parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { error } = await supabase.from("leads").delete().in("id", data.ids);
    if (error) throw new Error(error.message);
    return { deleted: data.ids.length };
  });

// Bulk create a follow-up task for each selected lead.
export const bulkCreateFollowUps = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(1000),
        title: z.string().min(1).max(200),
        task_type: z.enum(taskTypeValues).default("call"),
        priority: z.enum(priorityValues).default("medium"),
        due_date: z.string().optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { data: rows } = await supabase.from("leads").select("id, org_id").in("id", data.ids);
    const inserts = (rows ?? []).map((r) => ({
      org_id: r.org_id,
      lead_id: r.id,
      title: data.title,
      task_type: data.task_type,
      priority: data.priority,
      due_date: data.due_date || null,
      status: "open" as const,
      created_by: userId,
      is_demo: false,
    }));
    if (inserts.length > 0) {
      const { error } = await supabase.from("tasks").insert(inserts);
      if (error) throw new Error(error.message);
    }
    return { created: inserts.length };
  });
