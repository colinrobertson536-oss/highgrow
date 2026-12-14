import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logActivity } from "@/lib/activity";
import { sanitizeEmail } from "@/lib/email-sanitize";
import { isBlocked } from "@/lib/blocklist";

const taskTypeValues = [
  "call",
  "email",
  "meeting",
  "visit_store",
  "send_sample",
  "check_in",
  "other",
] as const;
const priorityValues = ["low", "medium", "high"] as const;
const statusValues = ["open", "completed", "cancelled"] as const;

export const getTasks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    const { data, error } = await supabase
      .from("tasks")
      .select("*, leads(id, business_name, latitude, longitude)")
      .neq("status", "cancelled")
      .order("due_date", { ascending: true, nullsFirst: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const createTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        org_id: z.string().uuid(),
        lead_id: z.string().uuid().optional().nullable(),
        title: z.string().min(1).max(200),
        task_type: z.enum(taskTypeValues).default("call"),
        priority: z.enum(priorityValues).default("medium"),
        due_date: z.string().optional().nullable(),
        reminder_at: z.string().optional().nullable(),
        notes: z.string().max(2000).optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { data: row, error } = await supabase
      .from("tasks")
      .insert({
        org_id: data.org_id,
        lead_id: data.lead_id ?? null,
        title: data.title,
        task_type: data.task_type,
        priority: data.priority,
        due_date: data.due_date || null,
        reminder_at: data.reminder_at || null,
        notes: data.notes ?? null,
        status: "open",
        created_by: userId,
        is_demo: false,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);

    await logActivity(supabase, {
      org_id: data.org_id,
      lead_id: data.lead_id ?? null,
      actor_id: userId,
      action: "task_created",
      detail: data.title,
    });
    return row;
  });

export const updateTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        title: z.string().min(1).max(200).optional(),
        task_type: z.enum(taskTypeValues).optional(),
        priority: z.enum(priorityValues).optional(),
        status: z.enum(statusValues).optional(),
        due_date: z.string().optional().nullable(),
        reminder_at: z.string().optional().nullable(),
        notes: z.string().max(2000).optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { id, ...fields } = data;
    const patch: typeof fields & { completed_at?: string } = { ...fields };
    if (fields.status === "completed") {
      patch.completed_at = new Date().toISOString();
    }
    const { data: row, error } = await supabase
      .from("tasks")
      .update(patch)
      .eq("id", id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    if (fields.status === "completed" && row) {
      await logActivity(supabase, {
        org_id: row.org_id,
        lead_id: row.lead_id,
        actor_id: userId,
        action: "task_completed",
        detail: row.title,
      });
    }
    return row;
  });

export const deleteTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { error } = await supabase.from("tasks").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---- Auto-generate a working agenda of tasks from the pipeline ----
// Idempotent: only adds tasks for leads that don't already have an open one.
export const generateAgenda = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ org_id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;

    const [{ data: leads }, { data: openTasks }] = await Promise.all([
      supabase
        .from("leads")
        .select("id, business_name, status, next_follow_up")
        .is("deleted_at", null)
        .eq("is_demo", false)
        .not("status", "in", "(customer,closed_lost,archived)"),
      supabase.from("tasks").select("lead_id").eq("status", "open"),
    ]);

    const busy = new Set((openTasks ?? []).map((t) => t.lead_id).filter(Boolean));
    const now = new Date();
    const soon = (days: number) => {
      const d = new Date(now);
      d.setDate(d.getDate() + days);
      d.setHours(9, 0, 0, 0);
      return d.toISOString();
    };

    type NewTask = {
      org_id: string;
      lead_id: string;
      title: string;
      task_type: (typeof taskTypeValues)[number];
      priority: (typeof priorityValues)[number];
      status: "open";
      due_date: string;
      created_by: string;
      is_demo: false;
    };
    const toInsert: NewTask[] = [];

    for (const lead of leads ?? []) {
      if (busy.has(lead.id)) continue;
      let task: Omit<NewTask, "org_id" | "created_by" | "is_demo"> | null = null;
      if (["new_lead", "researching", "ready_to_contact"].includes(lead.status)) {
        task = {
          lead_id: lead.id,
          title: `Reach out to ${lead.business_name}`,
          task_type: "call",
          priority: "high",
          status: "open",
          due_date: soon(0),
        };
      } else if (["contacted", "replied", "negotiating"].includes(lead.status)) {
        task = {
          lead_id: lead.id,
          title: `Follow up with ${lead.business_name}`,
          task_type: "check_in",
          priority: "medium",
          status: "open",
          due_date: lead.next_follow_up ?? soon(2),
        };
      }
      if (task) {
        toInsert.push({
          ...task,
          org_id: data.org_id,
          created_by: userId,
          is_demo: false,
        });
      }
    }

    // Cap so a huge pipeline doesn't create hundreds at once.
    const batch = toInsert.slice(0, 30);
    if (batch.length > 0) {
      const { error } = await supabase.from("tasks").insert(batch);
      if (error) throw new Error(error.message);
      await logActivity(supabase, {
        org_id: data.org_id,
        actor_id: userId,
        action: "task_created",
        detail: `Generated ${batch.length} agenda task${batch.length === 1 ? "" : "s"}`,
      });
    }

    return { created: batch.length };
  });

