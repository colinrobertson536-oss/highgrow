import { OutreachNav } from "@/components/app/outreach/OutreachNav";
import { useAuth } from "@/lib/auth";
import { browserKey, BROWSER_DRAFTS_EVENT, type BrowserScope } from "@/lib/browser-drafts";
import { RecoverBrowserDrafts } from "@/components/app/RecoverBrowserDrafts";
import { useEffect, useMemo, useRef, useState } from "react";
import { FollowUpLane } from "@/components/app/FollowUpLane";
import { CleanupLane } from "@/components/app/CleanupLane";
import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/app/RouteError";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Send,
  Sparkles,
  Mail,
  Pencil,
  Inbox,
  Loader2,
  Phone,
  MapPin,
  Clock,
  X,
} from "lucide-react";
import {
  useUserLocation,
  setUserLocation,
  applyFallbackLocation,
  FALLBACK_ADDRESS,
} from "@/lib/geo-store";
import { haversineMeters, formatDistance } from "@/lib/proximity";
import { getLeads, getMyContext, getOutreachActivity } from "@/lib/crm.functions";
import { getGmailAccounts } from "@/lib/gmail.functions";
import { sendColdEmail, getSendingStatus } from "@/lib/mailgun.functions";
import { getSendGuard } from "@/lib/send-guard.functions";
import { Countdown } from "@/components/app/Countdown";
import { SendGuardBanner } from "@/components/app/SendGuardBanner";
import { computeSendHealth, isProviderUnauthorized } from "@/lib/send-health";
import { stockingFit, type Audience, type Fit } from "@/lib/stocking-fit";
import { SentEmailsPanel } from "@/components/app/SentEmailsPanel";
import { generateDrafts } from "@/lib/email-drafts";
import { useSendFrom, setSendFrom } from "@/lib/send-from-store";
import { useSendLimit, SEND_LIMIT_OPTIONS } from "@/lib/send-limit";
import { scoreEmail, TIER_LABEL, TIER_CLASS } from "@/lib/deliverability";
import { isCleanEmail } from "@/lib/email-sanitize";
import { pruneSelection, toggleSelection } from "@/lib/outreach-selection";
import { groupByInbox, inboxKey, uniqueInboxLeads } from "@/lib/shared-inbox";
import { isHardStop } from "@/lib/send-pacing";
import { LeadQuickView } from "@/components/app/LeadQuickView";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  type LeadRow,
  type Override,
  isCreatorLead,
  isSendable,
  readOverrides,
  saveOverride,
  EMAIL_OK,
  isRateLimited,
  OVERRIDES_EVENT,
} from "@/lib/outreach-shared";
import { ColdCallList } from "@/components/app/outreach/ColdCallList";
import { EditDialog } from "@/components/app/outreach/EditDialog";
import { RetailerFocus } from "@/components/app/outreach/RetailerFocus";
import { PageNumbers } from "@/components/app/outreach/PageNumbers";

