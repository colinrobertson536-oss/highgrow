// Natural-sounding wholesale outreach drafts for Just a Pinch.
// Product: an "auto loader" that quickly packs bowls without getting your
// hands dirty and keeps your space clean. These read like a real founder/rep
// typed them — plain, specific, no AI/marketing filler.

export type DraftLead = {
  business_name: string;
  owner_name: string | null;
  city: string | null;
  state: string | null;
  business_type?: string | null;
};

export type EmailDraft = { subject: string; body: string };

const SITE = "justapinch.us";
const SIGNOFF =
  "Thanks,\nThe Just a Pinch team\njustapinch.us · TikTok @justapinch_ / @pinch_burner";

function firstName(full: string | null): string {
  if (!full) return "there";
  return full.trim().split(/\s+/)[0] || "there";
}

function placePhrase(lead: DraftLead): string {
  if (lead.city && lead.state) return `over in ${lead.city}`;
  if (lead.city) return `in ${lead.city}`;
  if (lead.state) return `in ${lead.state}`;
  return "in your area";
}

function shopWord(lead: DraftLead): string {
  return lead.business_type === "dispensary" ? "dispensary" : "shop";
}

export function generateDrafts(lead: DraftLead): EmailDraft[] {
  const name = firstName(lead.owner_name);
  const biz = lead.business_name;
  const where = placePhrase(lead);
  const shop = shopWord(lead);

  return [
    {
      subject: `A cleaner way to pack bowls — for ${biz}`,
      body: `Hi ${name},

I'm with Just a Pinch. We make an auto loader that packs a bowl in a couple seconds — no mess, no green fingers, and it keeps the counter clean. Customers love how simple it is, and it moves fast as an impulse add-on at the register.

I came across ${biz} ${where} and thought it'd be a great fit for your ${shop}. Could I send you a sample and our wholesale pricing to take a look?

You can see it in action at ${SITE}.

${SIGNOFF}`,
    },
    {
      subject: `Wholesale for ${biz}`,
      body: `Hey ${name},

Quick one — I run wholesale for Just a Pinch. Our auto loader lets people pack bowls quick and clean without getting their hands dirty, and it's an easy grab-and-go item for a ${shop} like yours.

We're working with a few spots ${where} and I'd love to get ${biz} set up too. Want me to send the line sheet and a sample so you can try it yourself?

More at ${SITE} (and on TikTok @justapinch_).

${SIGNOFF}`,
    },
    {
      subject: `Dropping a sample by ${biz}?`,
      body: `Hi ${name},

I'll be around ${where} soon and wanted to see if I could drop off a Just a Pinch sample for ${biz}. It's an auto loader that packs bowls fast and keeps everything clean — the kind of thing customers pick up once and come back for.

If a quick call is easier, let me know a good time. Either way, here's a look: ${SITE}.

${SIGNOFF}`,
    },
  ];
}
