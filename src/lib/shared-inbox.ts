type InboxLead = { id: string; email?: string | null; org_id?: string | null };

/** Exact mailbox grouping only. Never guess aliases, ownership or buying authority. */
export function inboxKey(email?: string | null, orgId?: string | null): string {
  const address = email?.trim().toLowerCase() ?? "";
  if (!address) return "";
  return orgId ? JSON.stringify([orgId, address]) : address;
}

export function groupByInbox<T extends InboxLead>(
  leads: readonly T[],
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const lead of leads) {
    const key = inboxKey(lead.email, lead.org_id);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(lead);
    else groups.set(key, [lead]);
  }
  return groups;
}

/** Preserve the caller's order and records; skip blank addresses and repeated inboxes. */
export function uniqueInboxLeads<T extends InboxLead>(
  leads: readonly T[],
): T[] {
  const seen = new Set<string>();
  return leads.filter((lead) => {
    const key = inboxKey(lead.email, lead.org_id);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
