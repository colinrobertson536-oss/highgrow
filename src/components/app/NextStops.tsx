import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  CalendarDays,
  LocateFixed,
  MapPin,
  Navigation,
  Phone,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getTasks } from "@/lib/tasks.functions";
import { CANNABIS_EVENTS } from "@/lib/cannabis-events";
import { FALLBACK_COORDS, requestUserLocation, useEnsureLocation } from "@/lib/geo-store";
import { nextStops } from "@/lib/next-stops";
import { formatDistance } from "@/lib/proximity";
import { formatDateTime } from "@/lib/format";
import type { LeadRow } from "@/lib/outreach-shared";

export function NextStops({
  leads,
  onOpen,
}: {
  leads: LeadRow[];
  onOpen: (lead: LeadRow) => void;
}) {
  const fetchTasks = useServerFn(getTasks);
  const {
    data: tasks,
    isPending,
    isError,
    refetch,
  } = useQuery({ queryKey: ["tasks"], queryFn: () => fetchTasks() });
  const loc = useEnsureLocation();
  const here = loc.coords ?? FALLBACK_COORDS;
  const fallback =
    !loc.coords || (here.lat === FALLBACK_COORDS.lat && here.lng === FALLBACK_COORDS.lng);
  const { visits, meetings, nearbyEvents } = useMemo(
    () => nextStops(tasks ?? [], CANNABIS_EVENTS, here, new Date()),
    [tasks, here.lat, here.lng],
  );
  const leadById = useMemo(() => new Map(leads.map((lead) => [lead.id, lead])), [leads]);
  const stopName = (title: string, leadId: string | null) => {
    const lead = leadId ? leadById.get(leadId) : undefined;
    return lead ? (
      <Button
        variant="link"
        className="h-auto max-w-full justify-start whitespace-normal p-0 text-left text-sm font-medium text-foreground"
        onClick={() => onOpen(lead)}
      >
        {lead.business_name}
      </Button>
    ) : (
      <Button
        variant="link"
        className="h-auto max-w-full justify-start whitespace-normal p-0 text-left text-sm font-medium text-foreground"
        asChild
      >
        <Link to="/tasks">{title}</Link>
      </Button>
    );
  };

  return (
    <section aria-label="Your next stops" className="border-t border-border pt-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
          <Navigation className="h-4 w-4 text-emerald" />
          Your next stops
        </h2>
        <Button
          variant="ghost"
          size="sm"
          className="h-auto max-w-full whitespace-normal px-0 text-left text-xs text-muted-foreground"
          onClick={requestUserLocation}
          title="Use my current location"
        >
          <LocateFixed className="h-3.5 w-3.5 shrink-0" />
          {fallback ? "From Highlands Ranch (fallback) · Locate me" : "From your location"}
        </Button>
      </div>
      {isError ? (
        <div className="mt-3 flex items-center justify-between gap-2 text-sm text-muted-foreground">
          Visits and meetings couldn't load.
          <Button variant="ghost" size="sm" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : isPending ? (
        <Skeleton className="mt-4 h-24" />
      ) : (
        <>
          <div className="mt-5 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <MapPin className="h-4 w-4 text-emerald" />
              Scheduled visits
            </h3>
            <Button variant="link" size="sm" className="h-auto p-0 text-xs" asChild>
              <Link to="/map">
                Plan route <ArrowUpRight className="h-3 w-3" />
              </Link>
            </Button>
          </div>
          {visits.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No visits scheduled.</p>
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {visits.slice(0, 5).map(({ task, meters }) => {
                const lead = task.lead_id ? leadById.get(task.lead_id) : undefined;
                return (
                  <li key={task.id} className="flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      {stopName(task.title, task.lead_id)}
                      <p className="mt-1 text-xs text-muted-foreground">
                        {Number.isFinite(meters)
                          ? `${formatDistance(meters)} · `
                          : "Distance unavailable · "}
                        {task.due_date ? formatDateTime(task.due_date) : "Date not set"}
                      </p>
                    </div>
                    {lead?.phone && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        title={`Call ${lead.business_name}`}
                        asChild
                      >
                        <a href={`tel:${lead.phone}`} aria-label={`Call ${lead.business_name}`}>
                          <Phone className="h-4 w-4" />
                        </a>
                      </Button>
                    )}
                    {lead?.latitude != null && lead.longitude != null && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        title={`Directions to ${lead.business_name}`}
                        asChild
                      >
                        <a
                          href={`https://www.google.com/maps/dir/?api=1&origin=${here.lat},${here.lng}&destination=${lead.latitude},${lead.longitude}`}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Directions to ${lead.business_name}`}
                        >
                          <Navigation className="h-4 w-4" />
                        </a>
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-4 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Video className="h-4 w-4 text-gold" />
              Upcoming meetings
            </h3>
            <Button variant="link" size="sm" className="h-auto p-0 text-xs" asChild>
              <Link to="/tasks">
                View schedule <ArrowUpRight className="h-3 w-3" />
              </Link>
            </Button>
          </div>
          {meetings.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No upcoming meetings scheduled.</p>
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {meetings.slice(0, 4).map((task) => (
                <li key={task.id} className="py-3">
                  {stopName(task.title, task.lead_id)}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {task.due_date ? formatDateTime(task.due_date) : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <div className="mt-4 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <CalendarDays className="h-4 w-4 text-emerald" />
          Events near you
        </h3>
        <Button variant="link" size="sm" className="h-auto p-0 text-xs" asChild>
          <Link to="/events">
            All events <ArrowUpRight className="h-3 w-3" />
          </Link>
        </Button>
      </div>
      {nearbyEvents.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">No upcoming events listed.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {nearbyEvents.slice(0, 3).map(({ event, meters }) => (
            <li key={event.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Button
                    variant="link"
                    className="h-auto max-w-full justify-start whitespace-normal p-0 text-left text-sm font-medium text-foreground"
                    asChild
                  >
                    <a href={event.url} target="_blank" rel="noreferrer">
                      {event.name}
                    </a>
                  </Button>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {new Date(`${event.start}T12:00:00`).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}{" "}
                    · {event.city}, {event.state}
                    {event.dateConfirmed === false ? " · Dates tentative" : ""}
                  </p>
                </div>
                <span className="shrink-0 pt-1 text-xs text-muted-foreground">
                  {formatDistance(meters)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
