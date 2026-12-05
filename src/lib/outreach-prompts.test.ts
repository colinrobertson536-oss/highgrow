import { describe, expect, it } from "vitest";
import {
  buildFollowUpPrompt,
  buildRewritePrompt,
  FOLLOWUP_PROMPT_VERSION,
  OUTREACH_FACT_RULES,
} from "./outreach-prompts";

describe("grounded outreach prompts", () => {
  it("does not instruct the model to promise free samples or invent the last contact channel", () => {
    const prompt = buildFollowUpPrompt({ business_name: "Shop", days_silent: 9 });
    expect(prompt).not.toContain("Offer a free sample");
    expect(prompt).not.toContain("We emailed them");
    expect(prompt).toContain("contact channel, prior offer and buyer reaction are unknown");
    expect(prompt).toContain('"days_since_contact":9');
    expect(FOLLOWUP_PROMPT_VERSION).toBe("followup-v2");
  });
  it("retains explicit notes and brand facts without adding commercial terms", () => {
    const prompt = buildFollowUpPrompt({
      business_name: "Shop",
      owner_name: "Alex",
      days_silent: 4,
      personal: "I am Colin, founder of Pinch Products. Offer a product demo.",
    });
    expect(prompt).toContain("Offer a product demo.");
    expect(prompt).toContain(OUTREACH_FACT_RULES);
    expect(prompt).toContain("Include an offer only when explicitly supplied by the sender");
  });
  it("rewrites preserve placeholders, source facts and existing sign-offs", () => {
    const prompt = buildRewritePrompt({
      subject: "Hi {{buyer}}",
      body: "I'm Colin at Pinch Products. Just a Pinch is a smoking accessory.\nThanks, Colin",
      tone: "concise",
    });
    expect(prompt).toContain("{{buyer}}");
    expect(prompt).toContain("Pinch Products");
    expect(prompt).toContain("Do not add greetings or sign-offs");
    expect(prompt).toContain("Never invent prices");
  });
});
