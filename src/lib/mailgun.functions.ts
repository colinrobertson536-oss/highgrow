import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logActivity } from "@/lib/activity";
import { isBlockedEmail } from "@/lib/blocklist";

// Thin wrapper module: all runtime helpers live in src/server/mailgun.server.ts.

export const getSendingStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { org_id: string }) => data)
  .handler(async ({ data, context }) => {
    const { warmupCap, pacingGapMs } = await import("@/server/mailgun.server");
    const { providerReadiness } = await import("@/server/transports.server");
    const readiness = await providerReadiness(context.supabase, data.org_id);
    const { data: rows, error: identitiesError } = await context.supabase
      .from("sending_identities")
      .select("*")
      .eq("org_id", data.org_id)
      .order("created_at", { ascending: true });
    if (identitiesError)
      throw new Error("Sending checks unavailable — could not verify sending identities.");

    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const { data: sends, error: historyError } = await context.supabase
      .from("email_events")
      .select("identity_id, occurred_at")
      .eq("org_id", data.org_id)
      .eq("event", "sent")
      .gte("occurred_at", startOfDay.toISOString());
    if (historyError)
      throw new Error("Sending checks unavailable — could not verify sending history.");

    const identities = (rows ?? []).map((r) => {
      const mine = (sends ?? []).filter((s) => s.identity_id === r.id);
      const sentToday = mine.length;
      const last = mine.map((s) => Date.parse(s.occurred_at)).sort((a, b) => b - a)[0];
      const cap = warmupCap(r);
      const gap = pacingGapMs();
      const nextAvailableIn = last ? Math.max(0, last + gap - Date.now()) : 0;
      return {
        id: r.id,
        domain: r.domain,
        from_email: r.from_email,
        from_name: r.from_name,
        reply_to: r.reply_to,
        daily_cap: r.daily_cap,
        warmup_started_on: r.warmup_started_on,
        is_active: r.is_active,
        effective_cap: cap,
        sent_today: sentToday,
        next_available_in_ms: nextAvailableIn,
      };
    });

    const capacity = identities
      .filter((i) => i.is_active)
      .reduce((n, i) => n + Math.max(0, i.effective_cap - i.sent_today), 0);

    const providerKey =
      readiness.mailgun.byo_key || readiness.resend.byo_key || readiness.resend.gateway;
    const { gmailInboxIds } = await import("@/server/gmail-send.server");
    const gmailInboxes = (await gmailInboxIds()).length;
    const transport: "mailgun" | "gmail" | "none" =
      providerKey && identities.some((i) => i.is_active)
        ? "mailgun"
        : gmailInboxes > 0
          ? "gmail"
          : "none";
    return {
      mailgun_connected: providerKey,
      transport,
      gmail_inboxes: gmailInboxes,
      identities,
      remaining_today: capacity,
      since,
    };
  });

const identitySchema = z.object({
  id: z.string().uuid().optional(),
  org_id: z.string().uuid(),
  domain: z.string().trim().min(3).max(120),
  from_email: z.string().trim().email(),
  from_name: z.string().trim().min(1).max(80),
  reply_to: z.string().trim().email().nullable().optional(),
  daily_cap: z.number().int().min(1).max(500),
  is_active: z.boolean().default(true),
});

export const upsertSendingIdentity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => identitySchema.parse(data))
  .handler(async ({ data, context }) => {
    const row = {
      org_id: data.org_id,
      created_by: context.userId,
      domain: data.domain.toLowerCase(),
      from_email: data.from_email.toLowerCase(),
      from_name: data.from_name,
      reply_to: data.reply_to ?? null,
      daily_cap: data.daily_cap,
      is_active: data.is_active,
    };
    if (data.id) {
      const { error } = await context.supabase
        .from("sending_identities")
        .update(row)
        .eq("id", data.id);
      if (error) throw new Error(error.message);
      return { ok: true as const, id: data.id };
    }
    const { data: ins, error } = await context.supabase
      .from("sending_identities")
      .insert(row)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { ok: true as const, id: ins.id };
  });

export const deleteSendingIdentity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("sending_identities").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// ---- Deliverability stats -------------------------------------------------