export const Route = createFileRoute("/_authenticated/outreach")({
  head: () => ({
    meta: [
      { title: "Outreach — Highgrow" },
      {
        name: "description",
        content:
          "Paced cold email batches, sent history, and cold-call scripts for wholesale accounts.",
      },
      { property: "og:title", content: "Outreach — Highgrow" },
      {
        property: "og:description",
        content:
          "Paced cold email batches, sent history, and cold-call scripts for wholesale accounts.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  errorComponent: ({ error, reset }) => <RouteError error={error} reset={reset} />,
  component: OutreachPage,
});

function OutreachPage() {
  const { user } = useAuth();
  const fetchContext = useServerFn(getMyContext);
  const {
    data: context,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["my-context", user?.id],
    queryFn: () => fetchContext(),
    enabled: !!user,
  });
  if (isError)
    return (
      <div className="p-6">
        <p>Workspace could not be loaded.</p>
        <Button onClick={() => void refetch()}>Retry</Button>
      </div>
    );
  if (!user || !context) return <div className="p-6">Loading workspace…</div>;
  if (!context.currentOrgId)
    return <div className="p-6">No workspace is available for this account.</div>;
  const scope = { userId: user.id, orgId: context.currentOrgId };
  return <ScopedOutreachPage key={browserKey("outreach", scope)} scope={scope} />;
}

function ScopedOutreachPage({ scope }: { scope: BrowserScope }) {
  const qc = useQueryClient();
  const fetchLeads = useServerFn(getLeads);
  const fetchContext = useServerFn(getMyContext);
  const fetchAccounts = useServerFn(getGmailAccounts);
  const sendCold = useServerFn(sendColdEmail);
  const fetchSendingStatus = useServerFn(getSendingStatus);

  const fetchActivity = useServerFn(getOutreachActivity);

  const {
    data: leads,
    isLoading,
    isError: leadsError,
  } = useQuery({
    queryKey: ["leads", scope.userId, scope.orgId],
    queryFn: () => fetchLeads(),
  });
  const { data: context, isError: contextError } = useQuery({
    queryKey: ["my-context", scope.userId],
    queryFn: () => fetchContext(),
  });
  const { data: accounts, isError: accountsError } = useQuery({
    queryKey: ["gmail-accounts"],
    queryFn: () => fetchAccounts(),
  });
  const {
    data: sendingStatus,
    isError: sendingStatusError,
    isSuccess: sendingStatusLoaded,
  } = useQuery({
    queryKey: ["sending-status", context?.currentOrgId],
    queryFn: () => fetchSendingStatus({ data: { org_id: context!.currentOrgId! } }),
    enabled: !!context?.currentOrgId,
    refetchInterval: 60_000,
  });
  // Outreach goes through Mailgun/Resend when set up, otherwise through Gmail.
  const transport = sendingStatus?.transport;
  const useMailgun = transport === "mailgun";
  // background enrichment loop handles missing emails silently

  const { data: activity } = useQuery({
    queryKey: ["outreach-activity"],
    queryFn: () => fetchActivity(),
  });
  const emailedSet = useMemo(() => new Set(activity?.emailedLeadIds ?? []), [activity]);
  const calledSet = useMemo(() => new Set(activity?.calledLeadIds ?? []), [activity]);
  const emailedAddressesSet = useMemo(() => new Set(activity?.emailedAddresses ?? []), [activity]);
  const normEmail = (raw: string) => {
    const e = raw.trim().toLowerCase();
    const [local, domain] = e.split("@");
    if (!domain) return e;
    const base = local.split("+")[0];
    if (domain === "gmail.com" || domain === "googlemail.com") {
      return `${base.replace(/\./g, "")}@gmail.com`;
    }
    return `${base}@${domain}`;
  };
  const wasAddressEmailed = (email?: string | null) =>
    !!email && emailedAddressesSet.has(normEmail(email));

  // Reply scanning now runs silently in the background via <BackgroundJobs />.

  const sendFrom = useSendFrom();
  // Inboxes whose Gmail connection is erroring can't be sent from.
  const healthyAccounts = (accounts ?? []).filter((a) => a.ok !== false);
  const selectedIsHealthy = sendFrom != null && healthyAccounts.some((a) => a.id === sendFrom);
  const activeFrom = selectedIsHealthy ? sendFrom : (healthyAccounts[0]?.id ?? null);

  // Retailers / Creators / All view filter — display only, never touches stages.
  const AUDIENCE_KEY = "jap.outreach-audience";
  const [audience, setAudienceState] = useState<Audience>("retailers");
  useEffect(() => {
    const v = window.localStorage.getItem(AUDIENCE_KEY);
    if (v === "retailers" || v === "creators" || v === "all") setAudienceState(v);
  }, []);
  const setAudience = (v: Audience) => {
    setAudienceState(v);
    setPage(0);
    try {
      window.localStorage.setItem(AUDIENCE_KEY, v);
    } catch {
      /* ignore */
    }
  };

  const [tab, setTab] = useState<"email" | "sent" | "followup" | "call">("email");
  const [style, setStyle] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Keep the batch you picked across reloads / tab switches until it's sent.
  const SELECTION_KEY = browserKey("jap.outreach-selection", scope);
  const [selectionLoaded, setSelectionLoaded] = useState(false);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SELECTION_KEY);
      if (raw) setSelected(new Set(JSON.parse(raw) as string[]));
    } catch {
      /* ignore */
    }
    setSelectionLoaded(true);
  }, []);
  useEffect(() => {
    if (!selectionLoaded) return;
    try {
      window.localStorage.setItem(SELECTION_KEY, JSON.stringify(Array.from(selected)));
    } catch {
      /* ignore */
    }
  }, [selected, selectionLoaded]);
  const [sending, setSending] = useState(false);
  // The in-flight batch stays pinned to the top of the list (in send order)
  // for the whole run — sent rows stay visible instead of vanishing.
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  // A restored selection must never eat into the batch: drop anything that can
  // no longer be sent (e.g. an email that turned out bad) or is gone entirely.
  useEffect(() => {
    if (!leads || sending) return;
    setSelected((prev) =>
      pruneSelection(prev, leads.filter((l) => l.org_id === scope.orgId) as LeadRow[]),
    );
  }, [leads, sending]);
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  // Edited/personal drafts survive tab switches and reloads.
  useEffect(() => {
    setOverrides(readOverrides(scope));
    const onStore = () => setOverrides(readOverrides(scope));
    window.addEventListener(OVERRIDES_EVENT, onStore);
    window.addEventListener(BROWSER_DRAFTS_EVENT, onStore);
    return () => {
      window.removeEventListener(OVERRIDES_EVENT, onStore);
      window.removeEventListener(BROWSER_DRAFTS_EVENT, onStore);
    };
  }, []);
  const [editing, setEditing] = useState<LeadRow | null>(null);
  // Lets the user abort a batch mid-flight (during a pacing gap or between sends).
  const cancelRef = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      cancelRef.current = true;
    };
  }, []);
  const [cancelling, setCancelling] = useState(false);
  function cancelSend() {
    cancelRef.current = true;
    setCancelling(true);
  }
  // The 5-minute pacing gap is stored as a wall-clock timestamp so a reload,
  // a backgrounded tab, or a tab switch can't reset or stall the countdown.
  const RESUME_KEY = browserKey("jap.outreach-resume-at", scope);
  const [resumeAt, setResumeAtState] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const setResumeAt = (ts: number) => {
    setResumeAtState(ts);
    try {
      if (ts > Date.now()) window.localStorage.setItem(RESUME_KEY, String(ts));
      else window.localStorage.removeItem(RESUME_KEY);
    } catch {
      /* ignore */
    }
  };
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(RESUME_KEY);
      if (raw) setResumeAtState(Number(raw) || 0);
    } catch {
      /* ignore */
    }
  }, []);
  // Gating tick only: this page is heavy, so it re-renders when a pacing gap
  // actually expires (or the tab comes back) — never on a permanent interval.
  // The visible per-second timer lives in <Countdown />.
  useEffect(() => {
    if (resumeAt <= Date.now()) return;
    const sync = () => setNow(Date.now());
    const t = setTimeout(sync, Math.max(250, resumeAt - Date.now()) + 100);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearTimeout(t);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [resumeAt]);
  const nextSendIn = Math.max(0, Math.ceil((resumeAt - now) / 1000));

  const { limit: userSendLimit, setLimit: setSendLimit } = useSendLimit();

  // Account-protection guard: caps, cooldown, and the 5-minute pacing gap.
  const fetchGuard = useServerFn(getSendGuard);
  const { data: guard, isError: guardError } = useQuery({
    queryKey: ["send-guard", context?.currentOrgId],
    queryFn: () => fetchGuard({ data: { org_id: context!.currentOrgId! } }),
    enabled: !!context?.currentOrgId,
    refetchInterval: 60_000,
  });

  // The server knows the real pacing gap (it survives reloads and other tabs) —
  // fold it into the local wall-clock timer so the countdown always ticks.
  const guardNextMs = guard?.next_send_in_ms ?? 0;
  useEffect(() => {
    if (guardNextMs > 0) {
      const ts = Date.now() + guardNextMs;
      setResumeAtState((prev) => (ts > prev ? ts : prev));
      try {
        window.localStorage.setItem(RESUME_KEY, String(ts));
      } catch {
        /* ignore */
      }
    }
  }, [guardNextMs]);

  // Provider/auth health is tracked separately from caps/pacing.
  const [providerUnauthorized, setProviderUnauthorized] = useState(false);
  const [rateLimitedUntil, setRateLimitedUntil] = useState(0);
  const health = computeSendHealth({
    now: Date.now(),
    statusLoaded: sendingStatusLoaded,
    statusError: sendingStatusError,
    via: transport,
    unauthorized: providerUnauthorized,
    rateLimitedUntil,
    guardError,
    guard,
  });
  const guardBlocked = !!guard?.blocked;
  const guardAllowance = guardBlocked ? 0 : (guard?.allowance ?? userSendLimit);
  // The batch limit can only ever shrink against what the guard allows.
  const sendLimit = Math.max(0, Math.min(userSendLimit, guardAllowance));
  const [sentIds, setSentIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 25;

  const [quickLead, setQuickLead] = useState<LeadRow | null>(null);
  const [sortNearby, setSortNearby] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);
  const { coords: myCoords } = useUserLocation();

  const enableNearby = () => {
    if (sortNearby) {
      setSortNearby(false);
      return;
    }
    if (myCoords) {
      setSortNearby(true);
      return;
    }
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
        setSortNearby(true);
        setGeoLoading(false);
        toast.success("Sorting by distance from you.");
      },
      (err) => {
        setGeoLoading(false);
        applyFallbackLocation();
        setSortNearby(true);
        toast.info(
          err.code === err.PERMISSION_DENIED
            ? `Location off — sorting by distance from ${FALLBACK_ADDRESS}.`
            : `Couldn't get your location — using ${FALLBACK_ADDRESS} as your base.`,
        );
      },

      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 },
    );
  };

  const distanceOf = (l: LeadRow) =>
    myCoords && l.latitude != null && l.longitude != null
      ? haversineMeters(myCoords.lat, myCoords.lng, l.latitude, l.longitude)
      : Number.POSITIVE_INFINITY;

  const activeLeads = useMemo(
    () =>
      (leads ?? []).filter(
        (l) =>
          l.org_id === scope.orgId &&
          l.status !== "customer" &&
          l.status !== "closed_lost" &&
          l.status !== "archived",
      ),
    [leads],
  );
  const inboxGroups = useMemo(() => groupByInbox(leads ?? []), [leads]);
  const selectedInboxOwners = useMemo(() => {
    const owners = new Map<string, string>();
    for (const lead of leads ?? []) {
      if (selected.has(lead.id) && lead.email)
        owners.set(inboxKey(lead.email, lead.org_id), lead.id);
    }
    return owners;
  }, [leads, selected]);

  // Leads with an email on file. Leads you have NOT contacted yet float to the
  // top so fresh outreach is front and center; already-contacted leads sink,
  // and bad/undeliverable addresses (masked, malformed) sink below everything
  // and can never be selected or sent.
  // Base order: sorted once, only when the leads themselves change. Selection
  // and the in-flight batch are layered on top in a cheap O(n) pass so ticking
  // a checkbox never re-sorts the whole list.
  const fitById = useMemo(() => new Map<string, Fit>(), []);
  const baseSorted = useMemo(() => {
    const list = activeLeads.filter((l) => l.email && EMAIL_OK.test(l.email));
    fitById.clear();
    for (const l of list) fitById.set(l.id, stockingFit(l, myCoords ? distanceOf(l) : null));
    const rank = (l: LeadRow) => {
      if (!isCleanEmail(l.email)) return 2;
      return sentIds.has(l.id) ||
        emailedSet.has(l.id) ||
        wasAddressEmailed(l.email) ||
        l.last_contact_at
        ? 1
        : 0;
    };

    return [...list].sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      // In the mixed view creators still float above stores within a rank.
      if (audience === "all") {
        const ca = isCreatorLead(a) ? 0 : 1;
        const cb = isCreatorLead(b) ? 0 : 1;
        if (ca !== cb) return ca - cb;
      }
      if (sortNearby && myCoords) {
        const da = distanceOf(a);
        const db = distanceOf(b);
        if (da !== db) return da - db;
      }
      // Stores: strongest stocking fit first (evidence-based, see stocking-fit.ts).
      const fa = fitById.get(a.id)?.score ?? 0;
      const fb = fitById.get(b.id)?.score ?? 0;
      if (fa !== fb) return fb - fa;
      // Best-quality addresses first: likely-reply before bounce-risk.
      const qa = scoreEmail({ email: a.email, website: a.website }).score;
      const qb = scoreEmail({ email: b.email, website: b.website }).score;
      if (qa !== qb) return qb - qa;
      const ta = a.last_contact_at ? new Date(a.last_contact_at).getTime() : 0;
      const tb = b.last_contact_at ? new Date(b.last_contact_at).getTime() : 0;
      return tb - ta;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeLeads,
    emailedSet,
    emailedAddressesSet,
    sentIds,
    sortNearby,
    myCoords,
    audience,
    fitById,
  ]);

  // Cheap top-layer: the batch being sent (in send order) then the selected
  // rows float above the base order. O(n), no re-sort, so checkbox clicks are
  // instant even with thousands of leads.
  const emailable = useMemo(() => {
    const batchPos = new Map(batchIds.map((id, i) => [id, i]));
    const tier = (l: LeadRow) => {
      const b = batchPos.get(l.id);
      if (b !== undefined) return b;
      return selected.has(l.id) ? batchIds.length : batchIds.length + 1;
    };
    // Audience filter hides rows only; selected / in-flight rows always stay visible.
    const visible = baseSorted.filter((l) => {
      if (audience === "all" || selected.has(l.id) || batchPos.has(l.id)) return true;
      return audience === "creators" ? isCreatorLead(l) : !isCreatorLead(l);
    });
    return visible.sort((a, b) => tier(a) - tier(b));
  }, [baseSorted, selected, batchIds, audience]);
  // Leads with a phone number (for cold calling).
  const callable = useMemo(
    () => activeLeads.filter((l) => l.phone && l.phone.trim().length > 0),
    [activeLeads],
  );

  const draftFor = (lead: LeadRow): Override => {
    if (overrides[lead.id]) return overrides[lead.id];
    const drafts = generateDrafts(lead);
    const d = drafts[style % drafts.length];
    return { subject: d.subject, body: d.body };
  };

  // You can never select more leads than the current batch limit allows.
  const atSelectionCap = sendLimit > 0 && selected.size >= sendLimit;
  // While a batch is running (or during the 5-minute pacing gap) the selection
  // is frozen — no adding leads mid-flight.
  const inCooldown = sending || nextSendIn > 0 || (guard?.next_send_in_ms ?? 0) > 0;
  const selectionLocked = inCooldown || guardBlocked;

  const toggle = (id: string) => {
    const lead = (leads ?? []).find((l) => l.id === id);
    if (
      !selected.has(id) &&
      lead?.email &&
      selectedInboxOwners.has(inboxKey(lead.email, lead.org_id))
    ) {
      toast.info(
        "That inbox is already selected through another lead. Deselect it first to switch locations.",
      );
      return;
    }
    const { next, error } = toggleSelection(selected, id, {
      lead,
      selectionLocked,
      guardBlocked,
      sendLimit,
    });
    if (error) toast.error(error);
    else setSelected(next);
  };

  const selectableIds = uniqueInboxLeads(
    emailable.filter((l) => isSendable(l, sentIds, emailedSet, wasAddressEmailed)),
  ).map((l) => l.id);
  const capacity = sendLimit === 0 ? 0 : Math.min(selectableIds.length, sendLimit);
  const allSelected = capacity > 0 && selected.size >= capacity;
  const toggleAll = () => {
    if (selectionLocked) {
      toast.error("Selection is locked until the current batch finishes.");
      return;
    }
    if (allSelected) {
      setSelected(new Set());
      return;
    }
    if (sendLimit === 0) {
      toast.error("Sending is paused. Raise the batch limit to select leads.");
      return;
    }
    setSelected(new Set(selectableIds.slice(0, sendLimit)));
  };

  // Missing-email scanning now runs automatically in the background.

  // One send, routed to the right provider.
  async function deliver(lead: LeadRow, d: { subject: string; body: string }, force: boolean) {
    const base = {
      org_id: context!.currentOrgId!,
      lead_id: lead.id,
      to: lead.email!.trim(),
      subject: d.subject.trim(),
      body: d.body,
    };
    if (!active.current || lead.org_id !== scope.orgId)
      throw new Error("Workspace changed — batch stopped.");
    if (transport === "none") throw new Error("Connect a Gmail inbox in Settings to send.");
    await sendCold({ data: { ...base, force_resend: force, from_account: activeFrom } });
  }

  async function sendSelected() {
    if (!context?.currentOrgId) {
      toast.error("No workspace found.");
      return;
    }
    const targets = emailable.filter(
      (l) =>
        l.org_id === scope.orgId &&
        selected.has(l.id) &&
        isSendable(l, sentIds, emailedSet, wasAddressEmailed),
    );
    if (targets.length === 0) {
      toast.error("Select at least one lead to email.");
      return;
    }
    if (sendLimit === 0) {
      toast.error("Sending is paused. Raise the batch limit to send.");
      return;
    }
    if (!health.canSend) {
      toast.error(`Can't send right now: ${health.providerLabel}.`);
      return;
    }
    // Defensive for restored selections and addresses edited since selection.
    // Keep skipped siblings selected; their records and drafts remain untouched.
    const uniqueTargets = uniqueInboxLeads(targets);
    const duplicates = targets.length - uniqueTargets.length;
    if (duplicates)
      toast.info(
        `${duplicates} shared-inbox lead${duplicates === 1 ? "" : "s"} skipped — one email per inbox in this batch.`,
      );
    const batch = uniqueTargets.slice(0, sendLimit);
    cancelRef.current = false;
    setCancelling(false);
    setSending(true);
    setBatchIds(batch.map((l) => l.id));
    setPage(0);
    let ok = 0;
    let fail = 0;
    // Wall-clock wait so a reload mid-gap resumes where it left off.
    let cancelled = false;
    let rateLimited = false;
    const waitUntil = async (until: number) => {
      setResumeAt(until);
      // No per-second state updates here: the visible timer lives in
      // <Countdown />, so this loop only polls for cancellation.
      while (Date.now() < until) {
        if (cancelRef.current) break;
        await new Promise((r) => setTimeout(r, 500));
      }
      // A cancelled batch still respects the pacing gap before the next send.
      if (!cancelRef.current) setResumeAt(0);
    };

    // Honour any pacing gap still running from a previous (interrupted) batch.
    if (resumeAt > Date.now()) await waitUntil(resumeAt);
    for (let idx = 0; idx < batch.length; idx++) {
      if (cancelRef.current) {
        cancelled = true;
        break;
      }
      const lead = batch[idx];
      const d = draftFor(lead);
      setCurrentId(lead.id);
      try {
        await deliver(lead, d, false);
        ok++;
        setSentIds((prev) => new Set(prev).add(lead.id));
        setSelected((prev) => {
          const next = new Set(prev);
          next.delete(lead.id);
          return next;
        });
      } catch (e) {
        fail++;
        if (isProviderUnauthorized(e)) {
          setProviderUnauthorized(true);
          toast.error(
            `${useMailgun ? "Mailgun" : "Gmail"} rejected the credentials — stopping the batch. Fix the connection in Settings.`,
          );
          rateLimited = true;
          cancelled = true;
          break;
        }
        if (isRateLimited(e)) {
          setRateLimitedUntil(Date.now() + 60_000);
          // Hard stop: the inbox is rate-limited, so every further send would
          // fail too. Keep the rest selected for later and bail out now.
          toast.error(
            `Rate limit hit — stopping the batch. ${batch.length - idx - 1} email${batch.length - idx - 1 === 1 ? "" : "s"} left selected for later.`,
          );
          rateLimited = true;
          cancelled = true;
          break;
        }
        toast.error(`${lead.business_name}: ${(e as Error).message}`);
        if (isHardStop(e)) {
          cancelled = true;
          break;
        }
      }
      // Throttle: one email every 5 minutes, on every provider. Bursts are
      // exactly what gets a sending account disabled.
      if (idx < batch.length - 1) {
        const gap = 300_000 + Math.floor(Math.random() * 90_000);
        await waitUntil(Date.now() + gap);
      }
    }
    setSending(false);
    setCurrentId(null);
    setBatchIds([]);
    setCancelling(false);
    cancelRef.current = false;

    if (ok) toast.success(`Sent ${ok} email${ok === 1 ? "" : "s"}.`);
    if (cancelled && !rateLimited) {
      toast.info(
        `Send cancelled — ${ok} sent, ${batch.length - ok - fail} left selected for later.`,
      );
    }
    if (!cancelled && uniqueTargets.length > batch.length)
      toast.info(
        `Batch limit is ${sendLimit} — ${uniqueTargets.length - batch.length} still selected for the next batch.`,
      );
    if (fail && !ok) toast.error("No emails were sent.");
    qc.invalidateQueries({ queryKey: ["leads"] });
    qc.invalidateQueries({ queryKey: ["send-guard"] });
    qc.invalidateQueries({ queryKey: ["outreach-activity"] });
    qc.invalidateQueries({ queryKey: ["sending-status"] });
  }

  // Reload restores choices and pacing only. Sending always requires a click;
  // legacy/global batch flags never authorize a new session's batch.
  const queryErrors: string[] = [];
  if (leadsError) queryErrors.push("your leads");
  if (contextError) queryErrors.push("your workspace");
  if (accountsError) queryErrors.push("your connected inboxes");
  if (sendingStatusError) queryErrors.push("sending status");
  if (guardError) queryErrors.push("the send guard");

  return (
    <div className="mx-auto max-w-[1100px] space-y-5 p-4 sm:p-6 lg:p-8">
      <RecoverBrowserDrafts
        scope={scope}
        leadIds={(leads ?? []).filter((l) => l.org_id === scope.orgId).map((l) => l.id)}
        disabled={sending}
      />
      {selectionLoaded && selected.size > 0 && !sending && (
        <p className="text-xs text-muted-foreground">
          Your selection is saved for this account and workspace. Sending starts only when you click
          Send.
        </p>
      )}
      {queryErrors.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <span>Couldn't load {queryErrors.join(", ")} — what you see may be out of date.</span>
          <Button size="sm" variant="outline" onClick={() => qc.invalidateQueries()}>
            Retry
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Outreach</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Email your leads or work a cold-call list — status updates to Contacted automatically.
          </p>
        </div>
      </div>

      {tab === "email" && audience !== "creators" && !isLoading && !leadsError && (
        <RetailerFocus
          leads={leads ?? []}
          orgId={context?.currentOrgId}
          contactedIds={emailedSet}
          onOpenLead={setQuickLead}
        />
      )}

      {/* Sending capacity / warm-up status */}
      {sendingStatus ? (
        <div className="rounded-xl border border-border bg-card p-3 text-sm">
          {useMailgun ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-medium">
                {sendingStatus.identities.reduce((n, i) => n + i.sent_today, 0)} of{" "}
                {sendingStatus.identities
                  .filter((i) => i.is_active)
                  .reduce((n, i) => n + i.effective_cap, 0)}{" "}
                sent today
              </span>
              <span className="text-muted-foreground">
                {sendingStatus.remaining_today} left across{" "}
                {sendingStatus.identities.filter((i) => i.is_active).length} sending address
                {sendingStatus.identities.filter((i) => i.is_active).length === 1 ? "" : "es"}
              </span>
              {nextSendIn > 0 ? (
                <span className="text-muted-foreground">
                  next send in <Countdown until={resumeAt} />
                </span>
              ) : null}
            </div>
          ) : transport === "gmail" ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-medium">
                {guard
                  ? `${guard.sent_24h} of ${guard.daily_cap} sent today`
                  : "Sending through Gmail"}
              </span>
              <span className="text-muted-foreground">
                Sends through {activeFrom ?? "your Gmail"}, at least 5 minutes apart
                {guard ? `, ${guard.weekly_cap} a week max` : ""}.
              </span>
              {nextSendIn > 0 ? (
                <span className="text-muted-foreground">
                  next send in <Countdown until={resumeAt} />
                </span>
              ) : null}
            </div>
          ) : (
            <p className="text-muted-foreground">
              Connect a Gmail inbox in Settings to send outreach.
            </p>
          )}
        </div>
      ) : null}

      {/* Inbox connection errors */}
      {(accounts ?? []).some((a) => a.ok === false) ? (
        <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p className="font-semibold text-destructive">Inbox connection problem</p>
          <ul className="mt-2 space-y-1 text-muted-foreground">
            {(accounts ?? [])
              .filter((a) => a.ok === false)
              .map((a) => (
                <li key={a.id}>
                  <span className="font-medium text-foreground">{a.email}</span> — {a.error}
                </li>
              ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">
            Reconnect the inbox in Settings, then refresh this page.
          </p>
        </div>
      ) : null}

      <OutreachNav
        value={tab}
        onChange={setTab}
        emailCount={emailable.length}
        callCount={callable.length}
      />

      {tab === "email" ? (
        <>
          {/* Controls */}
          <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card p-4 shadow-card">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Send from</label>
              <Select value={activeFrom ?? undefined} onValueChange={(v) => setSendFrom(v)}>
                <SelectTrigger className="w-64">
                  <SelectValue placeholder="Connect a Gmail inbox" />
                </SelectTrigger>
                <SelectContent>
                  {(accounts ?? []).map((a) => (
                    <SelectItem key={a.id} value={a.id} disabled={a.ok === false}>
                      {a.email}
                      {a.ok === false ? " — unavailable (connection error)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Draft style</label>
              <div className="flex gap-1.5">
                {["Warm", "Direct", "Drop-by"].map((label, i) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setStyle(i)}
                    className={
                      "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors " +
                      (style === i
                        ? "border-emerald/40 bg-emerald/15 text-emerald"
                        : "border-border text-muted-foreground hover:bg-accent")
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <div
                role="tablist"
                aria-label="Show"
                className="flex rounded-full border border-border p-0.5"
              >
                {(["retailers", "creators", "all"] as const).map((a) => (
                  <button
                    key={a}
                    type="button"
                    role="tab"
                    aria-selected={audience === a}
                    onClick={() => setAudience(a)}
                    className={
                      "rounded-full px-2.5 py-1 text-xs font-medium capitalize transition-colors " +
                      (audience === a
                        ? "bg-emerald/15 text-emerald"
                        : "text-muted-foreground hover:bg-accent")
                    }
                  >
                    {a}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={enableNearby}
                disabled={geoLoading}
                className={
                  "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 " +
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
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                Batch limit
                <select
                  value={sendLimit}
                  onChange={(e) => setSendLimit(Number(e.target.value))}
                  className="rounded-md border border-border bg-card px-2 py-1 text-xs"
                  title="Maximum emails sent in one go"
                >
                  {SEND_LIMIT_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n === 0 ? "Paused" : `${n} per batch`}
                    </option>
                  ))}
                </select>
              </label>
              <span className="text-xs text-muted-foreground">
                {selected.size}
                {sendLimit > 0 ? ` / ${sendLimit}` : ""} selected
              </span>
              <Button
                variant="hero"
                size="sm"
                onClick={sendSelected}
                disabled={sending || selected.size === 0 || !health.canSend || sendLimit === 0}
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {guardBlocked ? (
                  "Sending blocked"
                ) : !health.canSend && health.capacity !== "blocked" ? (
                  "Sending unavailable"
                ) : sendLimit === 0 ? (
                  "Sending paused"
                ) : nextSendIn > 0 ? (
                  <>
                    Next send in <Countdown until={resumeAt} />
                  </>
                ) : (
                  `Send ${Math.min(selected.size, sendLimit) || ""} email${Math.min(selected.size, sendLimit) === 1 ? "" : "s"}`
                )}
              </Button>
              {sending && (
                <Button variant="outline" size="sm" onClick={cancelSend} disabled={cancelling}>
                  <X className="h-4 w-4" />
                  {cancelling ? "Cancelling…" : "Cancel send"}
                </Button>
              )}
              {nextSendIn > 0 && (
                <span className="flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-1 font-mono text-xs tabular-nums text-amber-500">
                  <Clock className="h-3.5 w-3.5" />
                  <Countdown until={resumeAt} />
                </span>
              )}
            </div>
          </div>

          {guard && <SendGuardBanner guard={guard} health={health} />}
          <p className="text-xs text-muted-foreground">
            Batch selection picks one lead per inbox. Shared inboxes are labeled; they do not verify
            a shared buyer or stocking interest.
          </p>

          {isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-14 rounded-xl" />
              ))}
            </div>
          ) : emailable.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-12 text-center shadow-card">
              <Inbox className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                No leads with an email address yet. Use “Find missing emails” to scan your leads’
                websites.
              </p>
            </div>
          ) : (
            (() => {
              const totalPages = Math.max(1, Math.ceil(emailable.length / PAGE_SIZE));
              const currentPage = Math.min(page, totalPages - 1);
              const pageStart = currentPage * PAGE_SIZE;
              const pageRows = emailable.slice(pageStart, pageStart + PAGE_SIZE);
              return (
                <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
                  <div className="flex items-center gap-3 border-b border-border px-4 py-2.5 text-xs font-medium text-muted-foreground">
                    <Checkbox
                      checked={allSelected}
                      disabled={selectionLocked}
                      onCheckedChange={toggleAll}
                    />

                    <span className="flex-1">Lead</span>
                    <span className="hidden w-64 sm:block">Subject</span>
                    <span className="w-20 text-right">Edit</span>
                  </div>
                  <div className="divide-y divide-border">
                    {pageRows.map((lead) => {
                      const d = draftFor(lead);
                      const sent =
                        sentIds.has(lead.id) ||
                        emailedSet.has(lead.id) ||
                        wasAddressEmailed(lead.email);
                      const quality = scoreEmail({
                        email: lead.email,
                        website: lead.website,
                      });
                      const badEmail = !isCleanEmail(lead.email);
                      const siblings = inboxGroups.get(inboxKey(lead.email, lead.org_id)) ?? [];
                      return (
                        <div
                          key={lead.id}
                          className={
                            "flex items-center gap-3 px-4 py-3 text-sm " +
                            (sent ? "opacity-50" : "")
                          }
                        >
                          <Checkbox
                            checked={selected.has(lead.id)}
                            disabled={
                              (badEmail && !selected.has(lead.id)) ||
                              sent ||
                              selectionLocked ||
                              (atSelectionCap && !selected.has(lead.id))
                            }
                            onCheckedChange={() => toggle(lead.id)}
                          />
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => setQuickLead(lead)}
                              className="truncate text-left font-medium hover:text-emerald"
                            >
                              {lead.business_name}
                            </button>
                            {sending && batchIds.includes(lead.id) && (
                              <span
                                className={
                                  "ml-1.5 rounded-full px-1.5 py-0.5 align-middle text-[10px] font-medium " +
                                  (sentIds.has(lead.id)
                                    ? "bg-emerald/15 text-emerald"
                                    : currentId === lead.id
                                      ? "bg-gold/15 text-gold"
                                      : "bg-muted text-muted-foreground")
                                }
                              >
                                {sentIds.has(lead.id)
                                  ? "Sent ✓"
                                  : currentId === lead.id
                                    ? "Sending…"
                                    : "Queued"}
                              </span>
                            )}
                            {!isCreatorLead(lead) &&
                              fitById.get(lead.id) &&
                              (() => {
                                const f = fitById.get(lead.id)!;
                                return (
                                  <span
                                    className={
                                      "ml-1.5 shrink-0 rounded-full border px-1.5 py-0.5 align-middle text-[10px] font-medium " +
                                      (f.interest === "confirmed"
                                        ? "border-emerald/30 bg-emerald/10 text-emerald"
                                        : f.interest === "recorded"
                                          ? "border-gold/30 bg-gold/10 text-gold"
                                          : "border-border bg-muted text-muted-foreground")
                                    }
                                    title={`Stocking fit ${f.score}/100\n${f.reasons.join("\n") || "No fit signals on file"}\n${f.interest === "confirmed" ? `Buyer confirmed: ${f.interestEvidence}` : f.interest === "recorded" ? `Interest recorded (not confirmed willingness): ${f.interestEvidence}` : "Stocking interest unverified — fit is not willingness"}`}
                                  >
                                    Fit {f.score} ·{" "}
                                    {f.interest === "confirmed"
                                      ? `confirmed — ${f.interestEvidence}`
                                      : f.interest === "recorded"
                                        ? `interest recorded — ${f.interestEvidence}`
                                        : "interest unverified"}
                                  </span>
                                );
                              })()}
                            {isCreatorLead(lead) && (
                              <span
                                className="ml-1.5 shrink-0 rounded-full border border-emerald/30 bg-emerald/10 px-1.5 py-0.5 align-middle text-[10px] font-medium text-emerald"
                                title="Creator from the Social tab"
                              >
                                Creator
                              </span>
                            )}
                            {siblings.length > 1 && (
                              <span
                                className="ml-1.5 rounded-full border border-border bg-muted px-1.5 py-0.5 align-middle text-[10px] font-medium text-muted-foreground"
                                title={`Exact email also on: ${siblings
                                  .filter((l) => l.id !== lead.id)
                                  .map((l) => l.business_name)
                                  .join(
                                    ", ",
                                  )}\nShared inbox only — buyer identity and stocking interest are unverified. Select one lead per inbox.`}
                              >
                                Shared inbox · {siblings.length} leads
                              </span>
                            )}
                            <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                              <Mail className="h-3 w-3" />
                              <span className={badEmail ? "truncate text-destructive" : "truncate"}>
                                {lead.email}
                              </span>
                              {badEmail ? (
                                <span
                                  className="ml-1 shrink-0 rounded-full border border-destructive/30 bg-destructive/15 px-1.5 py-0.5 text-[10px] font-medium text-destructive"
                                  title="This address is masked or malformed and would bounce. Edit the lead to fix it."
                                >
                                  Bad Email
                                </span>
                              ) : (
                                <span
                                  className={
                                    "ml-1 shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium " +
                                    TIER_CLASS[quality.tier]
                                  }
                                  title={quality.reason}
                                >
                                  {TIER_LABEL[quality.tier]}
                                </span>
                              )}
                              {sortNearby && myCoords && Number.isFinite(distanceOf(lead)) && (
                                <span className="ml-2 inline-flex items-center gap-0.5 text-emerald">
                                  <MapPin className="h-3 w-3" />
                                  {formatDistance(distanceOf(lead))}
                                </span>
                              )}
                            </p>
                            {siblings.length > 1 && (
                              <details className="mt-1 text-xs text-muted-foreground">
                                <summary className="cursor-pointer hover:text-foreground">
                                  Other leads using this inbox
                                </summary>
                                <ul className="mt-1 space-y-1 pl-3">
                                  {siblings
                                    .filter((l) => l.id !== lead.id)
                                    .slice(0, 10)
                                    .map((sibling) => (
                                      <li key={sibling.id}>
                                        <button
                                          type="button"
                                          className="text-left underline underline-offset-2 hover:text-emerald"
                                          onClick={() => setQuickLead(sibling)}
                                        >
                                          {sibling.business_name}
                                        </button>
                                      </li>
                                    ))}
                                  {siblings.length > 11 && (
                                    <li>And {siblings.length - 11} more leads</li>
                                  )}
                                </ul>
                              </details>
                            )}
                          </div>
                          <p className="hidden w-64 truncate text-xs text-muted-foreground sm:block">
                            {overrides[lead.id] && (
                              <Sparkles className="mr-1 inline h-3 w-3 text-emerald" />
                            )}
                            {d.subject}
                          </p>
                          <div className="w-20 text-right">
                            <button
                              className="rounded p-1 text-muted-foreground hover:text-emerald"
                              onClick={() => setEditing(lead)}
                              title="Edit draft"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {totalPages > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
                      <span>
                        {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, emailable.length)} of{" "}
                        {emailable.length}
                      </span>
                      <PageNumbers
                        current={currentPage}
                        total={totalPages}
                        onChange={(p) => setPage(p)}
                      />
                    </div>
                  )}
                </div>
              );
            })()
          )}
        </>
      ) : tab === "followup" ? (
        <FollowUpLane
          leads={leads ?? []}
          orgId={context?.currentOrgId}
          onOpenLead={(l) => setQuickLead(l)}
        />
      ) : tab === "sent" ? (
        <div className="space-y-4">
          <CleanupLane leads={leads ?? []} onOpenLead={(l) => setQuickLead(l)} />
          <SentEmailsPanel
            onOpenLead={(id) => {
              const l = leads?.find((x) => x.id === id);
              if (l) setQuickLead(l);
            }}
          />
        </div>
      ) : (
        <ColdCallList
          leads={callable}
          isLoading={isLoading}
          orgId={context?.currentOrgId ?? null}
          alreadyCalled={calledSet}
          onOpenLead={(l) => setQuickLead(l)}
          sortNearby={sortNearby}
          onToggleNearby={enableNearby}
          geoLoading={geoLoading}
          myCoords={myCoords}
        />
      )}

      {editing && (
        <EditDialog
          key={editing.id}
          lead={editing}
          initial={draftFor(editing)}
          hasCustomDraft={!!overrides[editing.id]}
          onClose={() => setEditing(null)}
          onSave={(id, val) => {
            setOverrides((prev) => ({ ...prev, [id]: val }));
            saveOverride(scope, id, val);
            setEditing(null);
          }}
        />
      )}

      <LeadQuickView lead={quickLead} onClose={() => setQuickLead(null)} />
    </div>
  );
}
