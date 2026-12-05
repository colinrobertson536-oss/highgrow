import { Clock, Inbox, Mail, Phone } from "lucide-react";

export type OutreachView = "email" | "sent" | "followup" | "call";
export function OutreachNav({
  value,
  onChange,
  emailCount,
  callCount,
}: {
  value: OutreachView;
  onChange: (value: OutreachView) => void;
  emailCount: number;
  callCount: number;
}) {
  const views = [
    { id: "email" as const, label: "Email", icon: Mail, count: emailCount },
    { id: "sent" as const, label: "Sent", icon: Inbox, count: null },
    { id: "followup" as const, label: "Follow-ups", icon: Clock, count: null },
    { id: "call" as const, label: "Cold call", icon: Phone, count: callCount },
  ];
  return (
    <nav
      aria-label="Outreach views"
      className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-muted/40 p-1.5 sm:flex sm:flex-wrap"
    >
      {views.map((view) => (
        <button
          key={view.id}
          type="button"
          aria-label={view.count !== null ? `${view.label} ${view.count}` : view.label}
          aria-pressed={value === view.id}
          onClick={() => onChange(view.id)}
          className={
            "flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:flex-1 " +
            (value === view.id
              ? "bg-card text-foreground shadow-sm ring-1 ring-border"
              : "text-muted-foreground hover:bg-card/60 hover:text-foreground")
          }
        >
          <view.icon
            aria-hidden="true"
            className={"h-4 w-4 shrink-0 " + (value === view.id ? "text-emerald" : "")}
          />
          {view.label}
          {view.count !== null && (
            <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] tabular-nums">
              {view.count}
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}
