import { createFileRoute, Link } from "@tanstack/react-router";
import { RouteError } from "@/components/app/RouteError";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Store,
  Users,
  PhoneCall,
  CalendarClock,
  Sparkles,
  Trophy,
  AlertTriangle,
  Percent,
  DollarSign,
  TrendingUp,
  CheckCircle2,
  Clock,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getDashboardData, getLeads, getMyContext } from "@/lib/crm.functions";
import { ReplyInbox } from "@/components/app/ReplyInbox";
import { MomentumWidget } from "@/components/app/MomentumWidget";
import { WinBackLane } from "@/components/app/WinBackLane";
import { DealsToClose } from "@/components/app/DealsToClose";
import { ArchiveBox } from "@/components/app/ArchiveBox";
import { ReferralAsk } from "@/components/app/ReferralAsk";
import {
  BUSINESS_TYPE_LABEL,
  STATUS_LABEL,
  type BusinessType,
  type LeadStatus,
} from "@/lib/crm-constants";
import { LeadQuickView } from "@/components/app/LeadQuickView";
import { NextActionStrip } from "@/components/app/NextActionStrip";
import { HotLeadBanner } from "@/components/app/HotLeadBanner";
import { NextStops } from "@/components/app/NextStops";
import { V2HotLeadProgress } from "@/components/app/V2HotLeadProgress";
import { V2ReviewQueue } from "@/components/app/V2ReviewQueue";
import { useMemo, useState } from "react";
import { Building2 } from "lucide-react";
import { ACTIVITY_LABEL } from "@/lib/activity";
import { formatCurrency, formatNumber, formatPercent, relativeDate } from "@/lib/format";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { syncOutreachTasks } from "@/lib/tasks.functions";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — Highgrow" },
      {
        name: "description",
        content:
          "Live pipeline health, lead counts, and interested buyers for Just a Pinch wholesale outreach.",
      },
      { property: "og:title", content: "Dashboard — Highgrow" },
      {
        property: "og:description",
        content:
          "Live pipeline health, lead counts, and interested buyers for Just a Pinch wholesale outreach.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  errorComponent: ({ error, reset }) => <RouteError error={error} reset={reset} />,
  component: DashboardPage,
});

const STAGE_COLORS = [
  "var(--color-chart-1)",
  "var(--color-chart-2)",
  "var(--color-chart-3)",
  "var(--color-chart-4)",
  "var(--color-chart-5)",
];

