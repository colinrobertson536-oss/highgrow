import { encryptConnectionKey, decryptConnectionKey } from "./connectionKeyCrypto.server";

export interface StoredConnection {
  id: string;
  connector_id: string;
  account_email: string | null;
  connection_key: string;
  created_at: string;
  updated_at: string;
}

export async function saveConnectionKeyForUser(
  userId: string,
  connectorId: string,
  connectionAPIKey: string,
  accountEmail: string | null,
) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("app_user_connections").upsert(
    {
      user_id: userId,
      connector_id: connectorId,
      account_email: accountEmail,
      connection_key_ciphertext: encryptConnectionKey(connectionAPIKey),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,connector_id,account_email" },
  );
  if (error) throw error;
}

export async function listConnectionsForUser(
  userId: string,
  connectorId: string,
): Promise<StoredConnection[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("app_user_connections")
    .select("id, connector_id, account_email, connection_key_ciphertext, created_at, updated_at")
    .eq("user_id", userId)
    .eq("connector_id", connectorId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((r: any) => ({
    id: r.id,
    connector_id: r.connector_id,
    account_email: r.account_email,
    connection_key: decryptConnectionKey(r.connection_key_ciphertext),
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

export async function getConnectionByIdForUser(
  userId: string,
  id: string,
): Promise<StoredConnection | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("app_user_connections")
    .select("id, connector_id, account_email, connection_key_ciphertext, created_at, updated_at")
    .eq("user_id", userId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    id: data.id,
    connector_id: data.connector_id,
    account_email: data.account_email,
    connection_key: decryptConnectionKey(data.connection_key_ciphertext),
    created_at: data.created_at,
    updated_at: data.updated_at,
  };
}

export async function deleteConnectionForUser(userId: string, id: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin
    .from("app_user_connections")
    .delete()
    .eq("user_id", userId)
    .eq("id", id);
  if (error) throw error;
}
