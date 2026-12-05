import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  FIELD_PROMPT_VERSIONS,
  replyPrompt,
  referralPrompt,
  visitPrompt,
} from "@/lib/field-prompts";
import type { AiCallOptions } from "@/server/ai-call.server";

const scopeSchema = {
  org_id: z.string().uuid().nullable().optional(),
  lead_id: z.string().uuid().nullable().optional(),
  regenerate: z.boolean().optional(),
};
const emailSchema = z.object({
  subject: z.string().trim().max(300).optional(),
  body: z.string().trim().min(1).max(8000),
});
const briefSchema = z.object({
  sells: z.string().trim().min(1).max(500),
  ask_for: z.string().trim().min(1).max(300),
  opener: z.string().trim().min(1).max(600),
});

type Scope = { org_id?: string | null; lead_id?: string | null; regenerate?: boolean };
type Context = Pick<AiCallOptions, "supabase" | "userId">;

async function askJson<T>(
  prompt: string,
  context: Context,
  scope: Scope,
  facts: unknown,
  feature: string,
  promptVersion: string,
  schema: z.ZodType<T>,
): Promise<T> {
  let orgId = scope.org_id ?? null;
  if (scope.lead_id) {
    const { data: lead, error } = await context.supabase
      .from("leads")
      .select("id, org_id")
      .eq("id", scope.lead_id)
      .is("deleted_at", null)
      .maybeSingle();
    if (error || !lead || (orgId && lead.org_id !== orgId)) {
      throw new Error(
        "That lead is not available in the selected workspace. No AI request was made.",
      );
    }
    orgId = lead.org_id;
  } else if (orgId) {
    const { data: org, error } = await context.supabase
      .from("organizations")
      .select("id")
      .eq("id", orgId)
      .maybeSingle();
    if (error || !org)
      throw new Error("Workspace access could not be verified. No AI request was made.");
  }
  const { callAi } = await import("@/server/ai-call.server");
  const { output } = (await callAi(
    {
      supabase: context.supabase,
      userId: context.userId,
      feature,
      promptVersion,
      endpoint: "responses",
      model: "openai/gpt-6-astra",
      orgId,
      leadId: scope.lead_id ?? null,
      regenerate: scope.regenerate,
      cache: scope.lead_id && orgId ? { context: facts, style: null } : null,
      body: {
        reasoning: { effort: "low" },
        store: false,
        instructions:
          "You are a terse sales assistant. Reply with valid JSON and only supplied facts.",
        input: prompt,
      },
    },
    (json) => {
      const response = json as {
        output_text?: string;
        output?: { content?: { text?: string }[] }[];
      };
      const raw =
        response.output_text ??
        (response.output ?? [])
          .flatMap((item) => item.content ?? [])
          .map((item) => item.text ?? "")
          .join("");
      const match = raw.match(/\{[\s\S]*\}/);
      if (!match)
        throw new Error("The AI returned an unreadable answer. Your saved text is unchanged.");
      let parsed: unknown;
      try {
        parsed = JSON.parse(match[0]);
      } catch {
        throw new Error("The AI answer couldn't be read. Your saved text is unchanged.");
      }
      const result = schema.safeParse(parsed);
      if (!result.success)
        throw new Error("The AI returned an incomplete answer. Your saved text is unchanged.");
      return result.data;
    },
  )) as { output: T };
  return output;
}

export const draftReplyAnswer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        business_name: z.string().min(1).max(200),
        their_message: z.string().max(4000).nullable().optional(),
        personal: z.string().max(1200).nullable().optional(),
        ...scopeSchema,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { org_id, lead_id, regenerate, ...facts } = data;
    const p = await askJson(
      replyPrompt(facts),
      context,
      { org_id, lead_id, regenerate },
      facts,
      "reply_answer",
      FIELD_PROMPT_VERSIONS.reply,
      emailSchema,
    );
    return { subject: p.subject || `Re: Just a Pinch x ${data.business_name}`, body: p.body };
  });

export const visitBrief = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        business_name: z.string().min(1).max(200),
        business_type: z.string().max(40).nullable().optional(),
        city: z.string().max(120).nullable().optional(),
        contact: z.string().max(200).nullable().optional(),
        products: z.string().max(400).nullable().optional(),
        rating: z.number().nullable().optional(),
        personal: z.string().max(1200).nullable().optional(),
        ...scopeSchema,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { org_id, lead_id, regenerate, ...facts } = data;
    const p = await askJson(
      visitPrompt(facts),
      context,
      { org_id, lead_id, regenerate },
      facts,
      "visit_brief",
      FIELD_PROMPT_VERSIONS.visit,
      briefSchema,
    );
    return {
      ...p,
      sells: facts.products?.trim() ? p.sells : "Unknown — confirm products in store",
      ask_for: facts.contact?.trim() ? p.ask_for : "Ask who handles new products",
    };
  });

// Recent outreach activity timestamps for the momentum widget.
export const getMomentum = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ org_id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const since = new Date(Date.now() - 60 * 86400000).toISOString();
    const { data: rows, error } = await context.supabase
      .from("activity_logs")
      .select("action, created_at")
      .eq("org_id", data.org_id)
      .in("action", ["email_sent", "call_made", "email_replied"])
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(5000);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const draftReferralAsk = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        business_name: z.string().min(1).max(200),
        contact: z.string().max(200).nullable().optional(),
        city: z.string().max(120).nullable().optional(),
        personal: z.string().max(1200).nullable().optional(),
        ...scopeSchema,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { org_id, lead_id, regenerate, ...facts } = data;
    const p = await askJson(
      referralPrompt(facts),
      context,
      { org_id, lead_id, regenerate },
      facts,
      "referral_ask",
      FIELD_PROMPT_VERSIONS.referral,
      emailSchema,
    );
    return { subject: p.subject || "Thank you", body: p.body };
  });