function DashboardPage() {
  const qc = useQueryClient();
  const fetchDashboard = useServerFn(getDashboardData);
  const fetchLeads = useServerFn(getLeads);
  const syncTasks = useServerFn(syncOutreachTasks);
  const { data, isLoading } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => fetchDashboard(),
  });
  const { data: leads, isError: leadsFailed } = useQuery({
    queryKey: ["leads"],
    queryFn: () => fetchLeads(),
  });
  const [quickLead, setQuickLead] = useState<NonNullable<typeof leads>[number] | null>(null);
  const allLeads = useMemo(() => (leads ?? []).filter((lead) => lead.is_demo === false), [leads]);
  const interested = allLeads.filter((l) => l.status === "interested" || l.status === "replied");
  const fetchContext = useServerFn(getMyContext);
  const { data: myCtx } = useQuery({ queryKey: ["my-context"], queryFn: () => fetchContext() });
  const orgId = myCtx?.currentOrgId ?? null;
  useQuery({
    queryKey: ["auto-outreach-tasks", orgId],
    enabled: !!orgId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const result = await syncTasks();
      if (result.created) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["dashboard"] }),
          qc.invalidateQueries({ queryKey: ["tasks"] }),
        ]);
      }
      return result;
    },
  });

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Here's what's happening across your wholesale accounts.
          </p>
        </div>
        <Button variant="link" size="sm" asChild>
          <Link to="/pipeline">Open full board →</Link>
        </Button>
      </div>

      <div
        role="tablist"
        aria-label="Main sections"
        className="flex gap-1 border-b border-border pb-2"
      >
        {[
          { label: "Leads", to: "/leads" },
          { label: "Pipeline", to: "/pipeline" },
          { label: "Tasks", to: "/tasks" },
        ].map((tab) => (
          <Button
            key={tab.to}
            role="tab"
            variant="ghost"
            size="sm"
            asChild
            className="shrink-0 font-semibold hover:bg-emerald/10 hover:text-emerald"
          >
            <Link to={tab.to}>{tab.label}</Link>
          </Button>
        ))}
      </div>

      {isLoading || !data ? (
        <LoadingState />
      ) : (
        <>
          <HotLeadBanner leads={allLeads} onOpen={setQuickLead} />
          <V2HotLeadProgress leads={leads} failed={leadsFailed} />
          <V2ReviewQueue leads={leadsFailed ? undefined : leads} />
          <NextActionStrip leads={allLeads} onOpen={setQuickLead} />

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <ReplyInbox leads={allLeads} orgId={orgId} onOpen={setQuickLead} />
              <NextStops leads={allLeads} onOpen={setQuickLead} />
            </div>
            <div className="space-y-6">
              <MomentumWidget orgId={orgId} leads={allLeads} />
              <DealsToClose leads={allLeads} onOpen={setQuickLead} />
              <ReferralAsk leads={allLeads} orgId={orgId} />
              <WinBackLane orgId={orgId} leads={allLeads} onOpen={setQuickLead} />
              <ArchiveBox />
            </div>
          </div>

          <StatGrid kpis={data.kpis} />

          <div className="grid gap-6 lg:grid-cols-3">
            <TaskPanel
              title="Due"
              icon={CalendarClock}
              accent="emerald"
              tasks={data.tasksDueToday}
              empty="Nothing due."
            />
            <TaskPanel
              title="Waiting on you"
              icon={CalendarClock}
              accent="gold"
              tasks={data.overdueTasks}
              empty="Nothing waiting on you. 🎉"
            />
            <TaskPanel
              title="Upcoming"
              icon={Clock}
              accent="muted"
              tasks={data.upcomingTasks}
              empty="No upcoming tasks."
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <ChartCard
              title="Outreach over time"
              subtitle={`${formatCurrency(data.kpis.pipelineValue, true)} in pipeline`}
              className="lg:col-span-2"
            >
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={data.weeks}>
                  <defs>
                    <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-emerald)" stopOpacity={0.4} />
                      <stop offset="100%" stopColor="var(--color-emerald)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--color-border)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    stroke="var(--color-muted-foreground)"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    stroke="var(--color-muted-foreground)"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip content={<ChartTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="followups"
                    name="New leads"
                    stroke="var(--color-emerald)"
                    strokeWidth={2}
                    fill="url(#rev)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="Pipeline by stage"
              subtitle={`${formatNumber(data.kpis.total)} total leads`}
            >
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie
                    data={data.byStage.filter((s) => s.count > 0)}
                    dataKey="count"
                    nameKey="label"
                    innerRadius={58}
                    outerRadius={92}
                    paddingAngle={2}
                    stroke="none"
                  >
                    {data.byStage
                      .filter((s) => s.count > 0)
                      .map((_, i) => (
                        <Cell key={i} fill={STAGE_COLORS[i % STAGE_COLORS.length]} />
                      ))}
                  </Pie>
                  <Tooltip content={<ChartTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <ChartCard title="Sales funnel" subtitle="Leads by stage">
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={data.funnel} layout="vertical">
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--color-border)"
                    horizontal={false}
                  />
                  <XAxis
                    type="number"
                    stroke="var(--color-muted-foreground)"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={110}
                    stroke="var(--color-muted-foreground)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--color-accent)" }} />
                  <Bar
                    dataKey="count"
                    name="Leads"
                    fill="var(--color-emerald)"
                    radius={[0, 6, 6, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Recent activity" subtitle="Latest changes across your CRM">
              <div className="space-y-1">
                {data.recentActivity.length === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    No activity yet. Start by adding a lead.
                  </p>
                ) : (
                  data.recentActivity.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-start gap-3 rounded-lg px-2 py-2 hover:bg-accent/50"
                    >
                      <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
                        <Sparkles className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">
                          <span className="text-muted-foreground">
                            {ACTIVITY_LABEL[a.action] ?? a.action}
                          </span>{" "}
                          {a.detail && <span className="font-medium">{a.detail}</span>}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {relativeDate(a.created_at)}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </ChartCard>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <LeadListCard
              title="Interested parties"
              subtitle={`${interested.length} lead${interested.length === 1 ? "" : "s"} worth chasing`}
              leads={interested}
              empty="No interested leads yet — once contacts reply or opt in they'll show up here."
              onOpen={setQuickLead}
            />
            <LeadListCard
              title="All leads"
              subtitle={`${formatNumber(allLeads.length)} total`}
              leads={allLeads}
              empty="No leads yet. Add some from the Discover tab."
              onOpen={setQuickLead}
              scroll
            />
          </div>
        </>
      )}

      <LeadQuickView lead={quickLead} onClose={() => setQuickLead(null)} />
    </div>
  );
}

