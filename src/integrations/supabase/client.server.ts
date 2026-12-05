// Server-side database client. In the desktop build this is the local embedded
// Postgres (see src/server/db). Single user, so there is no RLS to bypass.
// Load inside server handlers: const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
import { createLocalClient } from "@/integrations/local-db/client";
import { executeQuery } from "@/server/db/execute.server";
import { fsStorage } from "@/server/db/storage.server";

export const supabaseAdmin = createLocalClient(executeQuery, fsStorage);
