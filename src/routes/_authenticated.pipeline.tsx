import { Link } from "@tanstack/react-router";
import { ArrowLeft as ArrowLeftBack } from "lucide-react";
import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/app/RouteError";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Building2, GripVertical, MapPin } from "lucide-react";
import { getLeads, updateLeadStatus } from "@/lib/crm.functions";
import {
  PIPELINE_STAGES,
  BUSINESS_TYPE_LABEL,
  type BusinessType,
  type LeadStatus,
} from "@/lib/crm-constants";
import { formatCurrency } from "@/lib/format";
import { ConversationQuickView } from "@/components/app/ConversationQuickView";
import { LeadQuickView } from "@/components/app/LeadQuickView";
import { Skeleton } from "@/components/ui/skeleton";
import { PipelineStageSelect } from "@/components/app/PipelineStageSelect";
import { groupPipelineLeads } from "@/lib/pipeline-board";

export const Route = createFileRoute("/_authenticated/pipeline")({
  head: () => ({
    meta: [
      { title: "Pipeline — Highgrow" },
      {
        name: "description",
        content:
          "Drag leads through every stage from new lead to customer with live conversation previews.",
      },
      { property: "og:title", content: "Pipeline — Highgrow" },
      {
        property: "og:description",
        content:
          "Drag leads through every stage from new lead to customer with live conversation previews.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  errorComponent: ({ error, reset }) => <RouteError error={error} reset={reset} />,
  component: PipelinePage,
});

type Lead = Awaited<ReturnType<typeof getLeads>>[number];

const stages = PIPELINE_STAGES;

const stageAccent: Record<string, string> = {
  customer: "before:bg-emerald",
  closed_lost: "before:bg-destructive",
  negotiating: "before:bg-gold",
  meeting_scheduled: "before:bg-gold",
};

const PAGE = 60;

function PipelinePage() {
  const [shownPerStage, setShownPerStage] = useState<Record<string, number>>({});
  const fetchLeads = useServerFn(getLeads);
  const updateStatus = useServerFn(updateLeadStatus);
  const qc = useQueryClient();

  const {
    data: leads,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["leads"],
    queryFn: () => fetchLeads(),
  });

  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);
  const [quickLead, setQuickLead] = useState<Lead | null>(null);
  const [profileLead, setProfileLead] = useState<Lead | null>(null);

  const mutate = useMutation({
    mutationFn: (vars: { id: string; status: LeadStatus }) => updateStatus({ data: vars }),
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey: ["leads"] });
      const prev = qc.getQueryData<Lead[]>(["leads"]);
      qc.setQueryData<Lead[]>(["leads"], (old) =>
        (old ?? []).map((l) => (l.id === vars.id ? { ...l, status: vars.status } : l)),
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(["leads"], ctx.prev);
      toast.error("Couldn't move lead. Try again.");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  const { byStage, unmapped } = useMemo(() => groupPipelineLeads(leads ?? []), [leads]);

  function onDrop(stage: LeadStatus) {
    if (dragId && !mutate.isPending) {
      const lead = (leads ?? []).find((l) => l.id === dragId);
      if (lead && lead.status !== stage) {
        mutate.mutate({ id: dragId, status: stage });
      }
    }
    setDragId(null);
    setOverStage(null);
  }

  return (
    <div className="flex h-full flex-col p-4 sm:p-6 lg:p-8">
      <div className="mb-5">
        <Link
          to="/dashboard"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-emerald"
        >
          <ArrowLeftBack className="h-4 w-4" /> Dashboard
        </Link>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Pipeline</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Drag stores between stages, or use the stage menu on any card.
        </p>
      </div>

      {unmapped.length > 0 && (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          {unmapped.length} lead{unmapped.length === 1 ? " has" : "s have"} an unrecognized stage.{" "}
          <Link to="/leads" className="underline">
            Review in Leads
          </Link>
          .
        </p>
      )}

      {isError ? (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-card p-4 text-sm">
          <p>Couldn’t load the pipeline. Your leads have not been changed.</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-2 font-medium text-emerald underline"
          >
            Try again
          </button>
        </div>
      ) : isLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {stages.map((s) => (
            <Skeleton key={s.value} className="h-64 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 pb-4 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {stages.map((stage) => {
            const allItems = byStage[stage.value] ?? [];
            // Drawing thousands of cards freezes the page; show a page at a time.
            const items = allItems.slice(0, shownPerStage[stage.value] ?? PAGE);
            const total = allItems.reduce((s, l) => s + Number(l.estimated_revenue ?? 0), 0);
            return (
              <div
                key={stage.value}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOverStage(stage.value);
                }}
                onDragLeave={() => setOverStage((c) => (c === stage.value ? null : c))}
                onDrop={() => onDrop(stage.value)}
                className={`flex flex-col rounded-2xl border bg-card/60 transition-colors ${
                  overStage === stage.value ? "border-emerald/60 bg-emerald/5" : "border-border"
                }`}
              >
                <div
                  className={`relative flex items-center justify-between rounded-t-2xl border-b border-border px-3 py-2.5 pl-4 before:absolute before:left-0 before:top-1/2 before:h-5 before:w-1 before:-translate-y-1/2 before:rounded-full ${
                    stageAccent[stage.value] ?? "before:bg-muted-foreground/50"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">{stage.label}</span>
                    <span className="rounded-full bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                      {allItems.length}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {formatCurrency(total, true)}
                  </span>
                </div>

                <div className="max-h-[58vh] flex-1 space-y-2 overflow-y-auto p-2">
                  {items.map((lead) => (
                    <article
                      key={lead.id}
                      draggable={!mutate.isPending}
                      onDragStart={() => setDragId(lead.id)}
                      onDragEnd={() => {
                        setDragId(null);
                        setOverStage(null);
                      }}
                      onClick={() => setQuickLead(lead)}
                      className={`group cursor-pointer rounded-xl border border-border bg-card p-3 shadow-sm transition-all hover:border-emerald/40 active:cursor-grabbing ${
                        dragId === lead.id ? "opacity-40" : ""
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
                          <Building2 className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setProfileLead(lead);
                            }}
                            className="block w-full truncate text-left text-sm font-medium hover:text-emerald"
                          >
                            {lead.business_name}
                          </button>

                          <div className="text-xs text-muted-foreground">
                            {BUSINESS_TYPE_LABEL[lead.business_type as BusinessType]}
                          </div>
                        </div>
                        <GripVertical className="h-4 w-4 shrink-0 text-muted-foreground/40 opacity-0 transition-opacity group-hover:opacity-100" />
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        {(lead.city || lead.state) && (
                          <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                            <MapPin className="h-3 w-3" />
                            {[lead.city, lead.state].filter(Boolean).join(", ")}
                          </span>
                        )}
                        {Number(lead.estimated_revenue ?? 0) > 0 && (
                          <span className="ml-auto text-xs font-medium text-emerald">
                            {formatCurrency(Number(lead.estimated_revenue), true)}
                          </span>
                        )}
                      </div>
                      {lead.priority === "high" && (
                        <span className="mt-2 inline-block rounded-full bg-destructive/15 px-1.5 py-0.5 text-[10px] font-medium text-destructive">
                          High priority
                        </span>
                      )}
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <PipelineStageSelect
                          name={lead.business_name}
                          status={lead.status}
                          disabled={mutate.isPending}
                          onChange={(status) => mutate.mutate({ id: lead.id, status })}
                        />
                        <button
                          type="button"
                          className="text-xs font-medium text-emerald"
                          onClick={(event) => {
                            event.stopPropagation();
                            setQuickLead(lead);
                          }}
                        >
                          Conversation
                        </button>
                      </div>
                    </article>
                  ))}
                  {allItems.length > items.length ? (
                    <button
                      type="button"
                      onClick={() =>
                        setShownPerStage((m) => ({ ...m, [stage.value]: items.length + PAGE * 4 }))
                      }
                      className="w-full rounded-xl border border-dashed border-border py-2 text-xs font-medium text-muted-foreground hover:bg-accent"
                    >
                      Show more ({(allItems.length - items.length).toLocaleString()} left)
                    </button>
                  ) : null}
                  {items.length === 0 && (
                    <div className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
                      Drop here
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConversationQuickView lead={quickLead} onClose={() => setQuickLead(null)} />
      <LeadQuickView lead={profileLead} onClose={() => setProfileLead(null)} />
    </div>
  );
}