function LeadListCard({
  title,
  subtitle,
  leads,
  empty,
  onOpen,
  scroll,
}: {
  title: string;
  subtitle: string;
  leads: {
    id: string;
    business_name: string;
    status: string;
    business_type: string;
    city: string | null;
    state: string | null;
  }[];
  empty: string;
  onOpen: (lead: any) => void;
  scroll?: boolean;
}) {
  // Drawing thousands of rows freezes the page; show the most recent and link to Leads.
  const MAX_ROWS = 50;
  const shown = leads.slice(0, MAX_ROWS);
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-card">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="font-display text-base font-semibold">{title}</h3>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
        <Building2 className="h-4 w-4 text-emerald" />
      </div>
      {leads.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className={`divide-y divide-border ${scroll ? "max-h-[520px] overflow-y-auto" : ""}`}>
          {shown.map((l) => (
            <li key={l.id}>
              <button
                type="button"
                onClick={() => onOpen(l)}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
                  <Building2 className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{l.business_name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {BUSINESS_TYPE_LABEL[l.business_type as BusinessType]}
                    {(l.city || l.state) && " · " + [l.city, l.state].filter(Boolean).join(", ")}
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {STATUS_LABEL[l.status as LeadStatus] ?? l.status}
                </span>
              </button>
            </li>
          ))}
          {leads.length > MAX_ROWS ? (
            <li className="px-2 py-2 text-xs">
              <Link to="/leads" className="font-medium text-emerald hover:underline">
                See all {leads.length.toLocaleString()} on the Leads page →
              </Link>
            </li>
          ) : null}
        </ul>
      )}
    </div>
  );
}

type Kpis = {
  total: number;
  newLeads: number;
  active: number;
  contacted: number;
  interested: number;
  negotiating: number;
  replied: number;
  bounced: number;
  followUpsToday: number;
  meetings: number;
  won: number;
  lost: number;
  conversionRate: number;
  pipelineValue: number;
  wonRevenue: number;
  tasksDueToday: number;
  overdueTasks: number;
  upcomingTasks: number;
};

type StatCard = {
  label: string;
  value: string;
  icon: typeof Store;
  accent: "emerald" | "gold" | "muted";
  to?: string;
  search?: Record<string, string>;
};

