// The desktop app has exactly one user. Its id matches auth.uid() in
// src/server/db/supabase-prelude.sql, so database defaults and triggers that
// reference the current user keep working.
import type { Session, User } from "@supabase/supabase-js";
import { ADMIN_EMAIL, ADMIN_NAME } from "@/lib/admin-constants";

export const LOCAL_USER_ID = "00000000-0000-4000-8000-000000000001";

/**
 * Header the app's own pages send to the local API routes. Browsers won't let
 * another website add a custom header to a cross-origin request without a CORS
 * preflight, which these routes never approve, so other sites can't reach them.
 */
export const LOCAL_API_HEADER = "x-highgrow-local";

export const LOCAL_USER = {
  id: LOCAL_USER_ID,
  aud: "authenticated",
  role: "authenticated",
  email: ADMIN_EMAIL,
  app_metadata: { provider: "local" },
  user_metadata: { full_name: ADMIN_NAME },
  created_at: "2026-01-01T00:00:00.000Z",
  is_anonymous: false,
} as unknown as User;

export const LOCAL_SESSION = {
  access_token: "local",
  refresh_token: "local",
  token_type: "bearer",
  expires_in: 315_360_000,
  expires_at: 4_102_444_800, // 2100-01-01
  user: LOCAL_USER,
} as unknown as Session;
