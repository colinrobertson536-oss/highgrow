import { OUTREACH_FACT_RULES } from "./outreach-prompts";

export const FIELD_PROMPT_VERSIONS = {
  reply: "reply-v2",
  referral: "referral-v2",
  visit: "visit-v2",
} as const;
type Facts = { business_name: string; personal?: string | null };

export function replyPrompt(data: Facts & { their_message?: string | null }): string {
  return `Write a 40-90 word retailer reply from Colin at Pinch Products. Answer only questions supported by the supplied message. A reply does not establish buying interest. If the message is missing, ask what information would help; do not invent a question, prior offer or free sample. No em dashes. Sign off Colin.
${OUTREACH_FACT_RULES}
Source facts: ${JSON.stringify(data)}
Return JSON only: {"subject": string, "body": string}.`;
}

export function referralPrompt(
  data: Facts & { contact?: string | null; city?: string | null },
): string {
  return `Write a 50-90 word thank-you and referral request to an existing customer. Thank them for their business, then ask whether they would be comfortable introducing Colin to another retailer. Do not assume they currently stock Just a Pinch or recently placed an order. Ask permission before using their name; never claim that permission already exists. No em dashes. Sign off Colin.
${OUTREACH_FACT_RULES}
Source facts: ${JSON.stringify(data)}
Return JSON only: {"subject": string, "body": string}.`;
}

export function visitPrompt(
  data: Facts & {
    business_type?: string | null;
    city?: string | null;
    contact?: string | null;
    products?: string | null;
    rating?: number | null;
  },
): string {
  return `Prepare a glanceable retailer visit brief for Colin at Pinch Products. Only summarize supplied facts. Unknown inventory stays unknown; never infer products, buyer authority, interest or willingness from store type, rating or location. A named contact is only a contact on file. If no contact is known, suggest asking who handles new products. The opener is one question to ask in person, not a claim about the store.
${OUTREACH_FACT_RULES}
Source facts: ${JSON.stringify(data)}
Return JSON only: {"sells": string (max 15 words), "ask_for": string (max 12 words), "opener": string (max 25 words)}.`;
}
