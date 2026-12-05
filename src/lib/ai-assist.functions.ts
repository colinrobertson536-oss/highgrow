import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { buildRewritePrompt, REWRITE_PROMPT_VERSION } from "@/lib/outreach-prompts";

const TONES = ["friendly", "concise", "professional", "punchy", "warmer"] as const;

export const rewriteEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        subject: z.string().max(200).optional().nullable(),
        body: z.string().min(1).max(4000),
        tone: z.enum(TONES).default("warmer"),
        business_name: z.string().max(200).optional().nullable(),
        org_id: z.string().uuid().optional().nullable(),
        lead_id: z.string().uuid().optional().nullable(),
        regenerate: z.boolean().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { callAi } = await import("@/server/ai-call.server");
    const { output } = (await callAi(
      {
        supabase: context.supabase,
        feature: "email_rewrite",
        endpoint: "chat",
        model: "google/gemini-2.5-flash",
        promptVersion: REWRITE_PROMPT_VERSION,
        orgId: data.org_id ?? null,
        userId: context.userId,
        leadId: data.lead_id ?? null,
        cache: data.lead_id
          ? {
              context: {
                subject: data.subject ?? "",
                body: data.body,
                business_name: data.business_name ?? null,
              },
              style: data.tone,
            }
          : null,
        regenerate: data.regenerate,
        body: {
          messages: [
            { role: "system", content: "You are a terse copy editor. Reply with only valid JSON." },
            { role: "user", content: buildRewritePrompt(data) },
          ],
        },
      },
      (json) => {
        const raw =
          (json as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message
            ?.content ?? "";
        const match = raw.match(/\{[\s\S]*\}/);
        if (!match)
          throw new Error("The AI returned an unreadable rewrite. Your draft is unchanged.");
        let parsed: unknown;
        try {
          parsed = JSON.parse(match[0]);
        } catch {
          throw new Error("The AI returned an unreadable rewrite. Your draft is unchanged.");
        }
        const result = z
          .object({ subject: z.string().optional(), body: z.string().trim().min(1) })
          .safeParse(parsed);
        if (!result.success)
          throw new Error("The AI returned an empty rewrite. Your draft is unchanged.");
        return { subject: result.data.subject ?? data.subject ?? "", body: result.data.body };
      },
    )) as { output: { subject: string; body: string } };
    return output;
  });
