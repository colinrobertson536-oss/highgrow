import { Link, Outlet, useChildMatches } from "@tanstack/react-router";
import { ArrowLeft as ArrowLeftBack } from "lucide-react";
import { useDeferredValue, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/app/RouteError";
import { zodValidator, fallback } from "@tanstack/zod-adapter";
import { z } from "zod";

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Search,
  Building2,
  Mail,
  Phone,
  MapPin,
  Upload,
  Download,
  Tag,
  Archive,
  Trash2,
  CalendarClock,
  X,
  Navigation,
  LocateFixed,
  Loader2,
} from "lucide-react";
import { getLeads, getMyContext, importLeads } from "@/lib/crm.functions";
import {
  bulkUpdateLeads,
  bulkArchiveLeads,
  bulkDeleteLeads,
  bulkCreateFollowUps,
} from "@/lib/bulk.functions";
import {
  BUSINESS_TYPES,
  BUSINESS_TYPE_LABEL,
  PIPELINE_STAGES,
  STATUS_LABEL,
  PRIORITIES,
  type BusinessType,
  type LeadStatus,
  type LeadPriority,
} from "@/lib/crm-constants";
import { formatCurrency, relativeDate } from "@/lib/format";
import { proximityPriority } from "@/lib/proximity";
import { isCleanEmail } from "@/lib/email-sanitize";
import {
  useUserLocation,
  setUserLocation,
  applyFallbackLocation,
  FALLBACK_ADDRESS,
  clearUserLocation,
} from "@/lib/geo-store";
import { LEAD_EXPORT_COLUMNS, downloadCSV, parseCSV, toCSV } from "@/lib/csv";
import { LeadForm } from "@/components/app/LeadForm";
import { BusinessCardScanner } from "@/components/app/BusinessCardScanner";
import { LeadQuickView } from "@/components/app/LeadQuickView";
import { TagInput } from "@/components/app/TagInput";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Database } from "@/integrations/supabase/types";

type LeadRow = Database["public"]["Tables"]["leads"]["Row"];

const leadsSearchSchema = z.object({
  status: fallback(z.string(), "all").default("all"),
});