// One bounded, repeat-safe daily outreach agenda. Completion stays completed for
// the day; revisiting the dashboard never immediately recreates the same task.
export const syncOutreachTasks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data: memberships, error: memberError } = await supabase
      .from("organization_members")
      .select("org_id")
      .eq("user_id", userId)
      .limit(1);
    if (memberError) throw new Error(memberError.message);
    const orgId = memberships?.[0]?.org_id;
    if (!orgId) return { created: 0 };

    const today = new Date().toISOString().slice(0, 10);
    const [{ data: candidates, error: leadsError }, { data: existing, error: tasksError }] =
      await Promise.all([
        supabase
          .from("leads")
          .select("id, business_name, email, status, priority")
          .eq("org_id", orgId)
          .is("deleted_at", null)
          .in("status", ["new_lead", "researching", "ready_to_contact"])
          .order("created_at", { ascending: false })
          .limit(500),
        supabase
          .from("tasks")
          .select("lead_id, notes, status")
          .eq("org_id", orgId)
          .eq("created_by", userId)
          .limit(2000),
      ]);
    if (leadsError) throw new Error(leadsError.message);
    if (tasksError) throw new Error(tasksError.message);
    const activeOutreach = (existing ?? []).filter(
      (t) => t.status === "open" && t.notes?.startsWith("auto:outreach:"),
    ).length;
    if (activeOutreach >= 5) return { created: 0 };
    const busy = new Set((existing ?? []).filter((t) => t.status === "open").map((t) => t.lead_id));
    const handledToday = new Set(
      (existing ?? []).filter((t) => t.notes === `auto:outreach:${today}`).map((t) => t.lead_id),
    );
    const batch = (candidates ?? [])
      .filter(
        (l) =>
          sanitizeEmail(l.email) &&
          !isBlocked({ business_name: l.business_name, email: l.email }) &&
          !busy.has(l.id) &&
          !handledToday.has(l.id),
      )
      .sort((a, b) => (a.priority === "high" ? -1 : 0) - (b.priority === "high" ? -1 : 0))
      .slice(0, 5 - activeOutreach)
      .map((l) => ({
        org_id: orgId,
        lead_id: l.id,
        title: `Email ${l.business_name}`,
        task_type: "email" as const,
        priority: l.priority,
        status: "open" as const,
        due_date: new Date().toISOString(),
        notes: `auto:outreach:${today}`,
        created_by: userId,
        is_demo: false,
      }));
    if (!batch.length) return { created: 0 };
    const { error } = await supabase.from("tasks").insert(batch);
    if (error) throw new Error(error.message);
    return { created: batch.length };
  });

// A route is only "scheduled" after the user saves it, never merely when
// viewing a suggested itinerary. IDs are checked against the caller's org.
export const scheduleDayRoute = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ lead_ids: z.array(z.string().uuid()).min(1).max(10) }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { data: memberships, error: memberError } = await supabase
      .from("organization_members")
      .select("org_id")
      .eq("user_id", userId)
      .limit(1);
    if (memberError) throw new Error(memberError.message);
    const orgId = memberships?.[0]?.org_id;
    if (!orgId) throw new Error("No organization selected");
    const today = new Date().toISOString().slice(0, 10);
    const [{ data: stops, error: stopsError }, { data: existing, error: tasksError }] =
      await Promise.all([
        supabase
          .from("leads")
          .select("id, business_name")
          .eq("org_id", orgId)
          .is("deleted_at", null)
          .in("id", data.lead_ids),
        supabase
          .from("tasks")
          .select("lead_id, notes")
          .eq("org_id", orgId)
          .eq("created_by", userId)
          .eq("notes", `auto:route:${today}`)
          .limit(100),
      ]);
    if (stopsError) throw new Error(stopsError.message);
    if (tasksError) throw new Error(tasksError.message);
    const byId = new Map((stops ?? []).map((s) => [s.id, s]));
    const scheduled = new Set((existing ?? []).map((t) => t.lead_id));
    const batch = data.lead_ids
      .filter((id) => byId.has(id) && !scheduled.has(id))
      .map((id) => ({
        org_id: orgId,
        lead_id: id,
        title: `Visit ${byId.get(id)?.business_name ?? "store"}`,
        task_type: "visit_store" as const,
        priority: "high" as const,
        status: "open" as const,
        due_date: new Date().toISOString(),
        notes: `auto:route:${today}`,
        created_by: userId,
        is_demo: false,
      }));
    if (!batch.length) return { created: 0 };
    const { error } = await supabase.from("tasks").insert(batch);
    if (error) throw new Error(error.message);
    return { created: batch.length };
  });
