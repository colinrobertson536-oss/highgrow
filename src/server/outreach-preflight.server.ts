import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type Client = SupabaseClient<Database>;

export async function assertLiveLead(client: Client, orgId: string, leadId?: string | null) {
  if (!leadId) return;
  const { data, error } = await client
    .from("leads")
    .select("id")
    .eq("org_id", orgId)
    .eq("id", leadId)
    .eq("is_demo", false)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !data) throw new Error("This lead is not available for sending. Nothing was sent.");
}

export async function assertNotSuppressed(client: Client, orgId: string, ...addresses: string[]) {
  const normalized = [...new Set(addresses.map((address) => address.trim().toLowerCase()))];
  const { data, error } = await client
    .from("email_suppressions")
    .select("id")
    .eq("org_id", orgId)
    .in("email", normalized)
    .limit(1);
  if (error || !data) throw new Error("Could not verify recipient suppressions. Nothing was sent.");
  if (data.length) throw new Error("This recipient is on the do-not-email list. Nothing was sent.");
}

// Desktop has one worker process. All normal outreach transports share this gate
// so parallel attempts cannot both pass pacing checks before logging delivery.
const workspacesInFlight = new Set<string>();

export async function withOutboundSend<T>(orgId: string, execute: () => Promise<T>): Promise<T> {
  if (workspacesInFlight.has(orgId)) {
    throw new Error(
      "Another email is being processed. Nothing new was sent; retry after it finishes.",
    );
  }
  workspacesInFlight.add(orgId);
  try {
    return await execute();
  } finally {
    workspacesInFlight.delete(orgId);
  }
}
