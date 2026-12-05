export type ReviewDraft = { subject: string; body: string };

/** An approval applies only to these exact contents; edits require review again. */
export function draftFingerprint(draft?: ReviewDraft): string | null {
  if (!draft?.subject.trim() || !draft.body.trim()) return null;
  return JSON.stringify([draft.subject, draft.body]);
}

export function isDraftReviewed(draft: ReviewDraft | undefined, approved?: string): boolean {
  return !!approved && draftFingerprint(draft) === approved;
}
