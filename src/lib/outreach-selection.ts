import { isCleanEmail } from "./email-sanitize";

type SelLead = { id: string; email: string | null };

/** Drop ids that no longer exist or whose email can't be sent. Returns `prev` when unchanged. */
export function pruneSelection(prev: Set<string>, leads: SelLead[]): Set<string> {
  if (prev.size === 0) return prev;
  const byId = new Map(leads.map((l) => [l.id, l]));
  const next = new Set(
    Array.from(prev).filter((id) => {
      const l = byId.get(id);
      return l != null && isCleanEmail(l.email);
    }),
  );
  return next.size === prev.size ? prev : next;
}

export type ToggleCtx = {
  lead: SelLead | undefined;
  selectionLocked: boolean;
  guardBlocked: boolean;
  sendLimit: number;
};

/** Pure toggle: deselect always allowed; selecting is gated. */
export function toggleSelection(
  prev: Set<string>,
  id: string,
  ctx: ToggleCtx,
): { next: Set<string>; error?: string } {
  if (prev.has(id)) {
    const next = new Set(prev);
    next.delete(id);
    return { next };
  }
  if (ctx.lead && !isCleanEmail(ctx.lead.email))
    return { next: prev, error: "That email looks invalid — fix it on the lead first." };
  if (ctx.selectionLocked)
    return {
      next: prev,
      error: ctx.guardBlocked
        ? "Sending is blocked right now — selection is locked."
        : "Cooling down between sends — selection is locked until the batch finishes.",
    };
  if (ctx.sendLimit === 0)
    return { next: prev, error: "Sending is paused. Raise the batch limit to select leads." };
  if (prev.size >= ctx.sendLimit)
    return { next: prev, error: `Batch limit is ${ctx.sendLimit}. Deselect one to pick another.` };
  const next = new Set(prev);
  next.add(id);
  return { next };
}
