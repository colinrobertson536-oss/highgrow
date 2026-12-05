import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { buildFollowUpPrompt, FOLLOWUP_PROMPT_VERSION } from "@/lib/outreach-prompts";

// Drafts a short follow-up nudge for a lead that went quiet after a first email.
export const draftFollowUp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        business_name: z.string().min(1).max(200),
        owner_name: z.string().max(200).nullable().optional(),
        city: z.string().max(120).nullable().optional(),
        days_silent: z.number().int().min(0).max(365),
        personal: z.string().max(1200).nullable().optional(),
        org_id: z.string().uuid().nullable().optional(),
        lead_id: z.string().uuid().nullable().optional(),
        regenerate: z.boolean().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const prompt = buildFollowUpPrompt(data);

    const { callAi } = await import("@/server/ai-call.server");
    const { output: raw } = (await callAi(
      {
        supabase: context.supabase,
        feature: "followup_draft",
        endpoint: "responses",
        model: "openai/gpt-6-astra",
        promptVersion: FOLLOWUP_PROMPT_VERSION,
        body: {
          instructions: "You are a terse copywriter. Reply with only valid JSON.",
          input: prompt,
        },
        orgId: data.org_id ?? null,
        userId: context.userId,
        leadId: data.lead_id ?? null,
        // Exact contact age is part of the prompt, so it must be part of the key.
        cache: data.lead_id
          ? {
              context: { ...data, org_id: undefined, lead_id: undefined, regenerate: undefined },
              style: null,
            }
          : null,
        regenerate: data.regenerate,
      },
      (json) => {
        const j = json as { output_text?: string; output?: { content?: { text?: string }[] }[] };
        return (
          j.output_text ??
          (j.output ?? [])
            .flatMap((o) => o.content ?? [])
            .map((c) => c.text ?? "")
            .join("")
        );
      },
    )) as { output: string };
    const fallbackSubject = `Following up — ${data.business_name}`;
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) {
      if (!raw.trim()) throw new Error("The AI returned an empty draft.");
      return { subject: fallbackSubject, body: raw.trim() };
    }
    try {
      const p = JSON.parse(match[0]) as { subject?: string; body?: string };
      return { subject: p.subject || fallbackSubject, body: (p.body || raw).trim() };
    } catch {
      return { subject: fallbackSubject, body: raw.trim() };
    }
  });
