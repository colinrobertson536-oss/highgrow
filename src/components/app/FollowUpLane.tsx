import { useAuth } from "@/lib/auth";
import {
  browserKey,
  readPersonal,
  BROWSER_DRAFTS_EVENT,
  type BrowserScope,
} from "@/lib/browser-drafts";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Send, Sparkles, X, Clock } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { draftFollowUp } from "@/lib/followup-draft.functions";
import { sendColdEmail } from "@/lib/mailgun.functions";
import { isCleanEmail } from "@/lib/email-sanitize";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { readJSON, writeJSON } from "@/lib/local-store";
import { isRateLimited, isHardStop, pacingWaitSec } from "@/lib/send-pacing";
import { inboxKey, uniqueInboxLeads } from "@/lib/shared-inbox";
import { draftFingerprint, isDraftReviewed } from "@/lib/draft-review";

type L = {
  id: string;
  org_id?: string | null;
  business_name: string;
  owner_name: string | null;
  city: string | null;
  email: string | null;
  status: string;
  last_contact_at: string | null;
  priority?: string | null;
  rating?: number | null;
  review_count?: number | null;
  phone?: string | null;
  next_follow_up?: string | null;
};

const GENERIC = /^(info|contact|hello|sales|support|admin|office|team|shop|store)@/i;
// Heuristic likelihood a follow-up gets a reply (0-100).
function replyScore(l: L): number {
  const days = Math.floor((Date.now() - +new Date(l.last_contact_at!)) / 86_400_000);
  let s = 40;
  if (days <= 10) s += 20;
  else if (days <= 21) s += 10;
  else s -= Math.min(25, (days - 21) / 2);
  if (l.owner_name) s += 12;
  if (l.email && !GENERIC.test(l.email.trim())) s += 12;
  else s -= 5;
  if (l.priority === "high") s += 8;
  else if (l.priority === "low") s -= 5;
  if (l.phone) s += 3;
  if ((l.review_count ?? 0) > 0 && (l.review_count ?? 0) < 150) s += 5;
  if ((l.rating ?? 0) >= 4.5) s += 3;
  return Math.max(1, Math.min(99, Math.round(s)));
}

const DAYS = 4;
const SKIP_KEY = "greenreach.followup.skipped";

