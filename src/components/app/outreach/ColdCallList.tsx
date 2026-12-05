import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, Loader2, Phone, PhoneCall, ChevronDown, StickyNote, MapPin } from "lucide-react";
import { haversineMeters, formatDistance } from "@/lib/proximity";
import { logCall, unlogCall, updateLeadStatus } from "@/lib/crm.functions";
import { createNote } from "@/lib/notes.functions";
import { type LeadStatus } from "@/lib/crm-constants";
import { generateCallScript } from "@/lib/call-script";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { type LeadRow } from "@/lib/outreach-shared";

export function ColdCallList({
  leads,
  isLoading,
  orgId,
  alreadyCalled,
  onOpenLead,
  sortNearby,
  onToggleNearby,
  geoLoading,
  myCoords,
}: {
  leads: LeadRow[];
  isLoading: boolean;
  orgId: string | null;
  alreadyCalled: Set<string>;
  onOpenLead: (l: LeadRow) => void;
  sortNearby: boolean;
  onToggleNearby: () => void;
  geoLoading: boolean;
  myCoords: { lat: number; lng: number } | null;
}) {
  const qc = useQueryClient();
  const call = useServerFn(logCall);
  const uncall = useServerFn(unlogCall);
  const setStatus = useServerFn(updateLeadStatus);
  const saveNote = useServerFn(createNote);
  const [called, setCalled] = useState<Set<string>>(new Set());
  const [uncalled, setUncalled] = useState<Set<string>>(new Set());
  const [openScript, setOpenScript] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [noteOpen, setNoteOpen] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "dispensary" | "smoke_shop">("all");
  // Optimistic status per lead so a clicked button lights up immediately,
  // before the server round-trip + refetch completes.
  const [localStatus, setLocalStatus] = useState<Record<string, LeadStatus>>({});

  // A lead is "done" if we've called it this session or previously logged one,
  // unless it was explicitly unchecked in this session.
  const isDone = (id: string) => !uncalled.has(id) && (called.has(id) || alreadyCalled.has(id));

  const markM = useMutation({
    mutationFn: (id: string) => call({ data: { id } }),
    onMutate: (id) => setPendingId(id),
    onSuccess: (_r, id) => {
      setCalled((prev) => new Set(prev).add(id));
      setUncalled((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["outreach-activity"] });
      toast.success("Logged call — moved to Contacted.");
    },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => setPendingId(null),
  });

  const unmarkM = useMutation({
    mutationFn: (id: string) => uncall({ data: { id } }),
    onMutate: (id) => setPendingId(id),
    onSuccess: (_r, id) => {
      setUncalled((prev) => new Set(prev).add(id));
      setCalled((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["outreach-activity"] });
      toast.message("Call unlogged — removed from recent activity.");
    },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => setPendingId(null),
  });

  const STATUS_ACTIONS: { value: LeadStatus; label: string; active: string }[] = [
    { value: "replied", label: "Replied", active: "border-emerald bg-emerald/15 text-emerald" },
    {
      value: "meeting_scheduled",
      label: "Meeting Scheduled",
      active: "border-gold bg-gold/15 text-gold",
    },
    { value: "negotiating", label: "Negotiating", active: "border-gold bg-gold/15 text-gold" },
    {
      value: "closed_lost",
      label: "Lost/No Response",
      active: "border-destructive bg-destructive/15 text-destructive",
    },
  ];

  const statusM = useMutation({
    mutationFn: (v: { id: string; status: LeadStatus }) => setStatus({ data: v }),
    onMutate: (v) => setLocalStatus((prev) => ({ ...prev, [v.id]: v.status })),
    onSuccess: (_r, v) => {
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["outreach-activity"] });
      const label = STATUS_ACTIONS.find((s) => s.value === v.status)?.label ?? "status";
      toast.success(`Moved to ${label}.`);
    },
    onError: (e: Error, v) => {
      setLocalStatus((prev) => {
        const next = { ...prev };
        delete next[v.id];
        return next;
      });
      toast.error(e.message);
    },
  });

  const noteM = useMutation({
    mutationFn: (v: { lead_id: string; body: string }) => saveNote({ data: v }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["leads"] });
      setNoteOpen(null);
      setNoteText("");
      toast.success("Note saved.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-16 rounded-xl" />
        ))}
      </div>
    );
  }
  if (leads.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card p-12 text-center shadow-card">
        <PhoneCall className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">
          No leads with a phone number yet. Add phone numbers to start a call list.
        </p>
      </div>
    );
  }

  void orgId;

  const typeCounts = {
    all: leads.length,
    dispensary: leads.filter((l) => l.business_type === "dispensary").length,
    smoke_shop: leads.filter((l) => l.business_type === "smoke_shop").length,
  };
  const filteredLeads =
    typeFilter === "all" ? leads : leads.filter((l) => l.business_type === typeFilter);

  const distanceOfLead = (l: LeadRow) =>
    myCoords && l.latitude != null && l.longitude != null
      ? haversineMeters(myCoords.lat, myCoords.lng, l.latitude, l.longitude)
      : Number.POSITIVE_INFINITY;

  // Checked-off (called) leads float to the top; within each group, apply
  // nearby sort when enabled, otherwise keep original order.
  const sortedLeads = [...filteredLeads].sort((a, b) => {
    const doneDiff = Number(isDone(b.id)) - Number(isDone(a.id));
    if (doneDiff !== 0) return doneDiff;
    if (sortNearby && myCoords) return distanceOfLead(a) - distanceOfLead(b);
    return 0;
  });

  const TYPE_TABS: { id: typeof typeFilter; label: string; count: number }[] = [
    { id: "all", label: "All", count: typeCounts.all },
    { id: "dispensary", label: "Dispensaries", count: typeCounts.dispensary },
    { id: "smoke_shop", label: "Smoke shops", count: typeCounts.smoke_shop },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {TYPE_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTypeFilter(t.id)}
            className={
              "flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition-colors " +
              (typeFilter === t.id
                ? "border-emerald/40 bg-emerald/15 text-emerald"
                : "border-border text-muted-foreground hover:bg-accent")
            }
          >
            {t.label}
            <span className="rounded-full bg-muted px-1.5 text-[10px]">{t.count}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={onToggleNearby}
          disabled={geoLoading}
          className={
            "ml-auto flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50 " +
            (sortNearby && myCoords
              ? "border-emerald/40 bg-emerald/15 text-emerald"
              : "border-border text-muted-foreground hover:bg-accent")
          }
          title="Sort by distance from you"
        >
          {geoLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <MapPin className="h-3.5 w-3.5" />
          )}
          Nearby
        </button>
      </div>
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
        <div className="divide-y divide-border">
          {sortedLeads.map((lead) => {
            const done = isDone(lead.id);
            const scriptOpen = openScript === lead.id;
            const script = generateCallScript(lead);
            return (
              <div key={lead.id} className={done ? "opacity-60" : ""}>
                <div className="flex items-center gap-3 px-4 py-3 text-sm">
                  <button
                    onClick={() => (done ? unmarkM.mutate(lead.id) : markM.mutate(lead.id))}
                    disabled={pendingId === lead.id}
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                      done
                        ? "border-emerald bg-emerald text-white"
                        : "border-border hover:border-emerald"
                    }`}
                    title={done ? "Uncheck — unlog this call" : "Mark as called"}
                  >
                    {done && <Check className="h-3 w-3" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onOpenLead(lead)}
                      className={`truncate text-left font-medium hover:text-emerald ${done ? "line-through" : ""}`}
                    >
                      {lead.business_name}
                    </button>
                    <div className="flex items-center gap-2 truncate text-xs text-muted-foreground">
                      {[lead.city, lead.state].filter(Boolean).join(", ")}
                      {sortNearby && myCoords && Number.isFinite(distanceOfLead(lead)) && (
                        <span className="inline-flex items-center gap-0.5 text-emerald">
                          <MapPin className="h-3 w-3" />
                          {formatDistance(distanceOfLead(lead))}
                        </span>
                      )}
                    </div>
                  </div>
                  <a
                    href={`tel:${lead.phone}`}
                    className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:border-emerald/40 hover:text-emerald"
                  >
                    <Phone className="h-3.5 w-3.5" /> {lead.phone}
                  </a>
                  <button
                    onClick={() => {
                      setNoteOpen(noteOpen === lead.id ? null : lead.id);
                      setNoteText("");
                    }}
                    className={`flex items-center gap-1 rounded-full px-2 py-1.5 text-xs font-medium transition-colors ${
                      noteOpen === lead.id
                        ? "text-emerald"
                        : "text-muted-foreground hover:text-emerald"
                    }`}
                  >
                    <StickyNote className="h-3.5 w-3.5" />
                    Note
                  </button>
                  <button
                    onClick={() => setOpenScript(scriptOpen ? null : lead.id)}
                    className="flex items-center gap-1 rounded-full px-2 py-1.5 text-xs font-medium text-muted-foreground hover:text-emerald"
                  >
                    Script
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${scriptOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                </div>

                {/* Quick status actions */}
                <div className="flex flex-wrap gap-1.5 px-4 pb-3 pl-12">
                  {STATUS_ACTIONS.map((s) => {
                    const effectiveStatus = localStatus[lead.id] ?? lead.status;
                    const isActive = effectiveStatus === s.value;
                    return (
                      <button
                        key={s.value}
                        type="button"
                        disabled={statusM.isPending}
                        onClick={() =>
                          statusM.mutate({
                            id: lead.id,
                            status: isActive ? "new_lead" : s.value,
                          })
                        }
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                          isActive
                            ? s.active
                            : "border-border text-muted-foreground hover:bg-accent"
                        }`}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                </div>

                {noteOpen === lead.id && (
                  <div className="space-y-2 border-t border-border bg-muted/30 px-4 py-3">
                    <Textarea
                      rows={3}
                      autoFocus
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder={`Add a quick note about ${lead.business_name}…`}
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="glass"
                        size="sm"
                        onClick={() => {
                          setNoteOpen(null);
                          setNoteText("");
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="hero"
                        size="sm"
                        disabled={noteM.isPending || noteText.trim().length === 0}
                        onClick={() => noteM.mutate({ lead_id: lead.id, body: noteText.trim() })}
                      >
                        {noteM.isPending ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          "Save note"
                        )}
                      </Button>
                    </div>
                  </div>
                )}

                {scriptOpen && (
                  <div className="space-y-2 border-t border-border bg-muted/30 px-4 py-3 text-sm">
                    <ScriptLine label="Opener" text={script.opener} />
                    <ScriptLine label="Pitch" text={script.pitch} />
                    <ScriptLine label="Ask" text={script.ask} />
                    <div>
                      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        If they push back
                      </p>
                      <ul className="space-y-1.5">
                        {script.objections.map((o) => (
                          <li key={o.q} className="text-xs">
                            <span className="font-medium text-foreground">{o.q}</span>
                            <br />
                            <span className="text-muted-foreground">→ {o.a}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ScriptLine({ label, text }: { label: string; text: string }) {
  return (
    <p className="text-xs">
      <span className="font-semibold uppercase tracking-wide text-emerald">{label}: </span>
      <span className="text-foreground">{text}</span>
    </p>
  );
}

