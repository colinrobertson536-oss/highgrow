import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Bell,
  CalendarClock,
  Clock,
  Sparkles,
  UserPlus,
  CheckCircle2,
  Flame,
} from "lucide-react";
import { getNotifications, type CrmNotification } from "@/lib/crm.functions";
import { relativeDate } from "@/lib/format";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";

const iconFor: Record<CrmNotification["kind"], typeof Bell> = {
  hot: Flame,
  follow_up: CalendarClock,
  overdue: CalendarClock,
  due_today: Clock,
  no_contact: UserPlus,
  digest: Sparkles,
  encouragement: CheckCircle2,
};

const toneClass: Record<CrmNotification["tone"], string> = {
  warning: "bg-gold/15 text-gold",
  info: "bg-emerald/15 text-emerald",
  success: "bg-emerald/15 text-emerald",
};

export function NotificationCenter() {
  const navigate = useNavigate();
  const fetchNotifications = useServerFn(getNotifications);

  const { data } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => fetchNotifications(),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const items = data ?? [];
  const actionable = items.filter((n) => n.kind !== "encouragement" || n.id !== "all-clear").length;
  const showDot = items.some((n) => n.tone === "warning");

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          className="relative rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label="Notifications"
        >
          <Bell className="h-[18px] w-[18px]" />
          {showDot && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-gold" />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(520px,calc(100vw-1rem))] p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <span className="text-sm font-semibold">Notifications</span>
          {actionable > 0 && (
            <span className="rounded-full bg-emerald/15 px-2 py-0.5 text-xs font-medium text-emerald">
              {actionable} to act on
            </span>
          )}
        </div>
        <ScrollArea className="max-h-[min(75vh,720px)]">
          <div className="divide-y divide-border/60">
            {items.map((n) => {
              const Icon = iconFor[n.kind];
              const clickable = !!n.lead_id;
              return (
                <button
                  key={n.id}
                  disabled={!clickable}
                  onClick={() =>
                    n.lead_id && navigate({ to: "/leads/$leadId", params: { leadId: n.lead_id } })
                  }
                  className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors ${
                    clickable ? "hover:bg-accent/50" : "cursor-default"
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${toneClass[n.tone]}`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{n.title}</div>
                    <div className="line-clamp-2 text-xs text-muted-foreground">{n.detail}</div>
                  </div>
                  {n.when && (
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      {relativeDate(n.when)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