const DRAFTS_KEY = "greenreach.followup.drafts";
const MAX_BULK = 10;
type Draft = { subject: string; body: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type DraftJob = { done: number; total: number } | null;
type Props<T extends L> = {
  leads: T[];
  orgId: string | null | undefined;
  onOpenLead?: (lead: T) => void;
};
export function FollowUpLane<T extends L>(props: Props<T>) {
  const { user } = useAuth();
  if (!user || !props.orgId) return null;
  const scope = { userId: user.id, orgId: props.orgId };
  return <ScopedFollowUpLane key={browserKey("followup", scope)} {...props} scope={scope} />;
}
function ScopedFollowUpLane<T extends L>({
  scope,
  leads,
  orgId,
  onOpenLead,
}: {
  scope: BrowserScope;
  leads: T[];
  orgId: string | null | undefined;
  onOpenLead?: (lead: T) => void;
}) {
  const loadSkipped = () => readJSON<Record<string, string>>(browserKey(SKIP_KEY, scope), {});
  const loadDrafts = () => readJSON<Record<string, Draft>>(browserKey(DRAFTS_KEY, scope), {});
  const persistDrafts = (drafts: Record<string, Draft>) =>
    writeJSON(browserKey(DRAFTS_KEY, scope), drafts);
  const active = useRef(true);
  const draftCancel = useRef(false);
  const qc = useQueryClient();
  const draft = useServerFn(draftFollowUp);
  const send = useServerFn(sendColdEmail);
  const [skipped, setSkipped] = useState(loadSkipped);
  const [open, setOpen] = useState<string | null>(null);
  const [drafts, setDraftsRaw] =
    useState<Record<string, { subject: string; body: string }>>(loadDrafts);
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  // Every edit is persisted, so a customized follow-up never changes until it's sent.
  const setDrafts = (
    fn: (
      p: Record<string, { subject: string; body: string }>,
    ) => Record<string, { subject: string; body: string }>,
  ) => {
    const next = fn(draftsRef.current);
    persistDrafts(next);
    draftsRef.current = next;
    setDraftsRaw(next);
  };
  const [busy, setBusy] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [reviewed, setReviewed] = useState<Record<string, string>>({});
  const [bulk, setBulk] = useState<{ done: number; total: number; waitUntil?: number } | null>(
    null,
  );
  const [drafting, setDrafting] = useState<DraftJob>(null);
  const cancelRef = useRef(false);
  useEffect(() => {
    active.current = true;
    const reload = () => {
      const next = readJSON<Record<string, Draft>>(browserKey(DRAFTS_KEY, scope), {});
      draftsRef.current = next;
      setDraftsRaw(next);
      setSkipped(readJSON<Record<string, string>>(browserKey(SKIP_KEY, scope), {}));
    };
    window.addEventListener(BROWSER_DRAFTS_EVENT, reload);
    return () => {
      active.current = false;
      cancelRef.current = true;
      draftCancel.current = true;
      window.removeEventListener(BROWSER_DRAFTS_EVENT, reload);
    };
    // Scoped parent key remounts this effect on every user/workspace change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const lastClicked = useRef<string | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!bulk?.waitUntil) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [bulk?.waitUntil]);

  const stale = useMemo(() => {
    const cutoff = Date.now() - DAYS * 86_400_000;
    return (
      leads
        .filter((l) => !!orgId && l.org_id === orgId)
        .filter(
          (l) =>
            l.status === "contacted" && l.last_contact_at && +new Date(l.last_contact_at) < cutoff,
        )
        .filter((l) => !l.next_follow_up || Date.parse(l.next_follow_up) <= Date.now())
        .filter((l) => isCleanEmail(l.email))
        // skipped until they're contacted again
        .filter((l) => skipped[l.id] !== l.last_contact_at)
        .map((l) => ({ ...l, score: replyScore(l) }))
        .sort((a, b) => b.score - a.score)
    );
  }, [leads, skipped, orgId]);

  const daysOf = (l: L) => Math.floor((Date.now() - +new Date(l.last_contact_at!)) / 86_400_000);

  async function makeDraft(l: L) {
    setOpen(l.id);
    if (drafts[l.id]) return;
    setBusy(l.id);
    try {
      const personal = readPersonal(scope, l.id);
      const d = await draft({
        data: {
          business_name: l.business_name,
          owner_name: l.owner_name,
          city: l.city,
          days_silent: daysOf(l),
          personal,
          org_id: l.org_id ?? null,
          lead_id: l.id,
        },
      });
      if (active.current) setDrafts((p) => (p[l.id] ? p : { ...p, [l.id]: d }));
    } catch (e) {
      toast.error((e as Error).message);
      setOpen(null);
    } finally {
      setBusy(null);
    }
  }

  function markSent(l: L) {
    setReviewed((previous) => {
      const next = { ...previous };
      delete next[l.id];
      return next;
    });
    setDrafts((p) => {
      const n = { ...p };
      delete n[l.id];
      return n;
    });
    // Hide immediately until the store is contacted again (the send stamps a new contact time).
    const next = { ...loadSkipped(), [l.id]: l.last_contact_at! };
    setSkipped(next);
    writeJSON(browserKey(SKIP_KEY, scope), next);
    setSel((s) => {
      const n = new Set(s);
      n.delete(l.id);
      return n;
    });
  }

  async function sendDraft(l: L) {
    const d = drafts[l.id];
    if (!active.current || !orgId || l.org_id !== orgId) {
      toast.error("No matching workspace selected — refresh and try again.");
      return;
    }
    if (!d || !d.subject.trim() || !d.body.trim()) {
      toast.error("Add a subject and message first.");
      return;
    }
    setBusy(l.id);
    try {
      await send({
        data: {
          org_id: orgId,
          lead_id: l.id,
          to: l.email!.trim(),
          subject: d.subject.trim(),
          body: d.body,
          force_resend: true,
        },
      });
      toast.success(`Follow-up sent to ${l.business_name}`);
      setOpen(null);
      markSent(l);
      qc.invalidateQueries({ queryKey: ["leads"] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function toggle(id: string, shift = false) {
    const anchor = lastClicked.current;
    lastClicked.current = id;
    if (shift && anchor && anchor !== id) {
      const ids = stale.slice(0, 50).map((l) => l.id);
      const a = ids.indexOf(anchor),
        b = ids.indexOf(id);
      if (a >= 0 && b >= 0) {
        const range = ids.slice(Math.min(a, b), Math.max(a, b) + 1);
        setSel((s) => {
          const candidates = [
            ...stale.filter((lead) => s.has(lead.id)),
            ...stale.filter((lead) => range.includes(lead.id)),
          ];
          return new Set(
            uniqueInboxLeads(candidates)
              .slice(0, MAX_BULK)
              .map((lead) => lead.id),
          );
        });
        return;
      }
    }
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else if (
        stale.some(
          (lead) =>
            s.has(lead.id) &&
            inboxKey(lead.email, lead.org_id) ===
              inboxKey(stale.find((lead) => lead.id === id)?.email, orgId),
        )
      ) {
        toast.info("That inbox is already selected through another lead.");
        return s;
      } else if (n.size >= MAX_BULK) {
        toast.message(`Up to ${MAX_BULK} at a time.`);
        return s;
      } else n.add(id);
      return n;
    });
  }

  function draftAll() {
    if (drafting) return;
    const pool = sel.size > 0 ? stale.filter((l) => sel.has(l.id)) : stale.slice(0, MAX_BULK);
    const targets = uniqueInboxLeads(pool)
      .filter((l) => !loadDrafts()[l.id])
      .slice(0, MAX_BULK);
    if (targets.length === 0) {
      toast.message("Everyone already has a draft — tap Edit nudge to change one.");
      return;
    }
    void runDraftJob(targets);
  }

  async function runDraftJob(targets: L[]) {
    draftCancel.current = false;
    setDrafting({ done: 0, total: targets.length });
    let made = 0;
    for (const [index, l] of targets.entries()) {
      if (!active.current || draftCancel.current) break;
      if (loadDrafts()[l.id]) continue;
      try {
        const result = await draft({
          data: {
            business_name: l.business_name,
            owner_name: l.owner_name,
            city: l.city,
            days_silent: daysOf(l),
            personal: readPersonal(scope, l.id),
            org_id: orgId,
            lead_id: l.id,
          },
        });
        if (!active.current || draftCancel.current) break;
        setDrafts((p) => (p[l.id] ? p : { ...p, [l.id]: result }));
        made++;
      } catch (error) {
        if (active.current) toast.error(`${l.business_name}: ${(error as Error).message}`);
        break;
      }
      if (active.current) setDrafting({ done: index + 1, total: targets.length });
    }
    if (active.current) {
      setDrafting(null);
      toast.success(`${made} nudges drafted — review them, then send.`);
    }
  }

  async function sendBulk() {
    if (!orgId) return;
    const selectedLeads = stale.filter((l) => sel.has(l.id));
    const targets = uniqueInboxLeads(selectedLeads).slice(0, MAX_BULK);
    if (!targets.length) return;
    if (targets.some((l) => !isDraftReviewed(loadDrafts()[l.id], reviewed[l.id]))) {
      toast.info(
        "Open and approve every selected draft before sending. Missing drafts must be generated separately.",
      );
      return;
    }
    if (targets.length < selectedLeads.length)
      toast.info("Shared inboxes skipped — one follow-up per inbox.");
    cancelRef.current = false;
    setBulk({ done: 0, total: targets.length });
    let sent = 0;
    for (const l of targets) {
      if (cancelRef.current) break;
      const d = loadDrafts()[l.id];
      if (!isDraftReviewed(d, reviewed[l.id])) {
        toast.info(`${l.business_name}: draft changed — review it again before sending.`);
        continue;
      }
      // Retry through the send guard's pacing gap instead of failing.
      for (let attempt = 0; attempt < 20 && !cancelRef.current; attempt++) {
        if (!isDraftReviewed(loadDrafts()[l.id], reviewed[l.id])) {
          toast.info(`${l.business_name}: draft changed — review it again before sending.`);
          break;
        }
        try {
          await send({
            data: {
              org_id: orgId,
              lead_id: l.id,
              to: l.email!.trim(),
              subject: d.subject.trim(),
              body: d.body,
              force_resend: true,
            },
          });
          sent++;
          markSent(l);
          setBulk((b) => b && { ...b, done: b.done + 1, waitUntil: undefined });
          break;
        } catch (e) {
          const wait = pacingWaitSec(e);
          if (wait == null) {
            // Same stop rules as the main Outreach batch.
            toast.error(
              isRateLimited(e)
                ? "Rate limit hit — stopping the follow-up batch. The rest stay selected for later."
                : `${l.business_name}: ${(e as Error).message}`,
            );
            if (isHardStop(e)) cancelRef.current = true;
            break;
          }
          const until = Date.now() + (wait + 2) * 1000;
          setBulk((b) => b && { ...b, waitUntil: until });
          while (Date.now() < until && !cancelRef.current) await sleep(1000);
        }
      }
    }
    setBulk(null);
    qc.invalidateQueries({ queryKey: ["leads"] });
    toast.success(
      `${sent} follow-up${sent === 1 ? "" : "s"} sent${cancelRef.current ? " (stopped)" : ""}.`,
    );
  }

  function skip(l: L) {
    const next = { ...skipped, [l.id]: l.last_contact_at! };
    setSkipped(next);
    writeJSON(browserKey(SKIP_KEY, scope), next);
  }

  if (stale.length === 0)
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
        No one needs a follow-up right now.
      </div>
    );

  return (
    <div className="rounded-2xl border border-gold/40 bg-card p-4 shadow-card">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Clock className="h-4 w-4 text-gold" />
        <h3 className="font-display text-sm font-semibold">Needs follow-up</h3>
        <span className="text-xs text-muted-foreground">
          {stale.length} contacted {DAYS}+ days ago. Ranked by follow-up priority, not predicted
          replies.
        </span>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        {bulk ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>
              Sending {bulk.done}/{bulk.total}
              {bulk.waitUntil
                ? ` — next in ${Math.max(0, Math.ceil((bulk.waitUntil - Date.now()) / 1000))}s`
                : ""}
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                cancelRef.current = true;
              }}
            >
              Cancel
            </Button>
          </>
        ) : drafting ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>
              Drafting {drafting.done}/{drafting.total}… Completed drafts are saved; leaving this
              page stops the rest.
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                draftCancel.current = true;
              }}
            >
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                setSel(
                  new Set(
                    uniqueInboxLeads(stale)
                      .slice(0, MAX_BULK)
                      .map((l) => l.id),
                  ),
                )
              }
            >
              Select top {MAX_BULK}
            </Button>
            {sel.size > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>
                Clear
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={draftAll}>
              <Sparkles className="h-3.5 w-3.5" /> Draft nudges
              {sel.size > 0 ? ` (${sel.size})` : ""}
            </Button>
            <Button
              size="sm"
              className="ml-auto"
              disabled={sel.size === 0 || !orgId}
              onClick={sendBulk}
            >
              <Send className="h-3.5 w-3.5" /> Send reviewed follow-ups
            </Button>
          </>
        )}
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        Draft, review, then approve each message for bulk sending. Editing a draft requires approval
        again. Future follow-ups stay out until due.
      </p>
      <ul className="max-h-[420px] divide-y divide-border overflow-y-auto">
        {stale.slice(0, 50).map((l) => (
          <li key={l.id} className="py-2">
            <div className="flex flex-wrap items-center gap-2">
              <Checkbox
                checked={sel.has(l.id)}
                disabled={!!bulk}
                onClick={(e) => {
                  e.preventDefault();
                  toggle(l.id, e.shiftKey);
                }}
                aria-label={`Select ${l.business_name}`}
              />
              <div className="min-w-0 flex-1">
                {onOpenLead ? (
                  <button
                    type="button"
                    className="block max-w-full truncate text-left text-sm font-medium hover:text-primary hover:underline"
                    onClick={() => onOpenLead(l)}
                  >
                    {l.business_name}
                  </button>
                ) : (
                  <div className="truncate text-sm font-medium">{l.business_name}</div>
                )}
                <div className="truncate text-xs text-muted-foreground">
                  {l.email} · {daysOf(l)} days quiet
                </div>
              </div>
              <span
                className={
                  "rounded-full px-2 py-0.5 text-xs font-medium " +
                  (l.score >= 70
                    ? "bg-emerald/15 text-emerald"
                    : l.score >= 50
                      ? "bg-gold/15 text-gold"
                      : "bg-muted text-muted-foreground")
                }
                title="Follow-up priority from recency, contact details and lead fields. Not a probability of reply or stocking interest."
              >
                Priority {l.score}
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => makeDraft(l)}
                disabled={busy === l.id}
              >
                {busy === l.id && !drafts[l.id] ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {drafts[l.id] ? "Edit nudge" : "Draft nudge"}
              </Button>
              <Button size="icon" variant="ghost" onClick={() => skip(l)} title="Skip">
                <X className="h-4 w-4" />
              </Button>
            </div>
            {open === l.id && drafts[l.id] && (
              <div className="mt-2 space-y-2 rounded-lg bg-muted/40 p-3">
                <Input
                  aria-label={`Follow-up subject for ${l.business_name}`}
                  value={drafts[l.id].subject}
                  onChange={(e) =>
                    setDrafts((p) => ({ ...p, [l.id]: { ...p[l.id], subject: e.target.value } }))
                  }
                />
                <Textarea
                  aria-label={`Follow-up message for ${l.business_name}`}
                  rows={6}
                  value={drafts[l.id].body}
                  onChange={(e) =>
                    setDrafts((p) => ({ ...p, [l.id]: { ...p[l.id], body: e.target.value } }))
                  }
                />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>
                    Close
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={
                      !draftFingerprint(drafts[l.id]) ||
                      !!bulk ||
                      isDraftReviewed(drafts[l.id], reviewed[l.id])
                    }
                    onClick={() => {
                      const fingerprint = draftFingerprint(drafts[l.id]);
                      if (fingerprint)
                        setReviewed((previous) => ({ ...previous, [l.id]: fingerprint }));
                    }}
                  >
                    {isDraftReviewed(drafts[l.id], reviewed[l.id])
                      ? "Approved for bulk"
                      : "Approve for bulk"}
                  </Button>
                  <Button size="sm" onClick={() => sendDraft(l)} disabled={busy === l.id || !!bulk}>
                    {busy === l.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Send follow-up
                  </Button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
