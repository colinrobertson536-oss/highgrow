import { createFileRoute } from "@tanstack/react-router";

// One-click unsubscribe endpoint. The token itself is the authorization —
// it is an HMAC over { org, email } and cannot be forged or enumerated.
export const Route = createFileRoute("/api/public/unsubscribe")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { readUnsubToken } = await import("@/server/mailgun.server");
        const token = new URL(request.url).searchParams.get("token") ?? "";
        const parsed = readUnsubToken(token);
        if (!parsed) return Response.json({ valid: false }, { status: 400 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data } = await supabaseAdmin
          .from("email_suppressions")
          .select("id")
          .eq("org_id", parsed.orgId)
          .eq("email", parsed.email)
          .maybeSingle();
        return Response.json({
          valid: true,
          email: parsed.email,
          already: !!data,
        });
      },
      POST: async ({ request }) => {
        const { readUnsubToken } = await import("@/server/mailgun.server");
        let body: { token?: string } = {};
        try {
          body = await request.json();
        } catch {
          // Mailgun's List-Unsubscribe=One-Click posts a form body.
          const form = await request.formData().catch(() => null);
          if (form) body = { token: String(form.get("token") ?? "") };
        }
        const fromQuery = new URL(request.url).searchParams.get("token") ?? "";
        const parsed = readUnsubToken(body.token || fromQuery);
        if (!parsed) return Response.json({ ok: false }, { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        await supabaseAdmin.from("email_suppressions").upsert(
          {
            org_id: parsed.orgId,
            email: parsed.email,
            reason: "unsubscribe",
            detail: "One-click unsubscribe",
          },
          { onConflict: "org_id,email" },
        );
        await supabaseAdmin.from("email_events").insert({
          org_id: parsed.orgId,
          recipient: parsed.email,
          event: "unsubscribed",
          detail: "One-click unsubscribe",
        });
        return Response.json({ ok: true });
      },
    },
  },
});
