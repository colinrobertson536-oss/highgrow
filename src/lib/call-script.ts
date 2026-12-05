// Rough cold-call outline for a lead, tuned for Just a Pinch wholesale.
// Gives the rep a natural talk-track — not a word-for-word script.

export type ScriptLead = {
  business_name: string;
  owner_name: string | null;
  buyer_name?: string | null;
  city: string | null;
  state: string | null;
  business_type?: string | null;
};

export type CallScript = {
  opener: string;
  pitch: string;
  ask: string;
  objections: { q: string; a: string }[];
};

function firstName(full: string | null | undefined): string {
  if (!full) return "";
  return full.trim().split(/\s+/)[0] || "";
}

export function generateCallScript(lead: ScriptLead): CallScript {
  const name = firstName(lead.buyer_name) || firstName(lead.owner_name);
  const biz = lead.business_name;
  const greet = name
    ? `Hi, is this ${name}?`
    : `Hi, who am I speaking with about buying decisions at ${biz}?`;
  const shop = lead.business_type === "dispensary" ? "dispensary" : "shop";
  const local = lead.city ? ` I'm reaching out to a few shops around ${lead.city}.` : "";

  return {
    opener: `${greet} This is Colin with Just a Pinch.${local} Do you have 30 seconds? I'll be quick.`,
    pitch: `We make an auto loader that packs a bowl in a couple seconds — no mess, no green fingers, keeps the counter clean. It's a low-cost impulse item that does really well at the register in a ${shop} like ${biz}.`,
    ask: `I'd love to send ${biz} a free sample and our wholesale pricing so you can try it. What's the best email to send that to, and who handles new products?`,
    objections: [
      {
        q: `"We're not taking on new products right now."`,
        a: `Totally understand — no commitment. Let me just drop a sample in the mail so it's on your radar when you are. Fair?`,
      },
      {
        q: `"How much is it / what are the margins?"`,
        a: `It's priced as an easy impulse buy, and the wholesale margin is strong. I'll email the exact line sheet so you can see the numbers — what's the best address?`,
      },
      {
        q: `"Send me some info."`,
        a: `Will do. I'll send a short email with a video link (justapinch.us) and pricing today. Mind if I follow up next week after you've had a look?`,
      },
      {
        q: `"I'm busy right now."`,
        a: `No problem — I'll keep it to one email. What's the best address and I'll get out of your hair?`,
      },
    ],
  };
}
