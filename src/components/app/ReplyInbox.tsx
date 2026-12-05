import { useAuth } from "@/lib/auth";
import { browserKey, readPersonal, type BrowserScope } from "@/lib/browser-drafts";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Inbox, Loader2, Sparkles, Send, Check, X, Mail } from "lucide-react";
import { draftReplyAnswer } from "@/lib/field-ai.functions";
import { sendColdEmail } from "@/lib/mailgun.functions";
import { archiveLead } from "@/lib/crm.functions";
import { getReplyInboxStates, setReplyInboxState } from "@/lib/reply-inbox.functions";
import { getLatestReply } from "@/lib/gmail.functions";
import { isCleanEmail } from "@/lib/email-sanitize";
import { isHardStop } from "@/lib/send-pacing";
import { uniqueInboxLeads } from "@/lib/shared-inbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";

type L = {
  id: string;
  org_id?: string | null;
  business_name: string;
  status: string;
  email: string | null;
  city: string | null;
  state: string | null;
  last_contact_at?: string | null;
};

type Original = { subject: string; date: string; body: string } | null;
type Draft = {
  theirs: string;
  subject: string;
  body: string;
  original?: Original;
  loadingOriginal?: boolean;
  busy?: boolean;
  sending?: boolean;
  sent?: boolean;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type ReplyProps = { leads: L[]; orgId?: string | null; onOpen: (l: any) => void };
export function ReplyInbox(props: ReplyProps) {
  const { user } = useAuth();
  if (!user || !props.orgId) return null;
  const scope = { userId: user.id, orgId: props.orgId };
  return <ScopedReplyInbox key={browserKey("replies", scope)} {...props} storageScope={scope} />;
}
function ScopedReplyInbox({
  storageScope,
  leads,
  orgId,
  onOpen,
}: {
  storageScope: BrowserScope;
  leads: L[];
  orgId?: string | null;
  onOpen: (l: any) => void;
}) {
  const qc = useQueryClient();
  const draft = useServerFn(draftReplyAnswer);
  const send = useServerFn(sendColdEmail);
  const fetchStates = useServerFn(getReplyInboxStates);
  const saveState = useServerFn(setReplyInboxState);
  const archive = useServerFn(archiveLead);
  const fetchReply = useServerFn(getLatestReply);
  const [open, setOpen] = useState<string | null>(null);
  const [d, setD] = useState<Record<string, Draft>>({});
  const dRef = useRef(d);
  dRef.current = d;
  const [sel, setSel] = useState<Set<string>>(new Set());
  const {
    data: savedStates = {},
    isLoading: loadingStates,
    isError: statesError,
    refetch: reloadStates,
  } = useQuery({
    queryKey: ["reply-inbox-states", orgId],
    queryFn: () => fetchStates({ data: { org_id: orgId ?? "" } }),
    enabled: !!orgId,
  });
  const [pendingStates, setPendingStates] = useState<
    Record<string, "reply_handled" | "reply_unhandled" | "reply_ignored">
  >({});
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<{ label: string; done: number; total: number } | null>(null);
  const cancelRef = useRef(false);
  const active = useRef(true);
  const scope = useRef({ orgId, epoch: 0 });
  if (scope.current.orgId !== orgId) scope.current = { orgId, epoch: scope.current.epoch + 1 };
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      cancelRef.current = true;
    };
  }, []);
  useEffect(() => {
    setD((previous) => {
      const next = Object.fromEntries(
        Object.entries(previous).map(([id, value]) => [id, { ...value, busy: false }]),
      );
      dRef.current = next;
      return next;
    });
  }, [orgId]);

  const stateFor = (l: L) => pendingStates[l.id] ?? savedStates[l.id]?.action;
  const isHandled = (l: L) => stateFor(l) === "reply_handled";
  const { replies, unansweredSorted } = useMemo(() => {
    const st = (l: L) => pendingStates[l.id] ?? savedStates[l.id]?.action;
    const handled: L[] = [];
    const unanswered: L[] = [];
    for (const l of leads) {
      if (!orgId || l.org_id !== orgId) continue;
      if ((l.status !== "replied" && l.status !== "negotiating") || removed.has(l.id)) continue;
      const a = st(l);
      if (a === "reply_ignored") continue;
      (a === "reply_handled" ? handled : unanswered).push(l);
    }
    handled.sort(
      (a, b) => Date.parse(savedStates[b.id]?.at ?? "") - Date.parse(savedStates[a.id]?.at ?? ""),
    );
    unanswered.sort(
      (a, b) => +new Date(b.last_contact_at ?? 0) - +new Date(a.last_contact_at ?? 0),
    );
    return { replies: [...handled.slice(0, 30), ...unanswered], unansweredSorted: unanswered };
  }, [leads, pendingStates, savedStates, removed, orgId]);

  const get = (id: string): Draft => dRef.current[id] ?? { theirs: "", subject: "", body: "" };
  const set = (id: string, p: Partial<Draft>) =>
    setD((s) => {
      const next = { ...s, [id]: { ...(s[id] ?? { theirs: "", subject: "", body: "" }), ...p } };
      dRef.current = next;
      return next;
    });

  const loadOriginal = async (l: L): Promise<Original> => {
    const cur = get(l.id);
    if (cur.original !== undefined) return cur.original;
    if (!isCleanEmail(l.email)) {
      set(l.id, { original: null });
      return null;
    }
    set(l.id, { loadingOriginal: true });
    try {
      const r = await fetchReply({ data: { email: l.email! } });
      const o = r ? { subject: r.subject, date: r.date, body: r.body } : null;
      set(l.id, { original: o, loadingOriginal: false, theirs: get(l.id).theirs || o?.body || "" });
      return o;
    } catch {
      set(l.id, { original: null, loadingOriginal: false });
      return null;
    }
  };

  const toggleOpen = (l: L) => {
    const next = open === l.id ? null : l.id;
    setOpen(next);
    if (next) void loadOriginal(l);
  };

  const makeDraft = async (l: L) => {
    if (!orgId || l.org_id !== orgId || get(l.id).busy) return false;
    const requestedOrg = orgId;
    const epoch = scope.current.epoch;
    const before = { ...get(l.id) };
    set(l.id, { busy: true });
    try {
      const o = await loadOriginal(l);
      const personal = readPersonal(storageScope, l.id);
      const sourceMessage = get(l.id).theirs || o?.body || null;
      const r = await draft({
        data: {
          business_name: l.business_name,
          their_message: sourceMessage,
          personal,
          org_id: requestedOrg,
          lead_id: l.id,
          regenerate: !!before.body.trim(),
        },
      });
      if (!active.current || scope.current.epoch !== epoch) return false;
      const latest = get(l.id);
      if (
        latest.subject !== before.subject ||
        latest.body !== before.body ||
        (latest.theirs || null) !== sourceMessage
      ) {
        set(l.id, { busy: false });
        toast.info("Kept the reply you edited while the draft was running.");
        return false;
      }
      set(l.id, { subject: r.subject, body: r.body, busy: false });
      return true;
    } catch (e) {
      if (!active.current || scope.current.epoch !== epoch) return false;
      set(l.id, { busy: false });
      toast.error(`${l.business_name}: ${(e as Error).message}`);
      return false;
    }
  };

  // Sends one reply, waiting out the 5-minute pacing gap instead of failing.
  const sendOne = async (l: L, quiet = false) => {
    const x = get(l.id);
    if (
      !active.current ||
      loadingStates ||
      statesError ||
      !orgId ||
      l.org_id !== orgId ||
      !l.email ||
      !x.body.trim()
    )
      return false;
    set(l.id, { sending: true });
    try {
      for (;;) {
        try {
          if (!active.current) throw new Error("Cancelled");
          await send({
            data: {
              org_id: orgId,
              lead_id: l.id,
              to: l.email,
              subject: x.subject,
              body: x.body,
              force_resend: true,
            },
          });
          break;
        } catch (e) {
          const m = /next send available in (\d+)s/.exec((e as Error).message);
          if (!m || cancelRef.current) throw e;
          const secs = Number(m[1]) + 2;
          setBulk((b) =>
            b ? { ...b, label: `Waiting ${Math.ceil(secs / 60)} min between sends…` } : b,
          );
          for (let i = 0; i < secs && !cancelRef.current; i++) await sleep(1000);
          if (cancelRef.current) throw new Error("Cancelled");
        }
      }
      set(l.id, { sent: true });
      if (!quiet) toast.success(`Reply sent to ${l.business_name}`);
      return true;
    } catch (e) {
      if (isHardStop(e)) cancelRef.current = true;
      if ((e as Error).message !== "Cancelled")
        toast.error(`${l.business_name}: ${(e as Error).message}`);
      return false;
    } finally {
      set(l.id, { sending: false });
    }
  };

  const markHandled = async (l: L) => {
    const action = isHandled(l) ? "reply_unhandled" : "reply_handled";
    setPendingStates((s) => ({ ...s, [l.id]: action }));
    try {
      await saveState({ data: { lead_id: l.id, action } });
      await qc.invalidateQueries({ queryKey: ["reply-inbox-states", orgId] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPendingStates((s) => {
        const next = { ...s };
        delete next[l.id];
        return next;
      });
    }
  };

  const removeDead = async (l: L) => {
    setRemoved((s) => new Set(s).add(l.id));
    setSel((s) => {
      const n = new Set(s);
      n.delete(l.id);
      return n;
    });
    try {
      await archive({ data: { id: l.id } });
      toast.success(`${l.business_name} removed as a dead lead`);
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    } catch (e) {
      setRemoved((s) => {
        const n = new Set(s);
        n.delete(l.id);
        return n;
      });
      toast.error((e as Error).message);
    }
  };

  const selected = replies.filter((l) => sel.has(l.id) && !isHandled(l));
  const drafted = uniqueInboxLeads(
    selected.filter((l) => get(l.id).body.trim() && !get(l.id).sent && isCleanEmail(l.email)),
  );

  const bulkDraft = async () => {
    const targets = uniqueInboxLeads(selected);
    cancelRef.current = false;
    setBulk({ label: "Writing replies…", done: 0, total: targets.length });
    let n = 0;
    for (const l of targets) {
      if (cancelRef.current) break;
      if (!get(l.id).body.trim()) await makeDraft(l);
      setBulk((b) => (b ? { ...b, done: ++n } : b));
    }
    setBulk(null);
    toast.success("Drafts ready — open any store to review before sending");
  };

  const bulkSend = async () => {
    if (loadingStates || statesError) return;
    if (
      !confirm(
        `Send ${drafted.length} replies? They go out one at a time, 5 minutes apart, to protect your sending.`,
      )
    )
      return;
    cancelRef.current = false;
    setBulk({ label: "Sending…", done: 0, total: drafted.length });
    let n = 0;
    let ok = 0;
    for (const l of drafted) {
      if (cancelRef.current) break;
      setBulk((b) => (b ? { ...b, label: `Sending to ${l.business_name}…` } : b));
      if (await sendOne(l, true)) {
        ok++;
        await markHandled(l);
        setSel((previous) => {
          const next = new Set(previous);
          next.delete(l.id);
          return next;
        });
      }
      setBulk((b) => (b ? { ...b, done: ++n } : b));
    }
    setBulk(null);
    toast.success(`Sent ${ok} repl${ok === 1 ? "y" : "ies"}`);
  };

  const selectable = unansweredSorted;
  const allOn = selectable.length > 0 && selectable.every((l) => sel.has(l.id));

  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
      <div className="mb-3 flex items-center gap-2">
        <Inbox className="h-4 w-4 text-emerald" />
        <h2 className="font-display text-sm font-semibold">Replies to answer</h2>
        <span className="ml-auto text-xs text-muted-foreground">
          {loadingStates ? "…" : unansweredSorted.length}
        </span>
      </div>

      <p className="mb-3 text-xs text-muted-foreground">
        One reply per inbox in a batch. Unsent selections stay selected if sending stops.
      </p>

      {selectable.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Checkbox
              checked={allOn}
              onCheckedChange={() =>
                setSel(allOn ? new Set() : new Set(selectable.map((l) => l.id)))
              }
            />
            Select all
          </label>
          {bulk ? (
            <>
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> {bulk.label} {bulk.done}/
                {bulk.total}
              </span>
              <Button size="sm" variant="ghost" onClick={() => (cancelRef.current = true)}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="outline" disabled={!selected.length} onClick={bulkDraft}>
                <Sparkles className="h-3.5 w-3.5" /> Draft replies
                {selected.length ? ` (${selected.length})` : ""}
              </Button>
              <Button
                size="sm"
                disabled={!drafted.length || !orgId || loadingStates || statesError}
                onClick={bulkSend}
              >
                <Send className="h-3.5 w-3.5" /> Send drafted
                {drafted.length ? ` (${drafted.length})` : ""}
              </Button>
            </>
          )}
        </div>
      )}

      {statesError ? (
        <div role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm">
          <p>Couldn’t verify answered and ignored replies. Sending is paused until this loads.</p>
          <button
            type="button"
            onClick={() => void reloadStates()}
            className="mt-2 text-emerald underline"
          >
            Try again
          </button>
        </div>
      ) : loadingStates ? (
        <p className="py-4 text-center text-sm text-muted-foreground">Loading replies…</p>
      ) : replies.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">
          No replies waiting. Nice and clear.
        </p>
      ) : (
        <ul className="space-y-2">
          {replies.map((l) => {
            const x = d[l.id] ?? { theirs: "", subject: "", body: "" };
            const done = isHandled(l);
            const canSend = !!orgId && !statesError && !loadingStates && isCleanEmail(l.email);
            return (
              <li
                key={l.id}
                className={`rounded-xl border p-3 ${done ? "border-emerald/50 bg-emerald/10" : "border-border"}`}
              >
                <div className="flex items-center gap-2">
                  <Checkbox
                    checked={sel.has(l.id)}
                    disabled={done}
                    onCheckedChange={() =>
                      setSel((s) => {
                        const n = new Set(s);
                        if (n.has(l.id)) n.delete(l.id);
                        else n.add(l.id);
                        return n;
                      })
                    }
                  />
                  <button onClick={() => onOpen(l)} className="min-w-0 flex-1 text-left">
                    <div className="truncate text-sm font-medium">{l.business_name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {done
                        ? "Marked answered"
                        : x.sent
                          ? "Reply sent"
                          : x.body
                            ? "Draft ready"
                            : l.status === "negotiating"
                              ? "Talking terms"
                              : "Replied"}{" "}
                      · {[l.city, l.state].filter(Boolean).join(", ")}
                    </div>
                  </button>
                  <Button size="sm" variant="outline" onClick={() => toggleOpen(l)}>
                    <Mail className="h-3.5 w-3.5" /> Answer
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title={done ? "Unmark answered" : "Mark answered"}
                    disabled={!!pendingStates[l.id]}
                    onClick={() => markHandled(l)}
                    className={
                      done
                        ? "bg-emerald text-primary-foreground hover:bg-emerald disabled:opacity-100"
                        : ""
                    }
                  >
                    <Check className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Dead lead — remove"
                    onClick={() => removeDead(l)}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
                {open === l.id && (
                  <div className="mt-3 space-y-2">
                    <div className="rounded-lg bg-muted/40 p-3 text-sm">
                      <div className="mb-1 text-xs font-medium text-muted-foreground">
                        Their email
                      </div>
                      {x.loadingOriginal ? (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading from Gmail…
                        </div>
                      ) : x.original ? (
                        <>
                          <div className="text-xs text-muted-foreground">
                            {x.original.subject} · {x.original.date}
                          </div>
                          <p className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap">
                            {x.original.body}
                          </p>
                        </>
                      ) : (
                        <div className="text-xs text-muted-foreground">
                          Couldn't find their email in your connected Gmail inboxes. Paste it below
                          if you have it.
                        </div>
                      )}
                    </div>
                    {!x.original && (
                      <Textarea
                        rows={3}
                        placeholder="Paste what they wrote (optional)"
                        value={x.theirs}
                        onChange={(e) => set(l.id, { theirs: e.target.value })}
                      />
                    )}
                    <Button size="sm" onClick={() => makeDraft(l)} disabled={x.busy}>
                      {x.busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}{" "}
                      {x.body ? "Redraft" : "Draft answer"}
                    </Button>
                    {x.body && (
                      <>
                        <Input
                          aria-label={`Reply subject for ${l.business_name}`}
                          value={x.subject}
                          onChange={(e) => set(l.id, { subject: e.target.value })}
                        />
                        <Textarea
                          aria-label={`Reply message for ${l.business_name}`}
                          rows={6}
                          value={x.body}
                          onChange={(e) => set(l.id, { body: e.target.value })}
                        />
                        <Button
                          size="sm"
                          onClick={async () => {
                            if (await sendOne(l)) {
                              await markHandled(l);
                              setOpen(null);
                            }
                          }}
                          disabled={!canSend || x.sending || x.sent}
                          title={canSend ? "" : "This store has no usable email"}
                        >
                          {x.sending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Send className="h-3.5 w-3.5" />
                          )}{" "}
                          {x.sent ? "Sent" : "Send"}
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
