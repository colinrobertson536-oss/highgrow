// Server-function middleware. The desktop app has one local user, so every
// request runs as that user against the local database.
import { createMiddleware } from "@tanstack/react-start";
import { LOCAL_USER_ID } from "@/integrations/local-db/local-user";

export const requireSupabaseAuth = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const { supabaseAdmin } = await import("./client.server");
    return next({
      context: {
        supabase: supabaseAdmin,
        userId: LOCAL_USER_ID,
        claims: { sub: LOCAL_USER_ID, role: "authenticated" },
      },
    });
  },
);
