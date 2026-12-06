import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  buildCreatorPitchPrompt,
  CREATOR_PITCH_BOUNDARIES,
  CREATOR_PITCH_PROMPT_VERSION,
} from "@/lib/creator-pitch-prompt";

const TONES = ["fan", "casual", "professional", "funny", "short"] as const;

// Writes a personalized collab email to a content creator (YouTube/TikTok/IG/X).
// The "memory" field is the user's own history with the creator — the whole point
// is that it sounds like a real long-time viewer, not a sponsorship template.
export const draftCreatorOutreach = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        name: z.string().min(1).max(160),
        platform: z.string().max(60).nullable().optional(),
        handle: z.string().max(120).nullable().optional(),
        description: z.string().max(600).nullable().optional(),
        followers: z.string().max(60).nullable().optional(),
        memory: z.string().max(1200).nullable().optional(),
        tone: z.enum(TONES).default("fan"),
        org_id: z.string().uuid().nullable().optional(),
        lead_id: z.string().uuid().nullable().optional(),
        regenerate: z.boolean().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const prompt = buildCreatorPitchPrompt(data);

    const { callAi } = await import("@/server/ai-call.server");
    const { tone, org_id, lead_id, regenerate, ...rest } = data;
    const { output: raw, cached } = (await callAi(
      {
        supabase: context.supabase,
        feature: "creator_pitch",
        endpoint: "chat",
        model: "google/gemini-2.5-flash",
        promptVersion: CREATOR_PITCH_PROMPT_VERSION,
        body: {
          messages: [
            {
              role: "system",
              content: `You are a factual copywriter. Reply with only valid JSON. ${CREATOR_PITCH_BOUNDARIES}`,
            },
            { role: "user", content: prompt },
          ],
        },
        orgId: org_id ?? null,
        userId: context.userId,
        leadId: lead_id ?? null,
        cache: lead_id ? { context: rest, style: tone } : null,
        regenerate,
      },
      (json) =>
        (json as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message
          ?.content ?? "",
    )) as { output: string; cached: boolean };
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return { subject: `Collab with ${data.name}?`, body: raw.trim(), cached };
    try {
      const parsed = JSON.parse(match[0]) as { subject?: string; body?: string };
      return {
        subject: (parsed.subject ?? `Collab with ${data.name}?`).toString(),
        body: (parsed.body ?? raw).toString(),
        cached,
      };
    } catch {
      return { subject: `Collab with ${data.name}?`, body: raw.trim(), cached };
    }
  });
