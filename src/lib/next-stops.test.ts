import { describe, expect, it } from "vitest";
import { nextStops, type ScheduledStop } from "./next-stops";
import type { CannabisEvent } from "./cannabis-events";

const now = new Date("2026-10-12T12:00:00");
const here = { lat: 39.7392, lng: -104.9903 };
const visit = (id: string, latitude: number | null, longitude: number | null): ScheduledStop => ({
  id,
  title: id,
  task_type: "visit_store",
  status: "open",
  due_date: "2026-10-13T12:00:00",
  lead_id: id,
  leads: { latitude, longitude },
});
const event = (id: string, city: string, state: string, end = "2026-10-14"): CannabisEvent => ({
  id,
  name: id,
  city,
  state,
  start: "2026-10-13",
  end,
  category: "conference",
  country: "USA",
  url: "https://example.com",
  blurb: "",
  b2b: true,
});
describe("Your next stops", () => {
  it("puts visits closest to the current position first, with unknown distances last", () => {
    const tasks = [
      visit("far", 36.1699, -115.1398),
      visit("unknown", null, null),
      visit("near", here.lat, here.lng),
    ];
    expect(nextStops(tasks, [], here, now).visits.map((v) => v.task.id)).toEqual([
      "near",
      "far",
      "unknown",
    ]);
    expect(nextStops(tasks, [], { lat: 36.1699, lng: -115.1398 }, now).visits[0].task.id).toBe(
      "far",
    );
  });
  it("does not show completed or cancelled visits as scheduled stops", () => {
    expect(
      nextStops(
        [
          { ...visit("done", 0, 0), status: "completed" },
          { ...visit("cancelled", 0, 0), status: "cancelled" },
        ],
        [],
        here,
        now,
      ).visits,
    ).toEqual([]);
  });
  it("shows only upcoming open meetings, soonest first", () => {
    const base = { ...visit("base", null, null), task_type: "meeting" };
    const tasks = [
      { ...base, id: "later", due_date: "2026-10-15T12:00:00" },
      { ...base, id: "past", due_date: "2026-10-11T12:00:00" },
      { ...base, id: "soon", due_date: "2026-10-13T12:00:00" },
    ];
    expect(nextStops(tasks, [], here, now).meetings.map((m) => m.id)).toEqual(["soon", "later"]);
  });
  it("suggests closest upcoming events and excludes ended events", () => {
    const events = [
      event("far", "Las Vegas", "NV"),
      event("ended", "Denver", "CO", "2026-10-11"),
      event("near", "Denver", "CO"),
    ];
    expect(nextStops([], events, here, now).nearbyEvents.map((e) => e.event.id)).toEqual([
      "near",
      "far",
    ]);
  });
});

describe("Your next stops without a location", () => {
  it("keeps visits and events in date order when there's no location", () => {
    const r = nextStops(
      [visit("b", 39.7, -104.9), visit("a", null, null)],
      [event("later", "Denver", "CO", "2026-10-20"), event("soon", "Nowhere", "ZZ")],
      null,
      now,
    );
    expect(r.visits.map((v) => v.meters)).toEqual([Infinity, Infinity]);
    expect(r.nearbyEvents.map((e) => e.event.id)).toEqual(["later", "soon"]);
  });
});
