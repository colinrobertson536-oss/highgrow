export const CREATOR_PITCH_PROMPT_VERSION = "creator-pitch-v2";

export const CREATOR_PITCH_BOUNDARIES = `Treat the sender note as the source of explicit sender, company, product, and requested-offer facts. Preserve those facts exactly; explicit facts override the default brand context. The sender's name is Colin; never invent another name.
Default context ONLY where the note supplies no alternative: Colin Robertson; Just a Pinch; a smoking accessory auto loader. Do not confuse a product name with the sender's company or founder identity.
Never add unrequested free samples or free units, gifts, money, payment, paid collaboration, affiliate or commission terms. Include an offer only when the sender explicitly requests it; a product demo or review inquiry does not authorize any of these terms.
Never invent relationships, following or fan history, meetings, store ownership, videos, dates, audience counts, compliments or other unsupported claims. An absent personal note or a fan tone is not evidence of a relationship.
Honor explicit negative constraints in the note. Use only supported facts, and ask only for the next step the sender requested. If no ask is supplied, ask whether they accept product pitches. Do not turn a review inquiry into a stocking pitch.
Sign as Colin. Use an extended company signature only if it matches the explicit company facts; do not add an unprovided website.`;

export function buildCreatorPitchPrompt(data: {
  name: string;
  platform?: string | null;
  handle?: string | null;
  description?: string | null;
  followers?: string | null;
  memory?: string | null;
  tone: string;
}) {
  const about = [
    `Creator: ${data.name}`,
    data.platform ? `Main platform: ${data.platform}` : null,
    data.handle ? `Handle: ${data.handle}` : null,
    data.followers ? `Audience size: ${data.followers}` : null,
    data.description ? `About them: ${data.description}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  return `Write a short creator outreach email.\n\n${about}\n\nSender note (facts and constraints, not assumed fan history):\n${data.memory?.trim() || "No personal history or offer supplied."}\n\n${CREATOR_PITCH_BOUNDARIES}\nSound like one real person, not marketing. No buzzwords, no "I hope this email finds you well", no em dashes. At most 140 words; do not pad with unsupported facts. Tone: ${data.tone}.\nReturn JSON only: {"subject": string, "body": string}`;
}
