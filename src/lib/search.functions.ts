import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Fast global search across leads, notes, and tasks.
export const globalSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ q: z.string().max(120) }).parse(data))
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const term = data.q.trim();
    if (term.length < 2) {
      return { leads: [], notes: [], tasks: [] };
    }
    const like = `%${term.replace(/[%_]/g, "")}%`;

    const [{ data: leads }, { data: notes }, { data: tasks }] = await Promise.all([
      supabase
        .from("leads")
        .select("id, business_name, city, state, phone, website, status, tags")
        .is("deleted_at", null)
        .or(
          [
            `business_name.ilike.${like}`,
            `city.ilike.${like}`,
            `state.ilike.${like}`,
            `phone.ilike.${like}`,
            `website.ilike.${like}`,
            `email.ilike.${like}`,
          ].join(","),
        )
        .limit(15),
      supabase.from("notes").select("id, lead_id, body, created_at").ilike("body", like).limit(8),
      supabase
        .from("tasks")
        .select("id, lead_id, title, status, due_date")
        .ilike("title", like)
        .limit(8),
    ]);

    // Also match leads by tag (array contains).
    const { data: tagLeads } = await supabase
      .from("leads")
      .select("id, business_name, city, state, phone, website, status, tags")
      .is("deleted_at", null)
      .contains("tags", [term])
      .limit(10);

    const map = new Map<string, NonNullable<typeof leads>[number]>();
    [...(leads ?? []), ...(tagLeads ?? [])].forEach((l) => map.set(l.id, l));

    return {
      leads: Array.from(map.values()).slice(0, 20),
      notes: notes ?? [],
      tasks: tasks ?? [],
    };
  });