function StatGrid({ kpis }: { kpis: Kpis }) {
  const cards: StatCard[] = [
    {
      label: "Total Leads",
      value: formatNumber(kpis.total),
      icon: Store,
      accent: "emerald",
      to: "/leads",
    },
    {
      label: "New Leads",
      value: formatNumber(kpis.newLeads),
      icon: Sparkles,
      accent: "emerald",
      to: "/leads",
      search: { status: "new_lead" },
    },
    {
      label: "Contacted",
      value: formatNumber(kpis.contacted),
      icon: PhoneCall,
      accent: "muted",
      to: "/leads",
      search: { status: "contacted" },
    },
    {
      label: "Interested",
      value: formatNumber(kpis.interested),
      icon: Users,
      accent: "emerald",
      to: "/leads",
      search: { status: "interested,replied" },
    },
    {
      label: "Negotiating",
      value: formatNumber(kpis.negotiating),
      icon: TrendingUp,
      accent: "gold",
      to: "/leads",
      search: { status: "negotiating" },
    },
    {
      label: "Meetings",
      value: formatNumber(kpis.meetings),
      icon: CalendarClock,
      accent: "emerald",
      to: "/leads",
      search: { status: "meeting_scheduled" },
    },
    {
      label: "Customers",
      value: formatNumber(kpis.won),
      icon: Trophy,
      accent: "gold",
      to: "/leads",
      search: { status: "customer" },
    },
    {
      label: "Bounced",
      value: formatNumber(kpis.bounced),
      icon: AlertTriangle,
      accent: "muted",
      to: "/leads",
      search: { status: "bounced" },
    },
    {
      label: "Tasks Due Today",
      value: formatNumber(kpis.tasksDueToday),
      icon: CheckCircle2,
      accent: "emerald",
      to: "/tasks",
    },
    {
      label: "Waiting on you",
      value: formatNumber(kpis.overdueTasks),
      icon: CalendarClock,
      accent: "gold",
      to: "/tasks",
    },
    {
      label: "Conversion Rate",
      value: formatPercent(kpis.conversionRate),
      icon: Percent,
      accent: "emerald",
    },
    {
      label: "Revenue Pipeline",
      value: formatCurrency(kpis.pipelineValue, true),
      icon: DollarSign,
      accent: "gold",
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
      {cards.map((c) => {
        const inner = (
          <>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">{c.label}</span>
              <span
                className={
                  c.accent === "gold"
                    ? "flex h-7 w-7 items-center justify-center rounded-lg bg-gold/15 text-gold"
                    : c.accent === "emerald"
                      ? "flex h-7 w-7 items-center justify-center rounded-lg bg-emerald/15 text-emerald"
                      : "flex h-7 w-7 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                }
              >
                <c.icon className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2 font-display text-2xl font-bold">{c.value}</div>
          </>
        );
        const cls = `rounded-2xl border border-border bg-card p-4 shadow-card transition-colors ${c.to ? "hover:border-emerald/60 hover:bg-accent/20 cursor-pointer" : "hover:border-emerald/40"}`;
        if (c.to) {
          return (
            <Link key={c.label} to={c.to} search={c.search as never} className={`${cls} block`}>
              {inner}
            </Link>
          );
        }
        return (
          <div key={c.label} className={cls}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}

type TaskRow = {
  id: string;
  title: string;
  due_date: string | null;
  lead_id: string | null;
};

function TaskPanel({
  title,
  icon: Icon,
  accent,
  tasks,
  empty,
}: {
  title: string;
  icon: typeof CalendarClock;
  accent: "emerald" | "gold" | "muted";
  tasks: TaskRow[];
  empty: string;
}) {
  const accentClass =
    accent === "gold"
      ? "bg-gold/15 text-gold"
      : accent === "emerald"
        ? "bg-emerald/15 text-emerald"
        : "bg-muted text-muted-foreground";
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-card">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-display text-base font-semibold">{title}</h3>
        <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${accentClass}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      {tasks.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="space-y-1">
          {tasks.slice(0, 6).map((t) => {
            const row = (
              <div className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 hover:bg-accent/50">
                <span className="truncate text-sm">{t.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {relativeDate(t.due_date)}
                </span>
              </div>
            );
            return (
              <li key={t.id}>
                {t.lead_id ? (
                  <Link to="/leads/$leadId" params={{ leadId: t.lead_id }}>
                    {row}
                  </Link>
                ) : (
                  <Link to="/tasks">{row}</Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  className,
  children,
}: {
  title: string;
  subtitle?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`rounded-2xl border border-border bg-card p-5 shadow-card ${className ?? ""}`}>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h3 className="font-display text-base font-semibold">{title}</h3>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        <TrendingUp className="h-4 w-4 text-emerald" />
      </div>
      {children}
    </div>
  );
}

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { name: string; value: number; payload?: { label?: string } }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-card">
      <p className="mb-1 font-medium">{label ?? payload[0]?.payload?.label ?? payload[0]?.name}</p>
      {payload.map((p, i) => (
        <p key={i} className="text-muted-foreground">
          {p.name}: <span className="font-semibold text-foreground">{p.value}</span>
        </p>
      ))}
    </div>
  );
}

function LoadingState() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 10 }).map((_, i) => (
          <Skeleton key={i} className="h-[88px] rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Skeleton className="h-[180px] rounded-2xl" />
        <Skeleton className="h-[180px] rounded-2xl" />
        <Skeleton className="h-[180px] rounded-2xl" />
      </div>
    </div>
  );
}
