import { describe, expect, it } from "vitest";
import {
  buildCreatorPitchPrompt,
  CREATOR_PITCH_BOUNDARIES,
  CREATOR_PITCH_PROMPT_VERSION,
} from "./creator-pitch-prompt";
import { draftCacheKey } from "./ai-usage";
import { stockingFit } from "./stocking-fit";

describe("creator prompt boundaries", () => {
  it("passes explicit sender, company, product and negative constraints unchanged", () => {
    const memory =
      "I’m Colin, founder of Pinch Products. Just a Pinch is a smoking accessory. I’d like to offer a product demo and ask whether they accept product review pitches. Do not claim I follow the creator, that we have met, or that they own a store.";
    const prompt = buildCreatorPitchPrompt({ name: "Lex Blazer", memory, tone: "professional" });
    expect(prompt).toContain(memory);
    expect(prompt).toContain("explicit facts override the default brand context");
    expect(prompt).toContain(
      "Do not confuse a product name with the sender's company or founder identity",
    );
    expect(prompt).toContain("Honor explicit negative constraints");
    expect(prompt).not.toContain("The sender is Colin Robertson, founder of Just a Pinch");
  });
  it("does not authorize commercial terms from a demo or review ask", () => {
    expect(CREATOR_PITCH_BOUNDARIES).toContain(
      "Never add unrequested free samples or free units, gifts, money, payment, paid collaboration, affiliate or commission terms",
    );
    expect(CREATOR_PITCH_BOUNDARIES).toContain(
      "a product demo or review inquiry does not authorize any of these terms",
    );
  });
  it("no note or fan tone supplies no evidence of following or relationships", () => {
    const prompt = buildCreatorPitchPrompt({ name: "Creator", tone: "fan" });
    expect(prompt).toContain("No personal history or offer supplied");
    expect(prompt).toContain(
      "An absent personal note or a fan tone is not evidence of a relationship",
    );
    expect(prompt).not.toContain("sender genuinely grew up watching");
  });
  it("invalidates v1 cached drafts without changing the model", async () => {
    const parts = {
      feature: "creator_pitch",
      orgId: "org",
      userId: "user",
      leadId: "lead",
      context: {},
      style: "professional",
      model: "google/gemini-2.5-flash",
      promptVersion: "creator-pitch-v1",
    };
    expect(CREATOR_PITCH_PROMPT_VERSION).toBe("creator-pitch-v2");
    expect(await draftCacheKey({ ...parts, promptVersion: CREATOR_PITCH_PROMPT_VERSION })).not.toBe(
      await draftCacheKey(parts),
    );
  });
  it("category alone supplies no product evidence or willingness", () => {
    const categoryOnly = stockingFit({ business_type: "smoke_shop" });
    expect(categoryOnly.score).toBe(35);
    expect(categoryOnly.interest).toBe("unverified");
    expect(categoryOnly.reasons).toEqual(["Smoke shop category"]);
    expect(
      stockingFit({ business_type: "smoke_shop", products_sold: "Pipes and grinders" }).score,
    ).toBe(50);
  });
});