export const Route = createFileRoute("/_authenticated/leads")({
  head: () => ({
    meta: [
      { title: "Leads — Highgrow" },
      {
        name: "description",
        content:
          "Search, filter, and sort every dispensary and smoke shop lead by stage, state, and proximity.",
      },
      { property: "og:title", content: "Leads — Highgrow" },
      {
        property: "og:description",
        content:
          "Search, filter, and sort every dispensary and smoke shop lead by stage, state, and proximity.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  errorComponent: ({ error, reset }) => <RouteError error={error} reset={reset} />,
  component: LeadsPage,
  validateSearch: zodValidator(leadsSearchSchema),
});

const PAGE_SIZE = 50;

// Great-circle distance between two lat/lng points, in meters.
function haversine(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const lat1 = toRad(aLat);
  const lat2 = toRad(bLat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function formatDistance(meters: number): string {
  const miles = meters / 1609.34;
  if (miles < 0.1) return `${Math.round(meters * 3.28084)} ft`;
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

const statusTone: Record<string, string> = {
  customer: "bg-emerald/15 text-emerald border-emerald/30",
  closed_lost: "bg-destructive/15 text-destructive border-destructive/30",
  negotiating: "bg-gold/15 text-gold border-gold/30",
  meeting_scheduled: "bg-gold/15 text-gold border-gold/30",
};

const priorityTone: Record<LeadPriority, string> = {
  high: "bg-destructive/15 text-destructive border-destructive/30",
  medium: "bg-gold/15 text-gold border-gold/30",
  low: "bg-muted text-muted-foreground border-border",
};

/** /leads/<id> is a child route: show the lead page instead of the list. */
function LeadsPage() {
  const childMatches = useChildMatches();
  if (childMatches.length > 0) return <Outlet />;
  return <LeadsList />;
}

function LeadsList() {
  const fetchLeads = useServerFn(getLeads);
  const fetchContext = useServerFn(getMyContext);
  const runImport = useServerFn(importLeads);
  const runBulkUpdate = useServerFn(bulkUpdateLeads);
  const runBulkArchive = useServerFn(bulkArchiveLeads);
  const runBulkDelete = useServerFn(bulkDeleteLeads);
  const runBulkFollowUp = useServerFn(bulkCreateFollowUps);

  const {
    data: leads,
    isLoading,
    isError,
    error: leadsError,
    refetch,
  } = useQuery({
    queryKey: ["leads"],
    queryFn: () => fetchLeads(),
  });
  const { data: context } = useQuery({
    queryKey: ["my-context"],
    queryFn: () => fetchContext(),
  });
  const orgId = context?.currentOrgId ?? null;

  const search = Route.useSearch();
  const [q, setQ] = useState("");
  // Keeps typing responsive when thousands of leads are loaded.
  const deferredQ = useDeferredValue(q);
  const [type, setType] = useState<string>("all");
  const [status, setStatus] = useState<string>(search.status ?? "all");
  const [priority, setPriority] = useState<string>("all");

  const [state, setState] = useState<string>("all");
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [tagDialog, setTagDialog] = useState(false);
  const [stageDialog, setStageDialog] = useState(false);
  const [followUpDialog, setFollowUpDialog] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastIndexRef = useRef<number | null>(null);
  const shiftRef = useRef(false);
  const [quickLead, setQuickLead] = useState<LeadRow | null>(null);
  // Shared, persisted location so "Near me" stays activated across pages/reloads.
  const geoState = useUserLocation();
  const myCoords = geoState.coords;
  const [geoLoading, setGeoLoading] = useState(false);

  const states = useMemo(() => {
    const s = new Set<string>();
    (leads ?? []).forEach((l) => l.state && s.add(l.state));
    return Array.from(s).sort();
  }, [leads]);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    (leads ?? []).forEach((l) => (l.tags ?? []).forEach((t) => s.add(t)));
    return Array.from(s).sort();
  }, [leads]);

  const baseFiltered = useMemo(() => {
    const needle = deferredQ.trim().toLowerCase();
    return (leads ?? []).filter((l) => {
      if (type !== "all" && l.business_type !== type) return false;
      if (status !== "all") {
        const wanted = status
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (wanted.length && !wanted.includes(l.status)) return false;
      }
      if (priority !== "all" && l.priority !== priority) return false;
      if (state !== "all" && l.state !== state) return false;
      if (tagFilter !== "all" && !(l.tags ?? []).includes(tagFilter)) return false;
      if (needle) {
        const hay =
          `${l.business_name} ${l.owner_name ?? ""} ${l.email ?? ""} ${l.phone ?? ""} ${l.city ?? ""} ${l.state ?? ""} ${l.license_number ?? ""} ${(l.tags ?? []).join(" ")}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [leads, deferredQ, type, status, priority, state, tagFilter]);

  // Distance (meters) from the user's location to each lead with coordinates.
  const distanceById = useMemo(() => {
    const map = new Map<string, number>();
    if (!myCoords) return map;
    for (const l of baseFiltered) {
      if (l.latitude != null && l.longitude != null) {
        map.set(l.id, haversine(myCoords.lat, myCoords.lng, l.latitude, l.longitude));
      }
    }
    return map;
  }, [baseFiltered, myCoords]);

  // When "Near me" is on, sort nearest-first; leads without coords sink last.
  const filtered = useMemo(() => {
    if (!myCoords) return baseFiltered;
    return [...baseFiltered].sort((a, b) => {
      const da = distanceById.get(a.id) ?? Number.POSITIVE_INFINITY;
      const db = distanceById.get(b.id) ?? Number.POSITIVE_INFINITY;
      return da - db;
    });
  }, [baseFiltered, myCoords, distanceById]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages - 1);
  const pageRows = useMemo(
    () => filtered.slice(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE),
    [filtered, currentPage],
  );

  const resetFilters = () => setPage(0);
  const pageAllSelected = pageRows.length > 0 && pageRows.every((l) => selected.has(l.id));

  // When location is on, priority reflects proximity (closer = higher).
  const shownPriority = (l: LeadRow): LeadPriority =>
    myCoords && distanceById.has(l.id)
      ? proximityPriority(distanceById.get(l.id)!)
      : (l.priority as LeadPriority);

  // A lead counts as "contacted" once outreach has happened, so it can be
  // visually dimmed in the list.
  const isContacted = (l: LeadRow) =>
    !!l.last_contact_at ||
    [
      "contacted",
      "replied",
      "meeting_scheduled",
      "sample_sent",
      "negotiating",
      "customer",
    ].includes(l.status);

  const withCoords = useMemo(
    () => (leads ?? []).filter((l) => l.latitude != null && l.longitude != null).length,
    [leads],
  );

  const enableNearMe = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error("Geolocation isn't supported on this device.");
      return;
    }
    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          coords: { lat: pos.coords.latitude, lng: pos.coords.longitude },
        });
        setGeoLoading(false);
        setPage(0);
        toast.success("Sorting your leads by distance from you.");
      },
      (err) => {
        setGeoLoading(false);
        applyFallbackLocation();
        setPage(0);
        toast.info(
          err.code === err.PERMISSION_DENIED
            ? `Location off — sorting by distance from ${FALLBACK_ADDRESS}.`
            : `Couldn't get your location — using ${FALLBACK_ADDRESS} as your base.`,
        );
      },

      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  // Handles a row checkbox toggle, with shift-click range selection anchored
  // to the last-clicked row (based on the currently visible page order).
  const handleRowSelect = (index: number) => {
    const id = pageRows[index]?.id;
    if (!id) return;
    if (shiftRef.current && lastIndexRef.current !== null) {
      const start = Math.min(lastIndexRef.current, index);
      const end = Math.max(lastIndexRef.current, index);
      // Select the whole range ON when the clicked row is becoming selected,
      // otherwise clear the whole range.
      const turnOn = !selected.has(id);
      setSelected((prev) => {
        const next = new Set(prev);
        for (let i = start; i <= end; i++) {
          const rid = pageRows[i]?.id;
          if (!rid) continue;
          if (turnOn) next.add(rid);
          else next.delete(rid);
        }
        return next;
      });
    } else {
      toggleSelect(id);
    }
    lastIndexRef.current = index;
  };
  const togglePageSelect = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (pageAllSelected) pageRows.forEach((l) => next.delete(l.id));
      else pageRows.forEach((l) => next.add(l.id));
      return next;
    });
  };
  const clearSelection = () => setSelected(new Set());
  const selectedIds = Array.from(selected);

  const handleExport = (rowsSource = filtered) => {
    const rows = rowsSource.map((l) => ({ ...l, tags: (l.tags ?? []).join("|") }));
    downloadCSV(`greenreach-leads-${Date.now()}.csv`, toCSV(rows, LEAD_EXPORT_COLUMNS));
    toast.success(`Exported ${rows.length} leads`);
  };

  const handleImportFile = async (file: File) => {
    if (!orgId) {
      toast.error("No workspace found");
      return;
    }
    setImporting(true);
    try {
      const text = await file.text();
      const parsed = parseCSV(text);
      if (parsed.length === 0) {
        toast.error("No rows found in CSV");
        return;
      }
      const validTypes = new Set(BUSINESS_TYPES.map((b) => b.value));
      const validStatus = new Set(PIPELINE_STAGES.map((s) => s.value));
      const rows = parsed.map((r) => ({
        business_name: r.business_name || r.name || r.business || "",
        business_type: (validTypes.has(r.business_type as BusinessType)
          ? r.business_type
          : "dispensary") as BusinessType,
        owner_name: r.owner_name || r.owner || null,
        email: r.email || null,
        phone: r.phone || null,
        website: r.website || null,
        instagram: r.instagram || null,
        address: r.address || null,
        city: r.city || null,
        state: r.state || null,
        zip: r.zip || r.zipcode || null,
        license_number: r.license_number || r.license || null,
        tags: (r.tags || "")
          .split(/[|,]/)
          .map((t) => t.trim())
          .filter(Boolean),
        status: (validStatus.has(r.status as LeadStatus) ? r.status : "new_lead") as LeadStatus,
        priority: (["low", "medium", "high"].includes(r.priority)
          ? r.priority
          : "medium") as LeadPriority,
        estimated_revenue: Number(r.estimated_revenue) || 0,
        notes: r.notes || null,
      }));
      const result = await runImport({ data: { org_id: orgId, rows } });
      refetch();
      const parts = [`${result.imported} imported`];
      if (result.duplicates) parts.push(`${result.duplicates} duplicates skipped`);
      if (result.errors.length) parts.push(`${result.errors.length} errors`);
      toast.success(parts.join(" · "));
      if (result.errors.length) {
        toast.error(
          `Errors: ${result.errors
            .slice(0, 3)
            .map((e) => `row ${e.row} (${e.reason})`)
            .join(", ")}`,
        );
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const afterBulk = () => {
    clearSelection();
    refetch();
    setBulkBusy(false);
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6 lg:p-8">
      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImportFile(f);
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to="/dashboard"
            className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-emerald"
          >
            <ArrowLeftBack className="h-4 w-4" /> Dashboard
          </Link>
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Leads</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {filtered.length} of {leads?.length ?? 0} stores
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="glass"
            size="sm"
            disabled={importing}
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="h-4 w-4" /> {importing ? "Importing…" : "Import CSV"}
          </Button>
          <Button variant="glass" size="sm" onClick={() => handleExport()}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
          <BusinessCardScanner label="Snap Lead" />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-3 shadow-card">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              resetFilters();
            }}
            placeholder="Search name, email, license, tags…"
            className="pl-9"
          />
        </div>
        <FilterSelect
          value={type}
          onChange={(v) => {
            setType(v);
            resetFilters();
          }}
          placeholder="Type"
          options={[{ value: "all", label: "All types" }, ...BUSINESS_TYPES]}
        />
        <FilterSelect
          value={status}
          onChange={(v) => {
            setStatus(v);
            resetFilters();
          }}
          placeholder="Status"
          options={[
            { value: "all", label: "All stages" },
            { value: "interested,replied", label: "Interested (all)" },
            ...PIPELINE_STAGES,
          ]}
        />
        <FilterSelect
          value={priority}
          onChange={(v) => {
            setPriority(v);
            resetFilters();
          }}
          placeholder="Priority"
          options={[{ value: "all", label: "All priority" }, ...PRIORITIES]}
        />
        <FilterSelect
          value={state}
          onChange={(v) => {
            setState(v);
            resetFilters();
          }}
          placeholder="State"
          options={[
            { value: "all", label: "All states" },
            ...states.map((s) => ({ value: s, label: s })),
          ]}
        />
        {allTags.length > 0 && (
          <FilterSelect
            value={tagFilter}
            onChange={(v) => {
              setTagFilter(v);
              resetFilters();
            }}
            placeholder="Tag"
            options={[
              { value: "all", label: "All tags" },
              ...allTags.map((t) => ({ value: t, label: t })),
            ]}
          />
        )}
        {myCoords ? (
          <Button
            variant="default"
            size="sm"
            onClick={() => {
              clearUserLocation();
              toast.message("Distance sorting off.");
            }}
          >
            <Navigation className="h-4 w-4" /> Near me
            <X className="h-3.5 w-3.5 opacity-70" />
          </Button>
        ) : (
          <Button
            variant="glass"
            size="sm"
            disabled={geoLoading || withCoords === 0}
            title={
              withCoords === 0 ? "No leads have map coordinates yet" : "Sort by distance from you"
            }
            onClick={enableNearMe}
          >
            {geoLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LocateFixed className="h-4 w-4" />
            )}
            Near me
          </Button>
        )}
      </div>

      {selected.size > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-emerald/30 bg-emerald/10 p-3 shadow-card backdrop-blur">
          <span className="text-sm font-medium text-emerald">{selected.size} selected</span>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button
              variant="glass"
              size="sm"
              disabled={bulkBusy}
              onClick={() => setTagDialog(true)}
            >
              <Tag className="h-4 w-4" /> Tag
            </Button>
            <Button
              variant="glass"
              size="sm"
              disabled={bulkBusy}
              onClick={() => setStageDialog(true)}
            >
              Stage
            </Button>
            <Button
              variant="glass"
              size="sm"
              disabled={bulkBusy}
              onClick={() => setFollowUpDialog(true)}
            >
              <CalendarClock className="h-4 w-4" /> Follow-up
            </Button>
            <Button
              variant="glass"
              size="sm"
              disabled={bulkBusy}
              onClick={() => handleExport(filtered.filter((l) => selected.has(l.id)))}
            >
              <Download className="h-4 w-4" /> Export
            </Button>
            <Button
              variant="glass"
              size="sm"
              disabled={bulkBusy}
              onClick={async () => {
                setBulkBusy(true);
                try {
                  const r = await runBulkArchive({ data: { ids: selectedIds } });
                  toast.success(`${r.archived} archived`);
                  afterBulk();
                } catch (e) {
                  toast.error((e as Error).message);
                  setBulkBusy(false);
                }
              }}
            >
              <Archive className="h-4 w-4" /> Archive
            </Button>
            <Button
              variant="glass"
              size="sm"
              disabled={bulkBusy}
              className="text-destructive"
              onClick={async () => {
                if (!confirm(`Permanently delete ${selected.size} leads? This cannot be undone.`))
                  return;
                setBulkBusy(true);
                try {
                  const r = await runBulkDelete({ data: { ids: selectedIds } });
                  toast.success(`${r.deleted} deleted`);
                  afterBulk();
                } catch (e) {
                  toast.error((e as Error).message);
                  setBulkBusy(false);
                }
              }}
            >
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
            <Button variant="ghost" size="sm" onClick={clearSelection}>
              <X className="h-4 w-4" /> Clear
            </Button>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
        {isError && !leads ? (
          <RouteError error={leadsError} reset={() => void refetch()} />
        ) : isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-12 rounded-lg" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-muted-foreground">
            {leads?.length === 0
              ? "No leads yet. Create your first lead or import a CSV."
              : "No leads match your filters."}
          </div>
        ) : (
          <>
            {/* Mobile / small screens: cards (no horizontal scroll) */}
            <div className="divide-y divide-border/60 md:hidden">
              {pageRows.map((l, i) => (
                <div
                  key={l.id}
                  className={`flex gap-3 p-3 ${selected.has(l.id) ? "bg-emerald/5" : ""} ${isContacted(l) ? "opacity-60" : ""}`}
                >
                  <Checkbox
                    checked={selected.has(l.id)}
                    onClick={(e) => {
                      shiftRef.current = e.shiftKey;
                    }}
                    onCheckedChange={() => handleRowSelect(i)}
                    aria-label={`Select ${l.business_name}`}
                    className="mt-1 shrink-0"
                  />
                  <button
                    type="button"
                    onClick={() => setQuickLead(l)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">{l.business_name}</div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {BUSINESS_TYPE_LABEL[l.business_type as BusinessType]}
                          {(l.city || l.state) &&
                            ` · ${[l.city, l.state].filter(Boolean).join(", ")}`}
                          {myCoords && distanceById.has(l.id) && (
                            <span className="ml-1 font-medium text-emerald">
                              · {formatDistance(distanceById.get(l.id)!)}
                            </span>
                          )}
                        </div>
                      </div>
                      {Number(l.estimated_revenue ?? 0) > 0 && (
                        <span className="shrink-0 text-sm font-medium text-emerald">
                          {formatCurrency(Number(l.estimated_revenue), true)}
                        </span>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className={
                          statusTone[l.status] ?? "border-border bg-muted text-muted-foreground"
                        }
                      >
                        {STATUS_LABEL[l.status as LeadStatus]}
                      </Badge>
                      <Badge variant="outline" className={priorityTone[shownPriority(l)]}>
                        {shownPriority(l)}
                      </Badge>
                      {l.next_follow_up && (
                        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                          <CalendarClock className="h-3 w-3" />
                          {relativeDate(l.next_follow_up)}
                        </span>
                      )}
                    </div>
                    {(l.email || l.phone) && (
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                        {l.email && (
                          <span className="flex min-w-0 items-center gap-1">
                            <Mail className="h-3 w-3 shrink-0" />
                            <EmailValue email={l.email} />
                          </span>
                        )}
                        {l.phone && (
                          <span className="flex items-center gap-1">
                            <Phone className="h-3 w-3 shrink-0" />
                            {l.phone}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                </div>
              ))}
            </div>

            {/* Tablet / desktop: table with columns that adapt per breakpoint */}
            <table className="hidden w-full table-fixed text-sm md:table">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="w-10 px-3 py-3">
                    <Checkbox
                      checked={pageAllSelected}
                      onCheckedChange={togglePageSelect}
                      aria-label="Select page"
                    />
                  </th>
                  <th className="px-3 py-3 font-medium">Business</th>
                  <th className="hidden px-3 py-3 font-medium lg:table-cell">Type</th>
                  <th className="hidden px-3 py-3 font-medium xl:table-cell">Contact</th>
                  <th className="hidden px-3 py-3 font-medium lg:table-cell">Location</th>
                  <th className="w-[130px] px-3 py-3 font-medium">Stage</th>
                  <th className="hidden w-[100px] px-3 py-3 font-medium lg:table-cell">Priority</th>
                  <th className="w-[110px] px-3 py-3 text-right font-medium">Revenue</th>
                  <th className="hidden w-[120px] px-3 py-3 font-medium xl:table-cell">
                    Follow-up
                  </th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((l, i) => (
                  <tr
                    key={l.id}
                    className={`select-none border-b border-border/60 transition-colors last:border-0 hover:bg-accent/40 ${selected.has(l.id) ? "bg-emerald/5" : ""} ${isContacted(l) ? "opacity-60" : ""}`}
                  >
                    <td className="px-3 py-3 align-top">
                      <Checkbox
                        checked={selected.has(l.id)}
                        onClick={(e) => {
                          shiftRef.current = e.shiftKey;
                        }}
                        onCheckedChange={() => handleRowSelect(i)}
                        aria-label={`Select ${l.business_name}`}
                      />
                    </td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => setQuickLead(l)}
                        className="flex w-full items-center gap-3 text-left"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
                          <Building2 className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-medium hover:text-emerald">
                            {l.business_name}
                          </div>
                          {l.email && (
                            <div className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground xl:hidden">
                              <Mail className="h-3 w-3 shrink-0" />
                              <EmailValue email={l.email} />
                            </div>
                          )}
                          {myCoords && distanceById.has(l.id) && (
                            <div className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-emerald">
                              <Navigation className="h-3 w-3" />
                              {formatDistance(distanceById.get(l.id)!)} away
                            </div>
                          )}
                          {l.tags && l.tags.length > 0 && (
                            <div className="mt-0.5 flex gap-1">
                              {l.tags.slice(0, 2).map((t) => (
                                <span
                                  key={t}
                                  className="truncate rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                                >
                                  {t}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </button>
                    </td>
                    <td className="hidden truncate px-3 py-3 text-muted-foreground lg:table-cell">
                      {BUSINESS_TYPE_LABEL[l.business_type as BusinessType]}
                    </td>
                    <td className="hidden px-3 py-3 xl:table-cell">
                      <div className="space-y-0.5 text-xs text-muted-foreground">
                        {l.email && (
                          <div className="flex items-center gap-1.5">
                            <Mail className="h-3 w-3 shrink-0" />
                            <EmailValue email={l.email} />
                          </div>
                        )}
                        {l.phone && (
                          <div className="flex items-center gap-1.5">
                            <Phone className="h-3 w-3 shrink-0" />
                            <span className="truncate">{l.phone}</span>
                          </div>
                        )}
                        {!l.email && !l.phone && "—"}
                      </div>
                    </td>
                    <td className="hidden px-3 py-3 text-muted-foreground lg:table-cell">
                      {l.city || l.state ? (
                        <span className="flex items-center gap-1.5 truncate text-xs">
                          <MapPin className="h-3 w-3 shrink-0" />
                          <span className="truncate">
                            {[l.city, l.state].filter(Boolean).join(", ")}
                          </span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <Badge
                        variant="outline"
                        className={
                          statusTone[l.status] ?? "border-border bg-muted text-muted-foreground"
                        }
                      >
                        {STATUS_LABEL[l.status as LeadStatus]}
                      </Badge>
                    </td>
                    <td className="hidden px-3 py-3 lg:table-cell">
                      <Badge variant="outline" className={priorityTone[shownPriority(l)]}>
                        {shownPriority(l)}
                      </Badge>
                    </td>

                    <td className="px-3 py-3 text-right font-medium">
                      {formatCurrency(Number(l.estimated_revenue ?? 0), true)}
                    </td>
                    <td className="hidden px-3 py-3 text-xs text-muted-foreground xl:table-cell">
                      {relativeDate(l.next_follow_up)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>

      {filtered.length > PAGE_SIZE && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            Showing {currentPage * PAGE_SIZE + 1}–
            {Math.min((currentPage + 1) * PAGE_SIZE, filtered.length)} of {filtered.length}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="glass"
              size="sm"
              disabled={currentPage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              Previous
            </Button>
            <span>
              Page {currentPage + 1} / {totalPages}
            </span>
            <Button
              variant="glass"
              size="sm"
              disabled={currentPage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      <LeadForm open={formOpen} onOpenChange={setFormOpen} orgId={orgId} />

      <LeadQuickView
        lead={quickLead}
        distanceMeters={quickLead ? (distanceById.get(quickLead.id) ?? null) : null}
        onClose={() => setQuickLead(null)}
      />

      <BulkTagDialog
        open={tagDialog}
        onOpenChange={setTagDialog}
        count={selected.size}
        busy={bulkBusy}
        onApply={async (addTags, removeTags) => {
          setBulkBusy(true);
          try {
            await runBulkUpdate({
              data: { ids: selectedIds, add_tags: addTags, remove_tags: removeTags },
            });
            toast.success("Tags updated");
            setTagDialog(false);
            afterBulk();
          } catch (e) {
            toast.error((e as Error).message);
            setBulkBusy(false);
          }
        }}
      />

      <BulkStageDialog
        open={stageDialog}
        onOpenChange={setStageDialog}
        count={selected.size}
        busy={bulkBusy}
        onApply={async (newStatus) => {
          setBulkBusy(true);
          try {
            await runBulkUpdate({ data: { ids: selectedIds, status: newStatus as LeadStatus } });
            toast.success("Stage updated");
            setStageDialog(false);
            afterBulk();
          } catch (e) {
            toast.error((e as Error).message);
            setBulkBusy(false);
          }
        }}
      />

      <BulkFollowUpDialog
        open={followUpDialog}
        onOpenChange={setFollowUpDialog}
        count={selected.size}
        busy={bulkBusy}
        onApply={async (title, due) => {
          setBulkBusy(true);
          try {
            const r = await runBulkFollowUp({
              data: { ids: selectedIds, title, due_date: due || null },
            });
            toast.success(`${r.created} follow-ups created`);
            setFollowUpDialog(false);
            afterBulk();
          } catch (e) {
            toast.error((e as Error).message);
            setBulkBusy(false);
          }
        }}
      />
    </div>
  );
}

function BulkTagDialog({
  open,
  onOpenChange,
  count,
  busy,
  onApply,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  count: number;
  busy: boolean;
  onApply: (add: string[], remove: string[]) => void;
}) {
  const [add, setAdd] = useState<string[]>([]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Tag {count} leads</DialogTitle>
        </DialogHeader>
        <div className="space-y-2">
          <Label>Add tags</Label>
          <TagInput value={add} onChange={setAdd} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="hero"
            disabled={busy || add.length === 0}
            onClick={() => onApply(add, [])}
          >
            Apply tags
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BulkStageDialog({
  open,
  onOpenChange,
  count,
  busy,
  onApply,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  count: number;
  busy: boolean;
  onApply: (status: string) => void;
}) {
  const [stage, setStage] = useState<string>("new_lead");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move {count} leads to stage</DialogTitle>
        </DialogHeader>
        <Select value={stage} onValueChange={setStage}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PIPELINE_STAGES.map((s) => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="hero" disabled={busy} onClick={() => onApply(stage)}>
            Move
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BulkFollowUpDialog({
  open,
  onOpenChange,
  count,
  busy,
  onApply,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  count: number;
  busy: boolean;
  onApply: (title: string, due: string) => void;
}) {
  const [title, setTitle] = useState("Follow up");
  const [due, setDue] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create follow-up for {count} leads</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Due date</Label>
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="hero"
            disabled={busy || !title.trim()}
            onClick={() => onApply(title, due)}
          >
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FilterSelect({
  value,
  onChange,
  placeholder,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  options: { value: string; label: string }[];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-[140px] shrink-0">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// Shows the address normally, or in red with a "Bad Email" flag when it's
// masked/malformed (e.g. su*****@***bd.com) and would bounce.
function EmailValue({ email }: { email: string }) {
  if (!isCleanEmail(email)) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1">
        <span className="truncate text-destructive">{email}</span>
        <span
          className="shrink-0 rounded-full border border-destructive/30 bg-destructive/15 px-1.5 py-0.5 text-[10px] font-medium text-destructive"
          title="This address is masked or malformed and would bounce. Edit the lead to fix it."
        >
          Bad Email
        </span>
      </span>
    );
  }
  return <span className="truncate">{email}</span>;
}
