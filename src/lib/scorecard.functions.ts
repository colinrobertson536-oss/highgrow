import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Sends this week's scorecard to the signed-in user's own email, right now.
export const sendScorecardNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ org_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const email = (context.claims as { email?: string }).email;
    if (!email) throw new Error("Your account has no email address to send to.");
    const { sendScorecard } = await import("@/server/scorecard.server");
    await sendScorecard(context.supabase, data.org_id, email);
    return { to: email };
  });
