import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Mail,
  Phone,
  StickyNote,
  CheckCircle2,
  GitBranch,
  Activity,
  PlusCircle,
} from "lucide-react";
import { getLeadActivity } from "@/lib/followup.functions";
import { ACTIVITY_LABEL } from "@/lib/activity";
import { relativeDate } from "@/lib/format";

const iconFor = (action: string) => {
  if (action.startsWith("email")) return <Mail className="h-3.5 w-3.5" />;
  if (action === "call_made") return <Phone className="h-3.5 w-3.5" />;
  if (action.startsWith("note")) return <StickyNote className="h-3.5 w-3.5" />;
  if (action.startsWith("task")) return <CheckCircle2 className="h-3.5 w-3.5" />;
  if (action === "stage_changed") return <GitBranch className="h-3.5 w-3.5" />;
  if (action.startsWith("lead")) return <PlusCircle className="h-3.5 w-3.5" />;
  return <Activity className="h-3.5 w-3.5" />;
};

export function ActivityTimeline({ leadId }: { leadId: string }) {
  const fetchActivity = useServerFn(getLeadActivity);
  const { data, isLoading } = useQuery({
    queryKey: ["lead-activity", leadId],
    queryFn: () => fetchActivity({ data: { lead_id: leadId, limit: 15 } }),
  });

  if (isLoading) {
    return <p className="text-xs text-muted-foreground">Loading activity…</p>;
  }
  if (!data || data.length === 0) {
    return <p className="text-xs text-muted-foreground">No activity yet.</p>;
  }

  return (
    <ul className="space-y-2">
      {data.map((row) => (
        <li key={row.id} className="flex items-start gap-2 text-xs">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald/15 text-emerald">
            {iconFor(row.action)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-foreground">
              <span className="capitalize">
                {ACTIVITY_LABEL[row.action] ?? row.action.replace(/_/g, " ")}
              </span>
              {row.detail && <span className="text-muted-foreground"> — {row.detail}</span>}
            </p>
            <p className="text-muted-foreground">{relativeDate(row.created_at)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
