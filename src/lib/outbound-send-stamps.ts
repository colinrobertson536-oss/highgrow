type SendEvent = { occurred_at: string; provider_message_id?: string | null };
type SentActivity = { created_at: string; metadata?: unknown };

/** Count only proven provider-id duplicates. Legacy/ambiguous rows remain separate. */
export function outboundSendStamps(
  events: readonly SendEvent[],
  activities: readonly SentActivity[],
): number[] {
  const identified = new Map<string, number>();
  const unknown: number[] = [];
  const add = (stamp: string, messageId?: string | null) => {
    const at = Date.parse(stamp);
    if (!Number.isFinite(at))
      throw new Error("Sending checks unavailable — recent send timestamps could not be verified.");
    if (!messageId?.trim()) {
      unknown.push(at);
      return;
    }
    const key = messageId.trim();
    // Latest evidence keeps pacing conservative if the activity is written later.
    identified.set(key, Math.max(identified.get(key) ?? 0, at));
  };
  for (const event of events) add(event.occurred_at, event.provider_message_id);
  for (const activity of activities) {
    const metadata = activity.metadata;
    const info =
      metadata && typeof metadata === "object" && !Array.isArray(metadata)
        ? (metadata as Record<string, unknown>)
        : {};
    const id =
      (info.provider === "mailgun" || info.provider === "gmail") &&
      typeof info.provider_message_id === "string"
        ? info.provider_message_id
        : null;
    add(activity.created_at, id);
  }
  return [...identified.values(), ...unknown];
}
