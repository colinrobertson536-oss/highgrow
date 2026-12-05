import { createFileRoute } from "@tanstack/react-router";

// Mailgun delivery events (delivered / bounced / complained / opened /
// unsubscribed). HMAC-verified, then written with the service role.
export const Route = createFileRoute("/api/public/mailgun-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { verifyMailgunSignature, normEmail } = await import("@/server/mailgun.server");
        let payload: any;
        try {
          payload = await request.json();
        } catch {
          return new Response("Bad payload", { status: 400 });
        }

        const sig = payload?.signature ?? {};
        if (
          !verifyMailgunSignature({
            timestamp: String(sig.timestamp ?? ""),
            token: String(sig.token ?? ""),
            signature: String(sig.signature ?? ""),
          })
        ) {
          return new Response("Invalid signature", { status: 401 });
        }

        const ev = payload?.["event-data"] ?? {};
        const kind = String(ev.event ?? "").toLowerCase();
        const severity = String(ev.severity ?? "").toLowerCase();
        const recipientRaw = String(ev.recipient ?? "");
        if (!recipientRaw) return new Response("ok");
        const recipient = normEmail(recipientRaw);

        const vars = ev["user-variables"] ?? {};
        const orgId: string | null = vars.org_id || null;
        const leadId: string | null = vars.lead_id || null;
        const identityId: string | null = vars.identity_id || null;
        if (!orgId) return new Response("ok");

        const mapped =
          kind === "delivered"
            ? "delivered"
            : kind === "failed"
              ? "bounced"
              : kind === "complained"
                ? "complained"
                : kind === "opened"
                  ? "opened"
                  : kind === "unsubscribed"
                    ? "unsubscribed"
                    : null;
        if (!mapped) return new Response("ok");

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const detail =
          ev["delivery-status"]?.message ??
          ev.reason ??
          (severity ? `severity: ${severity}` : null);

        await supabaseAdmin.from("email_events").insert({
          org_id: orgId,
          lead_id: leadId,
          identity_id: identityId,
          provider_message_id: ev.message?.headers?.["message-id"] ?? null,
          recipient,
          event: mapped,
          detail: detail ? String(detail).slice(0, 500) : null,
          occurred_at: ev.timestamp
            ? new Date(Number(ev.timestamp) * 1000).toISOString()
            : new Date().toISOString(),
        });

        // Hard bounces and complaints are permanent: suppress and mark the lead.
        const permanent =
          (mapped === "bounced" && severity !== "temporary") ||
          mapped === "complained" ||
          mapped === "unsubscribed";
        if (permanent) {
          await supabaseAdmin.from("email_suppressions").upsert(
            {
              org_id: orgId,
              email: recipient,
              reason: mapped === "bounced" ? "bounce" : mapped,
              detail: detail ? String(detail).slice(0, 500) : null,
              lead_id: leadId,
            },
            { onConflict: "org_id,email" },
          );
          if (leadId && mapped === "bounced") {
            await supabaseAdmin.from("leads").update({ status: "bounced" }).eq("id", leadId);
          }
        }

        return new Response("ok");
      },
    },
  },
});
