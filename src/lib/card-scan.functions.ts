import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Reads a photo of a business card and pulls out lead fields.
export const scanBusinessCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        // data:image/...;base64,... URL from the phone camera
        image: z.string().min(32).max(12_000_000),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const key = process.env.LOVABLE_API_KEY;
    if (!key) throw new Error("AI is not configured on this project.");

    const resp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          {
            role: "system",
            content:
              'You read business cards and reply with ONLY valid JSON, no prose. Shape: {"business_name":string,"owner_name":string,"email":string,"phone":string,"website":string,"instagram":string,"address":string,"city":string,"state":string,"zip":string,"business_type":"dispensary"|"smoke_shop"|"cultivator"|"processor"|"manufacturer"|"distributor"|"other","notes":string}. Use "" for anything not printed on the card. state must be a 2-letter US code when present. Never invent an email or phone.',
          },
          {
            role: "user",
            content: [
              { type: "text", text: "Extract the contact details from this business card." },
              { type: "image_url", image_url: { url: data.image } },
            ],
          },
        ],
      }),
    });

    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      if (resp.status === 429) throw new Error("Rate limit hit — try again in a moment.");
      if (resp.status === 402) throw new Error("AI credits exhausted for this workspace.");
      throw new Error(`Card scan failed: ${resp.status} ${text.slice(0, 120)}`);
    }

    const json = (await resp.json()) as { choices?: { message?: { content?: string } }[] };
    const raw = json.choices?.[0]?.message?.content ?? "";
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("Couldn't read that card — try another photo.");

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(match[0]) as Record<string, unknown>;
    } catch {
      throw new Error("Couldn't read that card — try another photo.");
    }

    const str = (k: string) => {
      const v = parsed[k];
      return typeof v === "string" ? v.trim() : "";
    };
    const types = [
      "dispensary",
      "smoke_shop",
      "cultivator",
      "processor",
      "manufacturer",
      "distributor",
      "other",
    ];
    const type = str("business_type");

    return {
      business_name: str("business_name"),
      owner_name: str("owner_name"),
      email: str("email"),
      phone: str("phone"),
      website: str("website"),
      instagram: str("instagram"),
      address: str("address"),
      city: str("city"),
      state: str("state").toUpperCase().slice(0, 2),
      zip: str("zip"),
      business_type: types.includes(type) ? type : "other",
      notes: str("notes"),
    };
  });