export const getDeliverability = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { org_id: string; days?: number }) => data)
  .handler(async ({ data, context }) => {
    const days = data.days ?? 7;
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const { data: events } = await context.supabase
      .from("email_events")
      .select("identity_id, event")
      .eq("org_id", data.org_id)
      .gte("occurred_at", since)
      .limit(20000);

    const totals = {
      sent: 0,
      delivered: 0,
      bounced: 0,
      complained: 0,
      opened: 0,
      unsubscribed: 0,
    };
    const byIdentity = new Map<string, typeof totals>();
    for (const e of events ?? []) {
      const key = e.identity_id ?? "unknown";
      if (!byIdentity.has(key)) byIdentity.set(key, { ...totals });
      const bucket = byIdentity.get(key)!;
      if (e.event in totals) {
        (totals as Record<string, number>)[e.event] += 1;
        (bucket as unknown as Record<string, number>)[e.event] += 1;
      }
    }
    const pct = (n: number, d: number) => (d > 0 ? (n / d) * 100 : 0);
    return {
      days,
      totals,
      bounce_rate: pct(totals.bounced, totals.sent),
      complaint_rate: pct(totals.complained, totals.sent),
      by_identity: Array.from(byIdentity.entries()).map(([id, t]) => ({
        identity_id: id,
        ...t,
        bounce_rate: pct(t.bounced, t.sent),
        complaint_rate: pct(t.complained, t.sent),
      })),
    };
  });

// ---- Suppression list -----------------------------------------------------

export const listSuppressions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { org_id: string }) => data)
  .handler(async ({ data, context }) => {
    const { data: rows } = await context.supabase
      .from("email_suppressions")
      .select("id, email, reason, detail, created_at")
      .eq("org_id", data.org_id)
      .order("created_at", { ascending: false })
      .limit(500);
    return rows ?? [];
  });

export const addSuppression = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: { org_id: string; email: string; reason?: string; detail?: string }) => data,
  )
  .handler(async ({ data, context }) => {
    const { normEmail } = await import("@/server/mailgun.server");
    const { error } = await context.supabase.from("email_suppressions").upsert(
      {
        org_id: data.org_id,
        email: normEmail(data.email),
        reason: data.reason ?? "manual",
        detail: data.detail ?? null,
      },
      { onConflict: "org_id,email" },
    );
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

export const removeSuppression = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("email_suppressions").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// ---- The send path --------------------------------------------------------

const sendSchema = z.object({
  org_id: z.string().uuid(),
  lead_id: z.string().uuid().nullable().optional(),
  to: z.string().trim().email(),
  subject: z.string().trim().min(1).max(300),
  body: z.string().min(1).max(50000),
  force_resend: z.boolean().optional(),
  skip_role_addresses: z.boolean().optional(),
  /** Gmail inbox to send from when outreach goes through Gmail. */
  from_account: z.string().max(320).nullable().optional(),
});

export const sendColdEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => sendSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { withOutboundSend } = await import("@/server/outreach-preflight.server");
    return withOutboundSend(data.org_id, async () => {
      const { unsubscribeUrl, normEmail, isRoleAddress, warmupCap, pacingGapMs, textWithFooter } =
        await import("@/server/mailgun.server");
      const { sendOutreachEmail } = await import("@/server/transports.server");
      const { assertCanSend } = await import("@/server/send-guard.server");
      const { supabase, userId } = context;
      const target = normEmail(data.to);

      // Account protection: caps, cooldown and the 5-minute pacing gap.
      await assertCanSend(supabase, data.org_id);
      const { assertLiveLead } = await import("@/server/outreach-preflight.server");
      await assertLiveLead(supabase, data.org_id, data.lead_id);

      if (isBlockedEmail(target)) {
        throw new Error(`${data.to} is permanently blocked and can't be emailed.`);
      }

      if (data.skip_role_addresses && isRoleAddress(data.to)) {
        throw new Error(`${data.to} is a role address — skipped for list hygiene.`);
      }

      // 1. Suppression list — nothing on it may ever be emailed again.
      const { data: sup, error: suppressionError } = await supabase
        .from("email_suppressions")
        .select("id, reason")
        .eq("org_id", data.org_id)
        .eq("email", target)
        .maybeSingle();
      if (suppressionError)
        throw new Error(
          "Sending checks unavailable — could not verify suppressions. Nothing was sent.",
        );
      if (sup) {
        throw new Error(`${data.to} is suppressed (${sup.reason}) and can't be emailed.`);
      }

      // 2. Dedupe by normalized address unless the user explicitly resends.
      if (!data.force_resend) {
        const { data: prior, error: duplicateError } = await supabase
          .from("email_events")
          .select("id")
          .eq("org_id", data.org_id)
          .eq("event", "sent")
          .eq("recipient", target)
          .limit(1);
        if (duplicateError)
          throw new Error(
            "Sending checks unavailable — could not verify previous recipients. Nothing was sent.",
          );
        if ((prior ?? []).length > 0) {
          throw new Error(`Already emailed ${data.to}. Use "Resend" to send again.`);
        }
      }

      // 3. Without a Mailgun/Resend sender, outreach goes out through Gmail.
      //    The send guard above already holds it to the gap and daily/weekly caps.
      const { outreachTransport } = await import("@/server/transports.server");
      if ((await outreachTransport(supabase, data.org_id)) === "gmail") {
        const { pickGmailInbox, sendThroughGmail } = await import("@/server/gmail-send.server");
        const inbox = await pickGmailInbox(data.from_account);
        if (!inbox)
          throw new Error(
            "Connect a Gmail inbox in Settings, or add Mailgun/Resend, to send email.",
          );
        const { messageId } = await sendThroughGmail({
          accountId: inbox,
          to: data.to,
          subject: data.subject,
          body: textWithFooter(data.body, unsubscribeUrl(data.org_id, target, inbox)),
          listUnsubscribe: unsubscribeUrl(data.org_id, target, inbox),
        });
        await recordSend(supabase, userId, data, target, {
          provider: "gmail",
          messageId,
          identityId: null,
          from: inbox,
        });
        return { ok: true as const, from: inbox, message_id: messageId };
      }

      // 4. Pick a sending identity: active, under its warm-up cap, past its pacing gap.
      const { data: idents, error: identitiesError } = await supabase
        .from("sending_identities")
        .select("*")
        .eq("org_id", data.org_id)
        .eq("is_active", true)
        .order("created_at", { ascending: true });
      if (identitiesError)
        throw new Error(
          "Sending checks unavailable — could not verify sending identities. Nothing was sent.",
        );
      if (!idents || idents.length === 0) {
        throw new Error("No sending identity configured. Add one in Settings → Sending domains.");
      }

      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const { data: todays, error: historyError } = await supabase
        .from("email_events")
        .select("identity_id, occurred_at")
        .eq("org_id", data.org_id)
        .eq("event", "sent")
        .gte("occurred_at", startOfDay.toISOString());
      if (historyError)
        throw new Error(
          "Sending checks unavailable — could not verify sender usage. Nothing was sent.",
        );

      const gap = pacingGapMs();
      const scored = idents.map((i) => {
        const mine = (todays ?? []).filter((t) => t.identity_id === i.id);
        const last = mine.map((m) => Date.parse(m.occurred_at)).sort((a, b) => b - a)[0] ?? 0;
        return { i, sent: mine.length, cap: warmupCap(i), last };
      });
      const withRoom = scored.filter((s) => s.sent < s.cap);
      if (withRoom.length === 0) {
        throw new Error(
          "Daily sending cap reached on every inbox. Sending resumes tomorrow — this is what keeps the domains alive.",
        );
      }
      const ready = withRoom.filter((s) => Date.now() - s.last >= gap);
      if (ready.length === 0) {
        const soonest = Math.min(...withRoom.map((s) => s.last + gap - Date.now()));
        throw new Error(`Pacing — next send available in ${Math.ceil(soonest / 1000)}s.`);
      }
      // Round-robin: least-used today, then longest idle.
      ready.sort((a, b) => a.sent - b.sent || a.last - b.last);
      const chosen = ready[0].i;

      // 5. Send.
      const unsubUrl = unsubscribeUrl(data.org_id, target, chosen.reply_to || chosen.from_email);
      const { messageId } = await sendOutreachEmail(supabase, data.org_id, {
        identity: chosen,
        to: data.to,
        subject: data.subject,
        body: data.body,
        unsubUrl,
        vars: {
          org_id: data.org_id,
          lead_id: data.lead_id ?? "",
          identity_id: chosen.id,
        },
      });

      // 6. Record it.
      await recordSend(supabase, userId, data, target, {
        provider: "mailgun",
        messageId,
        identityId: chosen.id,
        from: chosen.from_email,
      });

      return {
        ok: true as const,
        from: chosen.from_email,
        message_id: messageId,
      };
    });
  });

