import { useAuth } from "@/lib/auth";
import { browserKey, readPersonal, type BrowserScope } from "@/lib/browser-drafts";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Gift, Loader2, Sparkles, Send, X } from "lucide-react";
import { draftReferralAsk } from "@/lib/field-ai.functions";
import { sendColdEmail } from "@/lib/mailgun.functions";
import { isCleanEmail } from "@/lib/email-sanitize";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type L = {
  id: string;
  org_id?: string | null;
  business_name: string;
  status: string;
  email: string | null;
  city: string | null;
  buyer_name?: string | null;
  owner_name?: string | null;
};
type Draft = { subject: string; body: string; busy?: boolean; sending?: boolean };
const empty = { subject: "", body: "" };
const KEY = "greenreach.referral.done";

type Props = { leads: L[]; orgId?: string | null };
export function ReferralAsk(props: Props) {
  const { user } = useAuth();
  if (!user || !props.orgId) return null;
  const scope = { userId: user.id, orgId: props.orgId };
  return <ScopedReferralAsk key={browserKey("referral", scope)} {...props} scope={scope} />;
}
function ScopedReferralAsk({ leads, orgId, scope: storageScope }: Props & { scope: BrowserScope }) {
  const storageKey = browserKey(KEY, storageScope);
  const draft = useServerFn(draftReferralAsk);
  const send = useServerFn(sendColdEmail);
  const [done, setDone] = useState<Record<string, true>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const draftsRef = useRef(drafts);
  const tickets = useRef<Record<string, number>>({});
  const active = useRef(true);
  const scope = useRef({ orgId, epoch: 0 });
  if (scope.current.orgId !== orgId) scope.current = { orgId, epoch: scope.current.epoch + 1 };
  useEffect(() => {
    active.current = true;
    try {
      setDone(JSON.parse(localStorage.getItem(storageKey) ?? "{}"));
    } catch {
      /* best effort */
    }
    return () => {
      active.current = false;
    };
  }, [storageKey]);
  const update = (id: string, patch: Partial<Draft>) => {
    const next = { ...draftsRef.current, [id]: { ...(draftsRef.current[id] ?? empty), ...patch } };
    draftsRef.current = next;
    setDrafts(next);
  };
  useEffect(() => {
    const next = Object.fromEntries(
      Object.entries(draftsRef.current).map(([id, value]) => [id, { ...value, busy: false }]),
    );
    draftsRef.current = next;
    setDrafts(next);
  }, [orgId]);
  const close = (id: string) => {
    tickets.current[id] = (tickets.current[id] ?? 0) + 1;
    update(id, { busy: false });
    setOpen(null);
  };
  const mark = (id: string, hide = true) => {
    setDone((previous) => {
      const next = { ...previous, [id]: true as const };
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        /* best effort */
      }
      return next;
    });
    if (hide) close(id);
  };
  const list = useMemo(
    () =>
      leads
        .filter(
          (l) =>
            !!orgId &&
            l.org_id === orgId &&
            l.status === "customer" &&
            !done[l.id] &&
            isCleanEmail(l.email),
        )
        .slice(0, 5),
    [leads, done, orgId],
  );

  const makeDraft = async (l: L, regenerate = false) => {
    if (!orgId || l.org_id !== orgId) return;
    setOpen(l.id);
    const before = { ...(draftsRef.current[l.id] ?? empty) };
    if (before.busy || (before.body && !regenerate)) return;
    const ticket = (tickets.current[l.id] = (tickets.current[l.id] ?? 0) + 1);
    const epoch = scope.current.epoch;
    update(l.id, { busy: true });
    try {
      const personal = readPersonal(storageScope, l.id);
      const r = await draft({
        data: {
          business_name: l.business_name,
          city: l.city,
          contact: l.buyer_name || l.owner_name || null,
          personal,
          org_id: orgId,
          lead_id: l.id,
          regenerate,
        },
      });
      if (!active.current || scope.current.epoch !== epoch || tickets.current[l.id] !== ticket)
        return;
      const latest = draftsRef.current[l.id] ?? empty;
      if (latest.subject !== before.subject || latest.body !== before.body) {
        update(l.id, { busy: false });
        toast.info("Kept the referral draft you edited while generation was running.");
        return;
      }
      update(l.id, { ...r, busy: false });
    } catch (e) {
      if (!active.current || scope.current.epoch !== epoch || tickets.current[l.id] !== ticket)
        return;
      update(l.id, { busy: false });
      toast.error((e as Error).message);
    }
  };

  const sendIt = async (l: L) => {
    const epoch = scope.current.epoch;
    const d = draftsRef.current[l.id] ?? empty;
    if (
      !orgId ||
      l.org_id !== orgId ||
      open !== l.id ||
      !isCleanEmail(l.email) ||
      !d.subject.trim() ||
      !d.body.trim() ||
      d.busy ||
      d.sending
    )
      return;
    update(l.id, { sending: true });
    try {
      await send({
        data: {
          org_id: orgId,
          lead_id: l.id,
          to: l.email!,
          subject: d.subject,
          body: d.body,
          force_resend: true,
        },
      });
      if (!active.current) return;
      toast.success(`Referral ask sent to ${l.business_name}`);
      mark(l.id, scope.current.epoch === epoch);
    } catch (e) {
      if (active.current) toast.error((e as Error).message);
    } finally {
      if (active.current) update(l.id, { sending: false });
    }
  };

  if (!list.length) return null;
  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
      <div className="mb-3 flex items-center gap-2">
        <Gift className="h-4 w-4 text-emerald" />
        <h2 className="font-display text-sm font-semibold">Ask your customers for referrals</h2>
      </div>
      <ul className="space-y-2">
        {list.map((l) => {
          const d = drafts[l.id] ?? empty;
          return (
            <li key={l.id} className="rounded-xl border border-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{l.business_name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    Customer · {l.city ?? ""}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={d.busy || d.sending}
                  onClick={() => void makeDraft(l)}
                >
                  <Sparkles className="h-3.5 w-3.5" />{" "}
                  {d.body ? "Review referral" : "Ask for intros"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  title="Skip"
                  disabled={d.sending}
                  onClick={() => mark(l.id)}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
              {open === l.id && (
                <div className="mt-3 space-y-2">
                  {d.busy && (
                    <p
                      role="status"
                      className="flex items-center gap-2 text-xs text-muted-foreground"
                    >
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Writing…
                    </p>
                  )}
                  {d.body && (
                    <>
                      <Input
                        aria-label={`Referral subject for ${l.business_name}`}
                        value={d.subject}
                        onChange={(e) => update(l.id, { subject: e.target.value })}
                        disabled={d.sending}
                      />
                      <Textarea
                        aria-label={`Referral message for ${l.business_name}`}
                        rows={6}
                        value={d.body}
                        onChange={(e) => update(l.id, { body: e.target.value })}
                        disabled={d.sending}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          onClick={() => void sendIt(l)}
                          disabled={d.sending || d.busy || !d.subject.trim() || !d.body.trim()}
                        >
                          {d.sending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Send className="h-3.5 w-3.5" />
                          )}{" "}
                          Send
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={d.busy || d.sending}
                          onClick={() => void makeDraft(l, true)}
                        >
                          Regenerate
                        </Button>
                      </div>
                    </>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={d.sending}
                    onClick={() => close(l.id)}
                  >
                    Close
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
