import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logActivity } from "@/lib/activity";

// Smart follow-up engine.
// Finds leads that were contacted/replied/negotiating but have gone silent
// for `stale_days` days without an open task, and schedules follow-up tasks.
export const generateFollowUps = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        org_id: z.string().uuid(),
        stale_days: z.number().int().min(1).max(60).default(3),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const cutoff = new Date(Date.now() - data.stale_days * 86_400_000).toISOString();

    const [{ data: leads }, { data: openTasks }] = await Promise.all([
      supabase
        .from("leads")
        .select("id, business_name, last_contact_at, status")
        .in("status", ["contacted", "replied", "negotiating", "meeting_scheduled", "sample_sent"])
        .is("deleted_at", null)
        .or(`last_contact_at.lte.${cutoff},last_contact_at.is.null`),
      supabase.from("tasks").select("lead_id").eq("status", "open"),
    ]);

    const busy = new Set((openTasks ?? []).map((t) => t.lead_id).filter(Boolean));
    const dueSoon = new Date();
    dueSoon.setHours(9, 0, 0, 0);
    dueSoon.setDate(dueSoon.getDate() + 1);

    const toInsert = (leads ?? [])
      .filter((l) => !busy.has(l.id))
      .slice(0, 40)
      .map((l) => ({
        org_id: data.org_id,
        lead_id: l.id,
        title: `Nudge ${l.business_name} — no reply in ${data.stale_days}+ days`,
        task_type: "check_in" as const,
        priority: "medium" as const,
        status: "open" as const,
        due_date: dueSoon.toISOString(),
        created_by: userId,
        is_demo: false,
      }));

    if (toInsert.length > 0) {
      const { error } = await supabase.from("tasks").insert(toInsert);
      if (error) throw new Error(error.message);
      await logActivity(supabase, {
        org_id: data.org_id,
        actor_id: userId,
        action: "task_created",
        detail: `Auto-scheduled ${toInsert.length} follow-up${toInsert.length === 1 ? "" : "s"}`,
      });
    }
    return { created: toInsert.length };
  });

// Timeline: recent activity for a single lead.
export const getLeadActivity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({ lead_id: z.string().uuid(), limit: z.number().int().min(1).max(100).default(25) })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { data: rows, error } = await supabase
      .from("activity_logs")
      .select("id, action, detail, created_at, actor_id")
      .eq("lead_id", data.lead_id)
      .order("created_at", { ascending: false })
      .limit(data.limit);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });
