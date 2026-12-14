import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logActivity } from "@/lib/activity";
import { isBlocked } from "@/lib/blocklist";
import { sanitizeEmail } from "@/lib/email-sanitize";

import type { Database } from "@/integrations/supabase/types";
import {
  ACTIVE_STATUSES,
  CONTACTED_STATUSES,
  PIPELINE_STAGES,
  STATUS_LABEL,
  type LeadStatus,
} from "@/lib/crm-constants";

const leadStatusValues = PIPELINE_STAGES.map((s) => s.value) as [LeadStatus, ...LeadStatus[]];

const businessTypeValues = [
  "dispensary",
  "smoke_shop",
  "cultivator",
  "processor",
  "manufacturer",
  "distributor",
  "other",
] as const;

const priorityValues = ["low", "medium", "high"] as const;

// ---- Current user context (profile + primary org + subscription) ----
export const getMyContext = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;

    const [{ data: profile }, { data: memberships }, { data: roles }] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
      supabase
        .from("organization_members")
        .select("role, org_id, organizations(id, name, industry, subscription_tier, usage_limits)")
        .eq("user_id", userId),
      supabase.from("user_roles").select("role").eq("user_id", userId),
    ]);

    const orgs = (memberships ?? []).map((m) => {
      const org = m.organizations as {
        name?: string;
        industry?: string;
        subscription_tier?: string;
        usage_limits?: Record<string, number>;
      } | null;
      return {
        id: m.org_id,
        role: m.role,
        name: org?.name ?? "Workspace",
        industry: org?.industry ?? "dispensary",
        subscription_tier: org?.subscription_tier ?? "free",
        usage_limits: org?.usage_limits ?? {},
      };
    });

    return {
      profile,
      orgs,
      currentOrgId: orgs[0]?.id ?? null,
      isPlatformAdmin: (roles ?? []).some((r) => r.role === "admin"),
    };
  });

// ---- Leads list ----
export const getLeads = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    // PostgREST caps a single query at 1000 rows. Get the total first, then
    // fetch every page in parallel instead of one after another.
    type LeadRow = Database["public"]["Tables"]["leads"]["Row"];
    const PAGE = 1000;
    const { count, error: countError } = await supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .is("deleted_at", null);
    if (countError) throw new Error(countError.message);
    const pages = Math.min(Math.max(1, Math.ceil((count ?? 0) / PAGE)), 20);
    const results = await Promise.all(
      Array.from({ length: pages }, (_, i) =>
        supabase
          .from("leads")
          // Lists skip detail-only columns (products_sold,
          // google_place_id, email_scanned_at); the lead detail page loads them.
          .select(
            "id,org_id,created_by,business_name,business_type,owner_name,buyer_name,manager_name,email,phone,website,instagram,facebook,linkedin,address,city,state,zip,license_number,tags,priority,status,estimated_revenue,notes,logo_url,last_contact_at,next_follow_up,deleted_at,created_at,updated_at,is_demo,source,rating,review_count,latitude,longitude,custom_fields",
          )
          .is("deleted_at", null)
          .order("updated_at", { ascending: false })
          .order("id", { ascending: true })
          .range(i * PAGE, i * PAGE + PAGE - 1),
      ),
    );
    const seen = new Set<string>();
    const all: LeadRow[] = [];
    for (const { data, error } of results) {
      if (error) throw new Error(error.message);
      for (const row of (data ?? []) as LeadRow[]) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        all.push(row);
      }
    }
    return all;
  });

// ---- Single lead detail (with notes, tasks, contacts, activity) ----
export const getLead = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { data: lead, error } = await supabase
      .from("leads")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!lead) throw new Error("Lead not found");

    const [{ data: notes }, { data: tasks }, { data: contacts }, { data: activity }] =
      await Promise.all([
        supabase
          .from("notes")
          .select("*")
          .eq("lead_id", data.id)
          .order("is_pinned", { ascending: false })
          .order("created_at", { ascending: false }),
        supabase
          .from("tasks")
          .select("*")
          .eq("lead_id", data.id)
          .order("due_date", { ascending: true, nullsFirst: false }),
        supabase
          .from("contacts")
          .select("*")
          .eq("lead_id", data.id)
          .order("created_at", { ascending: true }),
        supabase
          .from("activity_logs")
          .select("*")
          .eq("lead_id", data.id)
          .order("created_at", { ascending: false })
          .limit(50),
      ]);

    return {
      lead,
      notes: notes ?? [],
      tasks: tasks ?? [],
      contacts: contacts ?? [],
      activity: activity ?? [],
    };
  });

// ---- Dashboard analytics ----
export const getDashboardData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    // Page through every lead — PostgREST caps a single query at 1000 rows.
    type LeadLite = {
      id: string;
      status: string;
      priority: string | null;
      business_type: string;
      estimated_revenue: number | null;
      next_follow_up: string | null;
      last_contact_at: string | null;
      created_at: string;
    };
    const leads: LeadLite[] = [];
    const PAGE = 1000;
    for (let i = 0; i < 40; i++) {
      const fromIdx = i * PAGE;
      const { data: batch, error: batchErr } = await supabase
        .from("leads")
        .select(
          "id, status, priority, business_type, estimated_revenue, next_follow_up, last_contact_at, created_at",
        )
        .is("deleted_at", null)
        .eq("is_demo", false)
        .order("created_at", { ascending: false })
        .range(fromIdx, fromIdx + PAGE - 1);
      if (batchErr) throw new Error(batchErr.message);
      const rows = (batch ?? []) as LeadLite[];
      leads.push(...rows);
      if (rows.length < PAGE) break;
    }
    const [{ data: taskRows }, { data: activityRows }] = await Promise.all([
      supabase
        .from("tasks")
        .select("id, title, status, due_date, lead_id, task_type, priority")
        .eq("is_demo", false)
        .neq("status", "cancelled"),
      supabase
        .from("activity_logs")
        .select("id, action, detail, created_at, lead_id")
        .order("created_at", { ascending: false })
        .limit(12),
    ]);
    const liveLeadIds = new Set(leads.map((lead) => lead.id));
    const tasks = (taskRows ?? []).filter((task) => !task.lead_id || liveLeadIds.has(task.lead_id));

    const total = leads.length;
    const newLeads = leads.filter((l) => l.status === "new_lead").length;
    const active = leads.filter((l) => ACTIVE_STATUSES.includes(l.status as LeadStatus)).length;
    const contacted = leads.filter((l) =>
      CONTACTED_STATUSES.includes(l.status as LeadStatus),
    ).length;
    const interested = leads.filter(
      (l) => l.status === "interested" || l.status === "replied",
    ).length;
    const negotiating = leads.filter((l) => l.status === "negotiating").length;
    const replied = leads.filter((l) => l.status === "replied").length;
    const bounced = leads.filter((l) => l.status === "bounced").length;
    const won = leads.filter((l) => l.status === "customer").length;
    const lost = leads.filter((l) => l.status === "closed_lost").length;
    const meetings = leads.filter((l) => l.status === "meeting_scheduled").length;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const followUpsToday = leads.filter((l) => {
      if (!l.next_follow_up) return false;
      const d = new Date(l.next_follow_up);
      return d >= today && d < tomorrow;
    }).length;

    const openTasks = tasks.filter((t) => t.status === "open");
    const tasksDueToday = openTasks.filter((t) => {
      if (!t.due_date) return false;
      const d = new Date(t.due_date);
      return d >= today && d < tomorrow;
    });
    const overdueTasks = openTasks.filter((t) => t.due_date && new Date(t.due_date) < today);
    const upcomingTasks = openTasks.filter((t) => t.due_date && new Date(t.due_date) >= tomorrow);

    const pipelineValue = leads
      .filter((l) => l.status !== "closed_lost")
      .reduce((sum, l) => sum + Number(l.estimated_revenue ?? 0), 0);
    const wonRevenue = leads
      .filter((l) => l.status === "customer")
      .reduce((sum, l) => sum + Number(l.estimated_revenue ?? 0), 0);
    const conversionRate = total > 0 ? (won / total) * 100 : 0;

    const byStage = PIPELINE_STAGES.map((stage) => {
      const stageLeads = leads.filter((l) => l.status === stage.value);
      return {
        stage: stage.value,
        label: stage.label,
        count: stageLeads.length,
        value: stageLeads.reduce((s, l) => s + Number(l.estimated_revenue ?? 0), 0),
      };
    });
    const funnel = byStage.filter((s) => s.stage !== "closed_lost");

    const weeks: { label: string; outreach: number; followups: number }[] = [];
    for (let i = 7; i >= 0; i--) {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      start.setDate(start.getDate() - i * 7 - 6);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      const outreach = leads.filter(
        (l) =>
          l.last_contact_at &&
          new Date(l.last_contact_at) >= start &&
          new Date(l.last_contact_at) < end,
      ).length;
      const followups = leads.filter(
        (l) => l.created_at && new Date(l.created_at) >= start && new Date(l.created_at) < end,
      ).length;
      weeks.push({
        label: start.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        }),
        outreach,
        followups,
      });
    }

    return {
      kpis: {
        total,
        newLeads,
        active,
        contacted,
        interested,
        negotiating,
        replied,
        bounced,
        followUpsToday,
        meetings,
        won,
        lost,
        conversionRate,
        pipelineValue,
        wonRevenue,
        tasksDueToday: tasksDueToday.length,
        overdueTasks: overdueTasks.length,
        upcomingTasks: upcomingTasks.length,
      },

      byStage,
      funnel,
      weeks,
      tasksDueToday,
      overdueTasks,
      upcomingTasks: upcomingTasks.slice(0, 8),
      recentActivity: (activityRows ?? []).filter(
        (row) => !row.lead_id || liveLeadIds.has(row.lead_id),
      ),
    };
  });

// ---- Update lead status (pipeline drag) ----
export const updateLeadStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().uuid(), status: z.enum(leadStatusValues) }).parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { data: current } = await supabase
      .from("leads")
      .select("org_id, status, business_name")
      .eq("id", data.id)
      .maybeSingle();

    const patch: { status: LeadStatus; last_contact_at?: string } = {
      status: data.status,
    };
    if (CONTACTED_STATUSES.includes(data.status)) {
      patch.last_contact_at = new Date().toISOString();
    }
    const { error } = await supabase.from("leads").update(patch).eq("id", data.id);
    if (error) throw new Error(error.message);

    if (current && current.status !== data.status) {
      await logActivity(supabase, {
        org_id: current.org_id,
        lead_id: data.id,
        actor_id: userId,
        action: "stage_changed",
        detail: `${STATUS_LABEL[current.status as LeadStatus]} → ${STATUS_LABEL[data.status]}`,
      });
    }
    return { ok: true };
  });

// ---- Log a cold call and move the lead into "Contacted" ----
export const logCall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { data: current } = await supabase
      .from("leads")
      .select("org_id, status, business_name")
      .eq("id", data.id)
      .maybeSingle();
    if (!current) throw new Error("Lead not found");

    const patch: { last_contact_at: string; status?: LeadStatus } = {
      last_contact_at: new Date().toISOString(),
    };
    if (["new_lead", "researching", "ready_to_contact"].includes(current.status)) {
      patch.status = "contacted";
    }
    const { error } = await supabase.from("leads").update(patch).eq("id", data.id);
    if (error) throw new Error(error.message);

    await logActivity(supabase, {
      org_id: current.org_id,
      lead_id: data.id,
      actor_id: userId,
      action: "call_made",
      detail: `Called ${current.business_name}`,
    });
    return { ok: true };
  });

// ---- Undo a logged cold call (removes it from recent activity) ----
export const unlogCall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { error } = await supabase
      .from("activity_logs")
      .delete()
      .eq("lead_id", data.id)
      .eq("action", "call_made");
    if (error) throw new Error(error.message);

    // If logging the call had pushed this lead into "Contacted", pull it back
    // out of the pipeline stage now that the call is unlogged.
    const { data: current } = await supabase
      .from("leads")
      .select("status")
      .eq("id", data.id)
      .maybeSingle();
    if (current?.status === "contacted") {
      await supabase.from("leads").update({ status: "new_lead" }).eq("id", data.id);
    }
    return { ok: true };
  });

// ---- Which leads have already been emailed / called (persists UI state) ----
export const getOutreachActivity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    type OutreachActivityRow = {
      lead_id: string | null;
      action: string;
      detail: string | null;
    };
    const rows: OutreachActivityRow[] = [];
    const pageSize = 1000;
    for (let page = 0; ; page++) {
      const from = page * pageSize;
      const { data, error } = await context.supabase
        .from("activity_logs")
        .select("lead_id, action, detail")
        .in("action", ["email_sent", "call_made"])
        .not("lead_id", "is", null)
        .order("created_at", { ascending: false })
        .range(from, from + pageSize - 1);
      if (error) throw new Error(error.message);
      const batch = (data ?? []) as OutreachActivityRow[];
      rows.push(...batch);
      if (batch.length < pageSize) break;
    }
    const emailedLeadIds: string[] = [];
    const calledLeadIds: string[] = [];
    const emailedAddresses: string[] = [];
    for (const row of rows) {
      if (!row.lead_id) continue;
      if (row.action === "email_sent") {
        emailedLeadIds.push(row.lead_id);
        // "subject → to@address" — extract the recipient for cross-lead dedupe.
        const m = (row.detail ?? "").match(/→\s*([^\s]+@[^\s]+)/);
        if (m) emailedAddresses.push(m[1].trim().toLowerCase());
      } else if (row.action === "call_made") calledLeadIds.push(row.lead_id);
    }
    return {
      emailedLeadIds: [...new Set(emailedLeadIds)],
      calledLeadIds: [...new Set(calledLeadIds)],
      emailedAddresses: [...new Set(emailedAddresses)],
    };
  });

const leadInputSchema = z.object({
  business_name: z.string().min(1).max(200),
  business_type: z.enum(businessTypeValues),
  owner_name: z.string().max(120).optional().nullable(),
  buyer_name: z.string().max(120).optional().nullable(),
  email: z.string().email().max(255).optional().or(z.literal("")).nullable(),
  phone: z.string().max(40).optional().nullable(),
  website: z.string().max(255).optional().nullable(),
  instagram: z.string().max(120).optional().nullable(),
  facebook: z.string().max(200).optional().nullable(),
  linkedin: z.string().max(200).optional().nullable(),
  manager_name: z.string().max(120).optional().nullable(),
  address: z.string().max(255).optional().nullable(),
  city: z.string().max(120).optional().nullable(),
  state: z.string().max(60).optional().nullable(),
  zip: z.string().max(20).optional().nullable(),
  license_number: z.string().max(80).optional().nullable(),
  tags: z.array(z.string().max(40)).optional(),
  priority: z.enum(priorityValues).default("medium"),
  status: z.enum(leadStatusValues).default("new_lead"),
  estimated_revenue: z.number().min(0).default(0),
  notes: z.string().max(5000).optional().nullable(),
  next_follow_up: z.string().optional().nullable(),
  last_contact_at: z.string().optional().nullable(),
});

// ---- Create lead ----
export const createLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    leadInputSchema.extend({ org_id: z.string().uuid() }).parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { org_id, ...fields } = data;
    if (isBlocked({ business_name: fields.business_name, email: fields.email })) {
      throw new Error("This business is permanently blocked and cannot be added.");
    }
    const { data: row, error } = await supabase
      .from("leads")

      .insert({
        ...fields,
        tags: fields.tags ?? [],
        org_id,
        created_by: userId,
        is_demo: false,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);

    await logActivity(supabase, {
      org_id,
      lead_id: row.id,
      actor_id: userId,
      action: "lead_created",
      detail: row.business_name,
    });
    return row;
  });

// ---- Update lead ----
export const updateLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    leadInputSchema.partial().extend({ id: z.string().uuid() }).parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { id, ...fields } = data;

    const { data: before } = await supabase
      .from("leads")
      .select("tags, next_follow_up")
      .eq("id", id)
      .maybeSingle();

    const { data: row, error } = await supabase
      .from("leads")
      .update(fields)
      .eq("id", id)
      .select()
      .single();
    if (error) throw new Error(error.message);

    // Granular activity events.
    const beforeTags = new Set(before?.tags ?? []);
    const afterTags = new Set(row.tags ?? []);
    const added = [...afterTags].filter((t) => !beforeTags.has(t));
    const removed = [...beforeTags].filter((t) => !afterTags.has(t));
    if (added.length) {
      await logActivity(supabase, {
        org_id: row.org_id,
        lead_id: id,
        actor_id: userId,
        action: "tag_added",
        detail: added.join(", "),
      });
    }
    if (removed.length) {
      await logActivity(supabase, {
        org_id: row.org_id,
        lead_id: id,
        actor_id: userId,
        action: "tag_removed",
        detail: removed.join(", "),
      });
    }
    if (
      "next_follow_up" in fields &&
      fields.next_follow_up &&
      fields.next_follow_up !== before?.next_follow_up
    ) {
      await logActivity(supabase, {
        org_id: row.org_id,
        lead_id: id,
        actor_id: userId,
        action: "follow_up_scheduled",
        detail: null,
      });
    }
    await logActivity(supabase, {
      org_id: row.org_id,
      lead_id: id,
      actor_id: userId,
      action: "lead_updated",
      detail: row.business_name,
    });
    return row;
  });

// ---- Server-side paginated / filtered leads query (scales to 10k+) ----
export const queryLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        q: z.string().max(120).optional(),
        status: z.enum(leadStatusValues).optional(),
        business_type: z.enum(businessTypeValues).optional(),
        priority: z.enum(priorityValues).optional(),
        state: z.string().max(60).optional(),
        tag: z.string().max(40).optional(),
        page: z.number().int().min(0).default(0),
        page_size: z.number().int().min(1).max(200).default(50),
        sort: z
          .enum(["updated_at", "created_at", "business_name", "estimated_revenue"])
          .default("updated_at"),
        ascending: z.boolean().default(false),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const from = data.page * data.page_size;
    const to = from + data.page_size - 1;

    let query = supabase.from("leads").select("*", { count: "exact" }).is("deleted_at", null);

    if (data.status) query = query.eq("status", data.status);
    if (data.business_type) query = query.eq("business_type", data.business_type);
    if (data.priority) query = query.eq("priority", data.priority);
    if (data.state) query = query.eq("state", data.state);
    if (data.tag) query = query.contains("tags", [data.tag]);
    if (data.q && data.q.trim().length > 0) {
      const like = `%${data.q.trim().replace(/[%_]/g, "")}%`;
      query = query.or(
        [
          `business_name.ilike.${like}`,
          `email.ilike.${like}`,
          `phone.ilike.${like}`,
          `city.ilike.${like}`,
          `state.ilike.${like}`,
          `license_number.ilike.${like}`,
        ].join(","),
      );
    }

    const {
      data: rows,
      error,
      count,
    } = await query.order(data.sort, { ascending: data.ascending }).range(from, to);
    if (error) throw new Error(error.message);
    return { rows: rows ?? [], total: count ?? 0, page: data.page, page_size: data.page_size };
  });

// ---- Archive (soft delete) lead ----
export const archiveLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { data: current } = await supabase
      .from("leads")
      .select("org_id, business_name")
      .eq("id", data.id)
      .maybeSingle();
    const { error } = await supabase
      .from("leads")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    if (current) {
      await logActivity(supabase, {
        org_id: current.org_id,
        lead_id: data.id,
        actor_id: userId,
        action: "lead_archived",
        detail: current.business_name,
      });
    }
    return { ok: true };
  });

// ---- Bulk import leads (with duplicate detection) ----
export const importLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        org_id: z.string().uuid(),
        rows: z.array(leadInputSchema.partial({ business_type: true })).max(2000),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { org_id, rows } = data;

    const existing: { business_name: string; email: string | null; phone: string | null }[] = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data: page, error } = await supabase
        .from("leads")
        .select("business_name, email, phone")
        .eq("org_id", org_id)
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (error || !page)
        throw new Error("Could not check for duplicate leads. Nothing was imported.");
      existing.push(...page);
      if (page.length < pageSize) break;
    }

    const seenName = new Set(existing.map((l) => (l.business_name ?? "").toLowerCase().trim()));
    const seenEmail = new Set(
      (existing ?? []).map((l) => (l.email ?? "").toLowerCase().trim()).filter(Boolean),
    );
    const seenPhone = new Set(
      (existing ?? []).map((l) => (l.phone ?? "").replace(/\D/g, "")).filter(Boolean),
    );

    let imported = 0;
    let duplicates = 0;
    const errors: { row: number; reason: string }[] = [];
    type LeadInsert = Database["public"]["Tables"]["leads"]["Insert"];
    const toInsert: LeadInsert[] = [];

    rows.forEach((r, i) => {
      const name = (r.business_name ?? "").trim();
      if (!name) {
        errors.push({ row: i + 1, reason: "Missing business name" });
        return;
      }
      if (isBlocked({ business_name: name, email: r.email })) {
        errors.push({ row: i + 1, reason: "Blocked business" });
        return;
      }

      const nameKey = name.toLowerCase();
      const emailKey = (r.email ?? "").toLowerCase().trim();
      const phoneKey = (r.phone ?? "").replace(/\D/g, "");
      if (
        seenName.has(nameKey) ||
        (emailKey && seenEmail.has(emailKey)) ||
        (phoneKey && seenPhone.has(phoneKey))
      ) {
        duplicates++;
        return;
      }
      seenName.add(nameKey);
      if (emailKey) seenEmail.add(emailKey);
      if (phoneKey) seenPhone.add(phoneKey);
      toInsert.push({
        org_id,
        created_by: userId,
        business_name: name,
        business_type: r.business_type ?? "dispensary",
        owner_name: r.owner_name ?? null,
        email: sanitizeEmail(r.email),
        phone: r.phone ?? null,
        website: r.website ?? null,
        instagram: r.instagram ?? null,
        address: r.address ?? null,
        city: r.city ?? null,
        state: r.state ?? null,
        zip: r.zip ?? null,
        license_number: r.license_number ?? null,
        tags: r.tags ?? [],
        priority: r.priority ?? "medium",
        status: r.status ?? "new_lead",
        estimated_revenue: r.estimated_revenue ?? 0,
        notes: r.notes ?? null,
        is_demo: false,
      });
      imported++;
    });

    if (toInsert.length > 0) {
      const { error } = await supabase.from("leads").insert(toInsert);
      if (error) throw new Error(error.message);
    }
    return { imported, duplicates, errors };
  });

// ---- Remove all demo data for the workspace ----
export const removeDemoData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    await Promise.all([
      supabase.from("tasks").delete().eq("is_demo", true),
      supabase.from("notes").delete().eq("is_demo", true),
      supabase.from("contacts").delete().eq("is_demo", true),
      supabase.from("email_templates").delete().eq("is_demo", true),
    ]);
    const { error } = await supabase.from("leads").delete().eq("is_demo", true);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---- Generic event logger (e.g. email copied) ----
export const logEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        org_id: z.string().uuid(),
        lead_id: z.string().uuid().optional().nullable(),
        action: z.enum(["email_copied"]),
        detail: z.string().max(200).optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    await logActivity(supabase, {
      org_id: data.org_id,
      lead_id: data.lead_id ?? null,
      actor_id: userId,
      action: data.action,
      detail: data.detail ?? null,
    });
    return { ok: true };
  });

export type CrmNotification = {
  id: string;
  kind: "hot" | "follow_up" | "overdue" | "due_today" | "no_contact" | "digest" | "encouragement";
  title: string;
  detail: string;
  lead_id: string | null;
  when: string | null;
  tone: "info" | "warning" | "success";
};

// ---- Notification center feed (reminders, follow-ups, alerts, prompts) ----
export const getNotifications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CrmNotification[]> => {
    const { supabase } = context;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const weekAgo = new Date(today);
    weekAgo.setDate(weekAgo.getDate() - 7);

    const [{ data: leadRows }, { data: taskRows }] = await Promise.all([
      supabase
        .from("leads")
        .select(
          "id, business_name, status, next_follow_up, last_contact_at, created_at, updated_at, source",
        )
        .is("deleted_at", null),
      supabase.from("tasks").select("id, title, status, due_date, lead_id").eq("status", "open"),
    ]);

    const leads = leadRows ?? [];
    const tasks = taskRows ?? [];
    const out: CrmNotification[] = [];

    // Hot leads: warmed up in the last 48 hours — speed-to-lead matters most.
    const HOT: Record<string, string> = {
      replied: "Just replied — answer within the hour",
      meeting_scheduled: "Meeting set — prep and confirm",
      negotiating: "Negotiating — keep the momentum",
    };
    leads
      .filter(
        (l) =>
          HOT[l.status] && l.updated_at && Date.now() - +new Date(l.updated_at) < 48 * 3600 * 1000,
      )
      .sort((a, b) => +new Date(b.updated_at!) - +new Date(a.updated_at!))
      .slice(0, 5)
      .forEach((l) => {
        out.push({
          id: `hot-${l.id}`,
          kind: "hot",
          title: `🔥 ${l.business_name}`,
          detail: HOT[l.status],
          lead_id: l.id,
          when: l.updated_at,
          tone: "warning",
        });
      });

    // Leads ready for follow-up (due today or earlier)
    const followUpReady = leads.filter(
      (l) => l.next_follow_up && new Date(l.next_follow_up) < tomorrow,
    );
    if (followUpReady.length > 0) {
      out.push({
        id: "digest-followups",
        kind: "digest",
        title: `${followUpReady.length} lead${followUpReady.length === 1 ? "" : "s"} ready for follow-up`,
        detail: "Reach out before they go cold.",
        lead_id: null,
        when: null,
        tone: "warning",
      });
    }
    followUpReady.slice(0, 6).forEach((l) => {
      out.push({
        id: `fu-${l.id}`,
        kind: "follow_up",
        title: l.business_name,
        detail: "Follow-up due",
        lead_id: l.id,
        when: l.next_follow_up,
        tone: "warning",
      });
    });

    // Overdue tasks
    const overdue = tasks.filter((t) => t.due_date && new Date(t.due_date) < today);
    overdue.slice(0, 6).forEach((t) => {
      out.push({
        id: `task-od-${t.id}`,
        kind: "overdue",
        title: t.title,
        detail: "A little past due — knock it out when you can",
        lead_id: t.lead_id,
        when: t.due_date,
        tone: "info",
      });
    });

    // Tasks due today
    const dueToday = tasks.filter(
      (t) => t.due_date && new Date(t.due_date) >= today && new Date(t.due_date) < tomorrow,
    );
    dueToday.slice(0, 6).forEach((t) => {
      out.push({
        id: `task-td-${t.id}`,
        kind: "due_today",
        title: t.title,
        detail: "Due",
        lead_id: t.lead_id,
        when: t.due_date,
        tone: "info",
      });
    });

    // Newly added leads this week (encouragement / progress)
    const savedThisWeek = leads.filter(
      (l) => l.created_at && new Date(l.created_at) >= weekAgo,
    ).length;
    if (savedThisWeek > 0) {
      out.push({
        id: "digest-saved",
        kind: "encouragement",
        title: `You added ${savedThisWeek} lead${savedThisWeek === 1 ? "" : "s"} this week`,
        detail: "Momentum is building — keep the pipeline full.",
        lead_id: null,
        when: null,
        tone: "success",
      });
    }

    // Active leads with no contact logged yet
    const uncontacted = leads.filter(
      (l) =>
        !l.last_contact_at && ["new_lead", "ready_to_contact", "researching"].includes(l.status),
    );
    if (uncontacted.length > 0) {
      out.push({
        id: "digest-uncontacted",
        kind: "no_contact",
        title: `${uncontacted.length} lead${uncontacted.length === 1 ? "" : "s"} waiting for first contact`,
        detail: "Draft an intro email to get the conversation started.",
        lead_id: uncontacted[0].id,
        when: null,
        tone: "info",
      });
    }

    if (out.length === 0) {
      out.push({
        id: "all-clear",
        kind: "encouragement",
        title: "You're all caught up",
        detail: "Nothing waiting on you right now. Nice work.",
        lead_id: null,
        when: null,
        tone: "success",
      });
    }

    return out;
  });

// ---- Paginated feed of every email you've sent (activity_logs, action=email_sent) ----
export const getSentEmails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        page: z.number().int().min(0).default(0),
        pageSize: z.number().int().min(1).max(100).default(25),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    // Pull all email_sent activity in chunks so we can rank globally by
    // interest tier, not just within a single page.
    type Row = {
      id: string;
      lead_id: string | null;
      detail: string | null;
      created_at: string;
      actor_id: string | null;
    };
    const all: Row[] = [];
    const CHUNK = 1000;
    for (let offset = 0; ; offset += CHUNK) {
      const { data: rows, error } = await supabase
        .from("activity_logs")
        .select("id, lead_id, detail, created_at, actor_id")
        .eq("action", "email_sent")
        .order("created_at", { ascending: false })
        .range(offset, offset + CHUNK - 1);
      if (error) throw new Error(error.message);
      const batch = (rows ?? []) as Row[];
      all.push(...batch);
      if (batch.length < CHUNK) break;
    }
    // Dedupe by lead_id, keep newest send. Rows w/o lead_id keep their own id.
    const seen = new Set<string>();
    const deduped: Row[] = [];
    for (const r of all) {
      const key = r.lead_id ?? `noLead:${r.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(r);
    }
    const ids = Array.from(new Set(deduped.map((r) => r.lead_id).filter(Boolean))) as string[];
    type LeadLite = {
      id: string;
      business_name: string;
      email: string | null;
      status: string;
    };
    const leadMap: Record<string, LeadLite> = {};
    if (ids.length) {
      // Chunk the IN() to stay within safe URL length.
      for (let i = 0; i < ids.length; i += 200) {
        const slice = ids.slice(i, i + 200);
        const { data: ls } = await supabase
          .from("leads")
          .select("id, business_name, email, status")
          .in("id", slice);
        for (const l of (ls ?? []) as LeadLite[]) leadMap[l.id] = l;
      }
    }
    const tierRank = (status: string | undefined | null): number => {
      switch (status) {
        case "meeting_scheduled":
          return 0;
        case "negotiating":
          return 1;
        case "interested":
          return 2;
        case "replied":
          return 3;
        case "customer":
          return 4; // treat as high-interest signal
        case "bounced":
          return 8;
        case "closed_lost":
        case "lost":
          return 9;
        default:
          return 5;
      }
    };
    const sorted = deduped
      .map((r) => ({ row: r, lead: r.lead_id ? (leadMap[r.lead_id] ?? null) : null }))
      .sort((a, b) => {
        const ra = tierRank(a.lead?.status);
        const rb = tierRank(b.lead?.status);
        if (ra !== rb) return ra - rb;
        return a.row.created_at < b.row.created_at ? 1 : -1;
      });
    const total = sorted.length;
    const from = data.page * data.pageSize;
    const to = from + data.pageSize;
    const pageItems = sorted.slice(from, to).map(({ row, lead }) => ({
      ...row,
      lead,
    }));
    return {
      items: pageItems,
      total,
      page: data.page,
      pageSize: data.pageSize,
    };
  });

// ---- Archived stores (soft-deleted) ----
export const getArchivedLeads = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("leads")
      .select("id,business_name,city,state,status,deleted_at")
      .not("deleted_at", "is", null)
      .order("deleted_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const restoreLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase
      .from("leads")
      .update({ deleted_at: null })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
