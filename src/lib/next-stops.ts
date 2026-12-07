import { eventCoords, type CannabisEvent } from "@/lib/cannabis-events";
import { haversineMeters } from "@/lib/proximity";

export type ScheduledStop = {
  id: string;
  title: string;
  task_type: string;
  status: string;
  due_date: string | null;
  lead_id: string | null;
  leads: { latitude: number | null; longitude: number | null } | null;
};

/** Nearest first; unknown distances (Infinity) last and equal to each other. */
const byMeters = (a: { meters: number }, b: { meters: number }) =>
  a.meters === b.meters ? 0 : a.meters < b.meters ? -1 : 1;

export function nextStops<T extends ScheduledStop>(
  tasks: T[],
  events: CannabisEvent[],
  here: { lat: number; lng: number } | null,
  now: Date,
) {
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const distance = (lead: ScheduledStop["leads"]) =>
    here && lead?.latitude != null && lead.longitude != null
      ? haversineMeters(here.lat, here.lng, lead.latitude, lead.longitude)
      : Infinity;
  const open = tasks.filter((t) => t.status === "open");
  const visits = open
    .filter((t) => t.task_type === "visit_store")
    .map((task) => ({ task, meters: distance(task.leads) }))
    .sort(
      (a, b) =>
        byMeters(a, b) || (a.task.due_date ?? "9999").localeCompare(b.task.due_date ?? "9999"),
    );
  const meetings = open
    .filter((t) => t.task_type === "meeting" && t.due_date && new Date(t.due_date) >= now)
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));
  const nearbyEvents = events
    .filter((e) => new Date(`${e.end}T23:59:59`) >= dayStart)
    .flatMap((event) => {
      const coords = eventCoords(event);
      if (!here) return [{ event, meters: Infinity }];
      return coords
        ? [{ event, meters: haversineMeters(here.lat, here.lng, coords.lat, coords.lng) }]
        : [];
    })
    .sort((a, b) => byMeters(a, b) || a.event.start.localeCompare(b.event.start));
  return { visits, meetings, nearbyEvents };
}
