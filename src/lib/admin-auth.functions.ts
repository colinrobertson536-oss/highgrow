import { createServerFn } from "@tanstack/react-start";
import { ADMIN_EMAIL, ADMIN_NAME } from "@/lib/admin-constants";

// Ensures the single fixed admin account exists and its password matches the
// current ADMIN_PASSWORD gate secret. Idempotent + safe to call before login.
// This is what makes all leads persist to one profile instead of resetting.
export const ensureAdminUser = createServerFn({ method: "POST" }).handler(async () => {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) {
    throw new Error("Password gate is not configured yet. Set the ADMIN_PASSWORD secret.");
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  // Find an existing admin user by email (personal app: few users).
  let existingId: string | null = null;
  for (let page = 1; page <= 5; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) throw new Error(error.message);
    const match = data.users.find(
      (u) => (u.email ?? "").toLowerCase() === ADMIN_EMAIL.toLowerCase(),
    );
    if (match) {
      existingId = match.id;
      break;
    }
    if (data.users.length < 200) break;
  }

  if (existingId) {
    await supabaseAdmin.auth.admin.updateUserById(existingId, {
      password,
      email_confirm: true,
    });
  } else {
    const { error } = await supabaseAdmin.auth.admin.createUser({
      email: ADMIN_EMAIL,
      password,
      email_confirm: true,
      user_metadata: { full_name: ADMIN_NAME },
    });
    if (error) throw new Error(error.message);
  }

  return { ok: true as const, email: ADMIN_EMAIL };
});
