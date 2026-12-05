import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "crypto";

// Monday-morning scorecard. Called by the scheduler with the shared CRON_SECRET.
export const Route = createFileRoute("/api/public/weekly-scorecard")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const got = request.headers.get("x-cron-secret") ?? "";
        const secret = process.env.CRON_SECRET ?? "";
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        let ok = !!secret && got.length === secret.length && timingSafeEqual(Buffer.from(got), Buffer.from(secret));
        if (!ok && got) {
          const { data } = await supabaseAdmin.rpc("check_scorecard_token", { _token: got });
          ok = data === true;
        }
        if (!ok) return new Response("Unauthorized", { status: 401 });
        const { sendScorecard } = await import("@/server/scorecard.server");
        const { data: owners } = await supabaseAdmin
          .from("organization_members")
          .select("org_id, user_id")
          .eq("role", "owner");
        let sent = 0;
        for (const o of owners ?? []) {
          const { data: p } = await supabaseAdmin.from("profiles").select("email").eq("id", o.user_id).maybeSingle();
          let email = p?.email ?? null;
          if (!email) {
            const { data: u } = await supabaseAdmin.auth.admin.getUserById(o.user_id);
            email = u?.user?.email ?? null;
          }
          if (!email) continue;
          try {
            await sendScorecard(supabaseAdmin, o.org_id, email);
            sent++;
          } catch (e) {
            console.error("scorecard failed", o.org_id, (e as Error).message);
          }
        }
        return Response.json({ sent });
      },
    },
  },
});
