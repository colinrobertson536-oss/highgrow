import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logActivity } from "@/lib/activity";

// --- normalizers (client-safe pure helpers) ---
export function normName(s?: string | null) {
  return (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}
export function normPhone(s?: string | null) {
  return (s ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
}
export function normWeb(s?: string | null) {
  return (s ?? "")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "")
    .split(/[?#]/)[0];
}
export function normAddr(s?: string | null) {
  return (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

type MatchReason = "name" | "phone" | "website" | "address" | "place_id";

// Find likely duplicates of a candidate lead across name/phone/website/address/place id.
export const checkDuplicates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        exclude_id: z.string().uuid().optional().nullable(),
        business_name: z.string().optional().nullable(),
        phone: z.string().optional().nullable(),
        website: z.string().optional().nullable(),
        address: z.string().optional().nullable(),
        google_place_id: z.string().optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase } = context;
    const { data: rows } = await supabase
      .from("leads")
      .select("id, business_name, phone, website, address, city, state, status, google_place_id")
      .is("deleted_at", null)
      .limit(5000);

    const cName = normName(data.business_name);
    const cPhone = normPhone(data.phone);
    const cWeb = normWeb(data.website);
    const cAddr = normAddr(data.address);
    const cPid = data.google_place_id ?? "";

    const matches: {
      id: string;
      business_name: string;
      city: string | null;
      state: string | null;
      status: string;
      reasons: MatchReason[];
    }[] = [];

    for (const r of rows ?? []) {
      if (data.exclude_id && r.id === data.exclude_id) continue;
      const reasons: MatchReason[] = [];
      if (cPid && r.google_place_id === cPid) reasons.push("place_id");
      if (cName && normName(r.business_name) === cName) reasons.push("name");
      if (cPhone && normPhone(r.phone) === cPhone) reasons.push("phone");
      if (cWeb && normWeb(r.website) === cWeb) reasons.push("website");
      if (cAddr && normAddr(r.address) === cAddr) reasons.push("address");
      if (reasons.length > 0) {
        matches.push({
          id: r.id,
          business_name: r.business_name,
          city: r.city,
          state: r.state,
          status: r.status,
          reasons,
        });
      }
    }
    return { matches };
  });

// Merge a source lead into a target lead: move all child records, union tags,
// backfill empty target fields, then remove the source.
export const mergeLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        target_id: z.string().uuid(),
        source_id: z.string().uuid(),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    if (data.target_id === data.source_id) throw new Error("Cannot merge a lead into itself");

    const [{ data: target }, { data: source }] = await Promise.all([
      supabase.from("leads").select("*").eq("id", data.target_id).maybeSingle(),
      supabase.from("leads").select("*").eq("id", data.source_id).maybeSingle(),
    ]);
    if (!target || !source) throw new Error("Lead not found");

    // Reassign child records to the target lead.
    await Promise.all([
      supabase.from("notes").update({ lead_id: data.target_id }).eq("lead_id", data.source_id),
      supabase.from("tasks").update({ lead_id: data.target_id }).eq("lead_id", data.source_id),
      supabase.from("contacts").update({ lead_id: data.target_id }).eq("lead_id", data.source_id),
      supabase
        .from("attachments")
        .update({ lead_id: data.target_id })
        .eq("lead_id", data.source_id),
      supabase
        .from("activity_logs")
        .update({ lead_id: data.target_id })
        .eq("lead_id", data.source_id),
    ]);

    // Backfill empty target fields from source + union tags.
    const backfillKeys = [
      "owner_name",
      "buyer_name",
      "manager_name",
      "email",
      "phone",
      "website",
      "instagram",
      "facebook",
      "linkedin",
      "address",
      "city",
      "state",
      "zip",
      "license_number",
      "products_sold",
      "logo_url",
      "rating",
      "review_count",
      "latitude",
      "longitude",
      "google_place_id",
      "next_follow_up",
      "last_contact_at",
    ] as const;
    const patch: Record<string, unknown> = {};
    for (const k of backfillKeys) {
      const tv = (target as Record<string, unknown>)[k];
      const sv = (source as Record<string, unknown>)[k];
      if ((tv === null || tv === undefined || tv === "") && sv != null && sv !== "") {
        patch[k] = sv;
      }
    }
    const mergedTags = Array.from(new Set([...(target.tags ?? []), ...(source.tags ?? [])]));
    patch.tags = mergedTags;

    const { error: upErr } = await supabase
      .from("leads")
      .update(patch as never)
      .eq("id", data.target_id);
    if (upErr) throw new Error(upErr.message);

    const { error: delErr } = await supabase.from("leads").delete().eq("id", data.source_id);
    if (delErr) throw new Error(delErr.message);

    await logActivity(supabase, {
      org_id: target.org_id,
      lead_id: data.target_id,
      actor_id: userId,
      action: "lead_merged",
      detail: `Merged "${source.business_name}" into "${target.business_name}"`,
    });
    return { ok: true };
  });