/** Log a sent outreach email and move an untouched lead to "contacted". */
async function recordSend(
  supabase: any, // eslint-disable-line @typescript-eslint/no-explicit-any -- local Supabase stand-in
  userId: string,
  data: z.infer<typeof sendSchema>,
  target: string,
  sent: {
    provider: "gmail" | "mailgun";
    messageId: string | null;
    identityId: string | null;
    from: string;
  },
) {
  await supabase.from("email_events").insert({
    org_id: data.org_id,
    lead_id: data.lead_id ?? null,
    identity_id: sent.identityId,
    provider_message_id: sent.messageId,
    recipient: target,
    event: "sent",
    detail: data.subject,
  });

  if (data.lead_id) {
    const patch: { last_contact_at: string; status?: "contacted" } = {
      last_contact_at: new Date().toISOString(),
    };
    const { data: cur } = await supabase
      .from("leads")
      .select("status")
      .eq("id", data.lead_id)
      .maybeSingle();
    if (cur && ["new_lead", "researching", "ready_to_contact"].includes(cur.status)) {
      patch.status = "contacted";
    }
    await supabase.from("leads").update(patch).eq("id", data.lead_id);
  }

  await logActivity(supabase, {
    org_id: data.org_id,
    lead_id: data.lead_id ?? null,
    actor_id: userId,
    action: "email_sent",
    detail: `${data.subject} → ${data.to}`,
    metadata: { provider: sent.provider, provider_message_id: sent.messageId, from: sent.from },
  });
}
