import type { getLeads } from "@/lib/crm.functions";
import { readJSON, writeJSON } from "@/lib/local-store";
import { isCleanEmail } from "@/lib/email-sanitize";
import { browserKey, type BrowserScope } from "@/lib/browser-drafts";
export { isRateLimited } from "@/lib/send-pacing";

export type LeadRow = Awaited<ReturnType<typeof getLeads>>[number];

// Creators pushed from the Social tab are leads tagged "creator" / sourced
// from "social" — they get a badge and float above stores in the list.
export const isCreatorLead = (l: LeadRow) =>
  l.source === "social" || (l.tags ?? []).includes("creator");

export type Override = { subject: string; body: string };
export const OVERRIDES_KEY = "jap.outreach-overrides";
export const OVERRIDES_EVENT = "jap-outreach-overrides";
export const readOverrides = (scope: BrowserScope) =>
  readJSON<Record<string, Override>>(browserKey(OVERRIDES_KEY, scope), {});
export function saveOverride(scope: BrowserScope, id: string, val: Override) {
  // Never evict: a customized email stays exactly as written until it's sent.
  writeJSON(browserKey(OVERRIDES_KEY, scope), { ...readOverrides(scope), [id]: val });
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OVERRIDES_EVENT));
}

export const EMAIL_OK = /\S+@\S+\.\S+/;

/** Single source of truth for "can this lead be emailed right now". */
export function isSendable(
  l: { id: string; email: string | null },
  sentIds: Set<string>,
  emailedSet: Set<string>,
  wasAddressEmailed: (email: string | null) => boolean,
): boolean {
  return (
    isCleanEmail(l.email) &&
    !sentIds.has(l.id) &&
    !emailedSet.has(l.id) &&
    !wasAddressEmailed(l.email)
  );
}
