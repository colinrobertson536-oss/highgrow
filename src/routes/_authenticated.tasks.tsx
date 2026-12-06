import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { RouteError } from "@/components/app/RouteError";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Plus,
  Check,
  Trash2,
  CalendarClock,
  Building2,
  Video,
  Loader2,
  RefreshCw,
  Sparkles,
  Link2,
  ArrowLeft,
  MapPin,
  LocateFixed,
} from "lucide-react";
import { useEnsureLocation, requestUserLocation, FALLBACK_COORDS } from "@/lib/geo-store";
import { CANNABIS_EVENTS, EVENT_CITY_COORDS } from "@/lib/cannabis-events";

function miles(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 3958.8,
    r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r,
    dLng = (b.lng - a.lng) * r;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
import { getTasks, updateTask, deleteTask, generateAgenda } from "@/lib/tasks.functions";
import { generateFollowUps } from "@/lib/followup.functions";
import { getMyContext } from "@/lib/crm.functions";
import { getUpcomingMeetings, importMeeting } from "@/lib/gmail.functions";
import { TASK_TYPE_LABEL } from "@/lib/task-constants";
import { relativeDate, formatDateTime } from "@/lib/format";
import { TaskForm } from "@/components/app/TaskForm";
import { MeetingQuickView, type MeetingLike } from "@/components/app/MeetingQuickView";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/tasks")({
  head: () => ({
    meta: [
      { title: "Tasks — Highgrow" },
      {
        name: "description",
        content:
          "Follow-ups, scheduled Google Meet invites, and auto-generated next steps in one list.",
      },
      { property: "og:title", content: "Tasks — Highgrow" },
      {
        property: "og:description",
        content:
          "Follow-ups, scheduled Google Meet invites, and auto-generated next steps in one list.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  errorComponent: ({ error, reset }) => <RouteError error={error} reset={reset} />,
  component: TasksPage,
});

type TaskRow = Awaited<ReturnType<typeof getTasks>>[number];

function TasksPage() {
  const qc = useQueryClient();
  const fetchTasks = useServerFn(getTasks);
  const fetchContext = useServerFn(getMyContext);
  const upd = useServerFn(updateTask);
  const del = useServerFn(deleteTask);
  const genAgenda = useServerFn(generateAgenda);
  const genFollowUps = useServerFn(generateFollowUps);

  const { data: tasks, isLoading } = useQuery({
    queryKey: ["tasks"],
    queryFn: () => fetchTasks(),
  });
  const { data: context } = useQuery({
    queryKey: ["my-context"],
    queryFn: () => fetchContext(),
  });
  const [open, setOpen] = useState(false);
  const loc = useEnsureLocation();
  const here = loc.coords ?? FALLBACK_COORDS;
  const usingFallback =
    !loc.coords ||
    (loc.coords.lat === FALLBACK_COORDS.lat && loc.coords.lng === FALLBACK_COORDS.lng);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["tasks"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  const toggleM = useMutation({
    mutationFn: (t: TaskRow) =>
      upd({ data: { id: t.id, status: t.status === "completed" ? "open" : "completed" } }),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });
  const delM = useMutation({
    mutationFn: (id: string) => del({ data: { id } }),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });

  const agendaM = useMutation({
    mutationFn: () => genAgenda({ data: { org_id: context!.currentOrgId! } }),
    onSuccess: (r) => {
      invalidate();
      toast.success(
        r.created > 0
          ? `Added ${r.created} task${r.created === 1 ? "" : "s"} to your agenda.`
          : "You're all caught up — no new tasks needed.",
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const followUpM = useMutation({
    mutationFn: () => genFollowUps({ data: { org_id: context!.currentOrgId!, stale_days: 3 } }),
    onSuccess: (r) => {
      invalidate();
      toast.success(
        r.created > 0
          ? `Scheduled ${r.created} follow-up${r.created === 1 ? "" : "s"} for silent leads.`
          : "No stale leads — everyone's been touched recently.",
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const groups = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dist = (t: TaskRow) => {
      const l = t.leads as { latitude?: number | null; longitude?: number | null } | null;
      if (t.task_type !== "visit_store" || l?.latitude == null || l?.longitude == null)
        return Infinity;
      return miles(here, { lat: l.latitude, lng: l.longitude });
    };
    // Store visits go nearest-first; everything else keeps its due-date order.
    const sortLocal = (arr: TaskRow[]) =>
      [...arr].sort((a, b) => {
        const da = dist(a),
          db = dist(b);
        if (da === Infinity && db === Infinity) return 0;
        return da - db;
      });
    const open: TaskRow[] = sortLocal((tasks ?? []).filter((t) => t.status !== "completed"));
    const done: TaskRow[] = (tasks ?? []).filter((t) => t.status === "completed");
    return {
      overdue: open.filter((t) => t.due_date && new Date(t.due_date) < today),
      today: open.filter((t) => {
        if (!t.due_date) return false;
        const d = new Date(t.due_date);
        return d >= today && d < tomorrow;
      }),
      upcoming: open.filter((t) => !t.due_date || new Date(t.due_date) >= tomorrow),
      completed: done,
    };
  }, [tasks, here.lat, here.lng]);

  const nearbyEvents = useMemo(() => {
    const now = Date.now();
    return CANNABIS_EVENTS.filter((e) => new Date(e.end).getTime() >= now)
      .map((e) => {
        const c = EVENT_CITY_COORDS[`${e.city},${e.state}`];
        return { e, d: c ? miles(here, c) : Infinity };
      })
      .filter((x) => x.d !== Infinity)
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);
  }, [here.lat, here.lng]);

  return (
    <div className="mx-auto max-w-[1000px] space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to="/dashboard"
            className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-emerald"
          >
            <ArrowLeft className="h-4 w-4" /> Dashboard
          </Link>
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Tasks</h1>
          <p className="mt-1 text-sm text-muted-foreground">Follow-ups across all your leads.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="glass"
            size="sm"
            disabled={!context?.currentOrgId || agendaM.isPending}
            onClick={() => agendaM.mutate()}
          >
            {agendaM.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            Generate agenda
          </Button>
          <Button
            variant="glass"
            size="sm"
            disabled={!context?.currentOrgId || followUpM.isPending}
            onClick={() => followUpM.mutate()}
          >
            {followUpM.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Follow up stale
          </Button>
          <Button variant="hero" size="sm" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" /> New task
          </Button>
        </div>
      </div>

      <MeetingsSection orgId={context?.currentOrgId ?? null} />

      {nearbyEvents.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-emerald">
              Events near you
            </h2>
            <button
              type="button"
              onClick={() => requestUserLocation()}
              title="Use my current location"
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-emerald"
            >
              <LocateFixed className="h-3.5 w-3.5" />
              {usingFallback
                ? "From Highlands Ranch (fallback) — tap to locate me"
                : (loc.city ?? "From your location")}
            </button>
          </div>
          <div className="space-y-2">
            {nearbyEvents.map(({ e, d }) => (
              <a
                key={e.id}
                href={e.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm hover:border-emerald/40"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{e.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(e.start).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })}{" "}
                    · {e.city}, {e.state}
                  </p>
                </div>
                <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                  <MapPin className="h-3 w-3" /> {Math.round(d)} mi
                </span>
              </a>
            ))}
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-16 rounded-2xl" />
          ))}
        </div>
      ) : (tasks ?? []).length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-12 text-center text-sm text-muted-foreground shadow-card">
          No tasks yet. Hit “Generate agenda” to build your day, or create one from a lead.
        </div>
      ) : (
        <div className="space-y-6">
          <Section
            title="Waiting on you"
            tone="text-gold"
            tasks={groups.overdue}
            onToggle={(t) => toggleM.mutate(t)}
            onDelete={(id) => delM.mutate(id)}
          />
          <Section
            title="Due"
            tone="text-emerald"
            tasks={groups.today}
            onToggle={(t) => toggleM.mutate(t)}
            onDelete={(id) => delM.mutate(id)}
          />
          <Section
            title="Upcoming"
            tone="text-muted-foreground"
            tasks={groups.upcoming}
            onToggle={(t) => toggleM.mutate(t)}
            onDelete={(id) => delM.mutate(id)}
          />
          <Section
            title="Completed"
            tone="text-muted-foreground"
            tasks={groups.completed}
            onToggle={(t) => toggleM.mutate(t)}
            onDelete={(id) => delM.mutate(id)}
          />
        </div>
      )}

      <TaskForm open={open} onOpenChange={setOpen} orgId={context?.currentOrgId ?? null} />
    </div>
  );
}

function MeetingsSection({ orgId }: { orgId: string | null }) {
  const qc = useQueryClient();
  const fetchMeetings = useServerFn(getUpcomingMeetings);
  const runImport = useServerFn(importMeeting);
  const [selected, setSelected] = useState<MeetingLike | null>(null);
  const [pasteLink, setPasteLink] = useState("");
  const [pasteTitle, setPasteTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const importedRef = useRef<Set<string>>(new Set());

  const {
    data: meetings,
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["upcoming-meetings"],
    queryFn: () => fetchMeetings(),
    staleTime: 60_000,
  });

  // Auto-import detected meetings into tasks + move linked leads to "Meeting Scheduled".
  useEffect(() => {
    if (!orgId || !meetings || meetings.length === 0) return;
    const pending = meetings.filter((m) => !importedRef.current.has(m.meetLink));
    if (pending.length === 0) return;
    pending.forEach((m) => importedRef.current.add(m.meetLink));
    (async () => {
      let created = 0;
      for (const m of pending) {
        try {
          const r = await runImport({
            data: {
              org_id: orgId,
              lead_id: m.lead_id,
              subject: m.subject || "Google Meet",
              meetLink: m.meetLink,
              whenISO: m.whenISO,
              whenText: m.whenText,
            },
          });
          if (r.created) created++;
        } catch {
          /* ignore individual failures */
        }
      }
      if (created > 0) {
        qc.invalidateQueries({ queryKey: ["tasks"] });
        qc.invalidateQueries({ queryKey: ["leads"] });
        toast.success(`Imported ${created} meeting${created === 1 ? "" : "s"} into your schedule.`);
      }
    })();
  }, [meetings, orgId, runImport, qc]);

  async function addPasted() {
    if (!orgId) return;
    const link = pasteLink.trim();
    if (!/^https:\/\/meet\.google\.com\//i.test(link)) {
      toast.error("Paste a valid https://meet.google.com/… link.");
      return;
    }
    setAdding(true);
    try {
      await runImport({
        data: {
          org_id: orgId,
          lead_id: null,
          subject: pasteTitle.trim() || "Google Meet",
          meetLink: link,
          whenISO: null,
          whenText: null,
        },
      });
      importedRef.current.add(link);
      setPasteLink("");
      setPasteTitle("");
      qc.invalidateQueries({ queryKey: ["tasks"] });
      toast.success("Meeting added to your schedule.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-emerald">
          <Video className="h-4 w-4" /> Google Meets
          {meetings?.length ? ` (${meetings.length})` : ""}
        </h2>
        <button
          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          onClick={() => refetch()}
        >
          {isFetching ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          Refresh
        </button>
      </div>

      {/* Paste a Meet link manually */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input
          value={pasteTitle}
          onChange={(e) => setPasteTitle(e.target.value)}
          placeholder="Meeting name (optional)"
          className="h-9 w-48"
        />
        <div className="relative min-w-[220px] flex-1">
          <Link2 className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={pasteLink}
            onChange={(e) => setPasteLink(e.target.value)}
            placeholder="Paste a meet.google.com link"
            className="h-9 pl-8"
          />
        </div>
        <Button variant="glass" size="sm" onClick={addPasted} disabled={adding || !orgId}>
          {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          Add
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-16 rounded-xl" />
      ) : !meetings || meetings.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">
          No Google Meet invites found in your connected inboxes. Paste a link above to schedule one
          manually.
        </p>
      ) : (
        <div className="space-y-2">
          {meetings.map((m) => (
            <div
              key={m.id}
              className="flex items-start gap-3 rounded-xl border border-border p-3 transition-colors hover:border-emerald/40"
            >
              <a
                href={m.meetLink}
                target="_blank"
                rel="noreferrer"
                title="Click to join this Google Meet"
                className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald/15 text-emerald transition-colors hover:bg-emerald/25"
              >
                <Video className="h-4 w-4" />
              </a>
              <div className="min-w-0 flex-1">
                {/* Clicking the title joins the meeting directly. */}
                <a
                  href={m.meetLink}
                  target="_blank"
                  rel="noreferrer"
                  className="block truncate text-sm font-medium hover:text-emerald hover:underline"
                  title="Click to join this Google Meet"
                >
                  {m.subject}
                </a>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {m.whenISO ? (
                    <span className="flex items-center gap-1 font-medium text-foreground">
                      <CalendarClock className="h-3 w-3 text-emerald" /> {formatDateTime(m.whenISO)}
                      <span className="font-normal text-muted-foreground">
                        ({relativeDate(m.whenISO)})
                      </span>
                    </span>
                  ) : m.whenText ? (
                    <span className="flex items-center gap-1">
                      <CalendarClock className="h-3 w-3" /> {m.whenText}
                    </span>
                  ) : (
                    <span className="italic">Time TBD</span>
                  )}
                  <span className="truncate">from {m.from}</span>
                  {m.lead_name && <span className="text-emerald">· {m.lead_name}</span>}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(m)}
                className="mt-0.5 shrink-0 rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:border-emerald/40 hover:text-emerald"
              >
                Details
              </button>
            </div>
          ))}
        </div>
      )}

      <MeetingQuickView meeting={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

function Section({
  title,
  tone,
  tasks,
  onToggle,
  onDelete,
}: {
  title: string;
  tone: string;
  tasks: TaskRow[];
  onToggle: (t: TaskRow) => void;
  onDelete: (id: string) => void;
}) {
  if (tasks.length === 0) return null;
  return (
    <div>
      <h2 className={`mb-2 text-sm font-semibold uppercase tracking-wide ${tone}`}>
        {title} ({tasks.length})
      </h2>
      <div className="space-y-2">
        {tasks.map((t) => {
          const lead = t.leads as { id: string; business_name: string } | null;
          return (
            <div
              key={t.id}
              className="flex items-start gap-3 rounded-2xl border border-border bg-card p-3 shadow-card"
            >
              <button
                onClick={() => onToggle(t)}
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                  t.status === "completed"
                    ? "border-emerald bg-emerald text-white"
                    : "border-border hover:border-emerald"
                }`}
              >
                {t.status === "completed" && <Check className="h-3 w-3" />}
              </button>
              <div className="min-w-0 flex-1">
                <p
                  className={`text-sm font-medium ${t.status === "completed" ? "text-muted-foreground line-through" : ""}`}
                >
                  {t.title}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="rounded-full bg-muted px-1.5 py-0.5">
                    {TASK_TYPE_LABEL[t.task_type] ?? t.task_type}
                  </span>
                  {t.due_date && (
                    <span className="flex items-center gap-1">
                      <CalendarClock className="h-3 w-3" /> {relativeDate(t.due_date)}
                    </span>
                  )}
                  <span>{t.priority}</span>
                  {lead && (
                    <Link
                      to="/leads/$leadId"
                      params={{ leadId: lead.id }}
                      className="flex items-center gap-1 hover:text-emerald"
                    >
                      <Building2 className="h-3 w-3" /> {lead.business_name}
                    </Link>
                  )}
                </div>
              </div>
              <button
                className="rounded p-1 text-muted-foreground hover:text-destructive"
                onClick={() => onDelete(t.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
