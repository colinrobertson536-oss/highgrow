// Client-safe helper: logs an activity row using a provided Supabase client.
// Used inside server-function handlers (passed the request-scoped client).
import type { SupabaseClient } from "@supabase/supabase-js";

export type ActivityAction =
  | "lead_created"
  | "lead_updated"
  | "lead_archived"
  | "stage_changed"
  | "note_added"
  | "note_pinned"
  | "task_created"
  | "task_completed"
  | "email_copied"
  | "email_sent"
  | "email_replied"
  | "email_bounced"
  | "email_unsubscribed"
  | "call_made"
  | "lead_imported"
  | "attachment_added"
  | "tag_added"
  | "tag_removed"
  | "follow_up_scheduled"
  | "contact_updated"
  | "lead_merged";

export async function logActivity(
  supabase: SupabaseClient,
  input: {
    org_id: string;
    lead_id?: string | null;
    actor_id?: string | null;
    action: ActivityAction;
    detail?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  try {
    await supabase.from("activity_logs").insert({
      org_id: input.org_id,
      lead_id: input.lead_id ?? null,
      actor_id: input.actor_id ?? null,
      action: input.action,
      detail: input.detail ?? null,
      metadata: input.metadata ?? {},
    });
  } catch {
    // Activity logging must never break the primary mutation.
  }
}

export const ACTIVITY_LABEL: Record<string, string> = {
  lead_created: "created the lead",
  lead_updated: "updated the lead",
  lead_archived: "archived the lead",
  stage_changed: "changed the stage",
  note_added: "added a note",
  task_created: "created a task",
  task_completed: "completed a task",
  email_copied: "copied an email template",
  email_sent: "sent an email",
  email_replied: "received a reply",
  call_made: "logged a cold call",
  lead_imported: "imported the lead",
  note_pinned: "pinned a note",
  attachment_added: "added an attachment",
  tag_added: "added tags",
  tag_removed: "removed a tag",
  follow_up_scheduled: "scheduled a follow-up",
  contact_updated: "updated contact info",
  lead_merged: "merged duplicate leads",
};
