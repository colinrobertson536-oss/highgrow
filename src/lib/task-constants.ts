// Client-safe task constants.
export type TaskType =
  | "call"
  | "email"
  | "meeting"
  | "visit_store"
  | "send_sample"
  | "check_in"
  | "other";

export const TASK_TYPES: { value: TaskType; label: string }[] = [
  { value: "call", label: "Call" },
  { value: "email", label: "Email" },
  { value: "meeting", label: "Meeting" },
  { value: "visit_store", label: "Visit Store" },
  { value: "send_sample", label: "Send Sample" },
  { value: "check_in", label: "Check In" },
  { value: "other", label: "Other" },
];

export const TASK_TYPE_LABEL: Record<string, string> = Object.fromEntries(
  TASK_TYPES.map((t) => [t.value, t.label]),
);
