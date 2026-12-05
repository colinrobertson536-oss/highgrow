import { useAuth } from "@/lib/auth";
import {
  browserKey,
  readPersonal,
  BROWSER_DRAFTS_EVENT,
  type BrowserScope,
} from "@/lib/browser-drafts";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { RotateCcw, Sparkles, Loader2, Copy, Check, Waves } from "lucide-react";
import { draftFollowUp } from "@/lib/followup-draft.functions";
import { Button } from "@/components/ui/button";
import { readJSON, writeJSON } from "@/lib/local-store";
import { saveOverride, readOverrides, EMAIL_OK } from "@/lib/outreach-shared";

type L = {
  id: string;
  org_id?: string | null;
  business_name: string;
  status: string;
  owner_name: string | null;
  buyer_name: string | null;
  city: string | null;
  state: string | null;
  email?: string | null;
  last_contact_at?: string | null;
};
type Draft = { subject: string; body: string };

const DAY = 86400000;
const WAVE_MAX = 10;
const DRAFTS_KEY = "greenreach.winback.drafts";

// Stores that went cold: marked lost, or contacted 45+ days ago with no reply.
type Props<T extends L> = { leads: T[]; orgId?: string | null; onOpen: (l: T) => void };
export function WinBackLane<T extends L>(props: Props<T>) {
  const { user } = useAuth();
  if (!user || !props.orgId) return null;
  const scope = { userId: user.id, orgId: props.orgId };
  return <ScopedWinBackLane key={browserKey("winback", scope)} {...props} scope={scope} />;
}
function ScopedWinBackLane<T extends L>({
  leads,
  onOpen,
  scope,
}: Props<T> & { scope: BrowserScope }) {
  const active = useRef(true);
  const storageKey = browserKey(DRAFTS_KEY, scope);
  const draft = useServerFn(draftFollowUp);
  const [drafts, setDrafts] = useState<Record<string, Draft | "loading">>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [wave, setWave] = useState<{ done: number; total: number } | null>(null);
  const [cancel, setCancel] = useState(false);
  const waveCancel = useRef(false);

  useEffect(() => {
    active.current = true;
    const reload = () => setDrafts(readJSON<Record<string, Draft>>(storageKey, {}));
    reload();
    window.addEventListener(BROWSER_DRAFTS_EVENT, reload);
    return () => {
      active.current = false;
      waveCancel.current = true;
      window.removeEventListener(BROWSER_DRAFTS_EVENT, reload);
    };
  }, [storageKey]);

  const allCold = useMemo(
    () =>
      leads
        .filter((l) => l.org_id === scope.orgId)
        .map((l) => {
          const days = l.last_contact_at
            ? Math.floor((Date.now() - +new Date(l.last_contact_at)) / DAY)
            : null;
          const isCold =
            l.status === "closed_lost" || (l.status === "contacted" && days != null && days >= 45);
          return { l, days, isCold };
        })
        .filter((x) => x.isCold)
        .sort((a, b) => (b.days ?? 999) - (a.days ?? 999)),
    [leads, scope.orgId],
  );
  const cold = allCold.slice(0, 5);
  // Wave targets: silent stores with a real email (lost stores stay out of Outreach), coldest first.
  const waveTargets = useMemo(
    () =>
      allCold
        .filter((x) => x.l.status === "contacted" && x.l.email && EMAIL_OK.test(x.l.email))
        .slice(0, WAVE_MAX),
    [allCold],
  );

  const persist = (next: Record<string, Draft | "loading">) => {
    const clean: Record<string, Draft> = {};
    for (const [k, v] of Object.entries(next)) if (v !== "loading") clean[k] = v;
    writeJSON(storageKey, clean);
  };

  const fetchDraft = (l: L, days: number | null) =>
    draft({
      data: {
        business_name: l.business_name,
        owner_name: l.buyer_name ?? l.owner_name,
        city: l.city,
        days_silent: days ?? 60,
        personal: readPersonal(scope, l.id),
        org_id: l.org_id ?? null,
        lead_id: l.id,
      },
    });

  const getDraft = async (l: L, days: number | null) => {
    if (drafts[l.id]) {
      setDrafts((d) => {
        const n = { ...d };
        delete n[l.id];
        persist(n);
        return n;
      });
      return;
    }
    setDrafts((d) => ({ ...d, [l.id]: "loading" }));
    try {
      const r = await fetchDraft(l, days);
      if (!active.current || waveCancel.current) return;
      setDrafts((d) => {
        const n = { ...d, [l.id]: r };
        persist(n);
        return n;
      });
    } catch (e) {
      setDrafts((d) => {
        const n = { ...d };
        delete n[l.id];
        return n;
      });
      toast.error((e as Error).message);
    }
  };

  const runWave = async () => {
    const overrides = readOverrides(scope);
    // Never overwrite an email you've already customized in Outreach.
    const todo = waveTargets.filter((x) => !overrides[x.l.id]);
    if (todo.length === 0) {
      toast.info("Your coldest stores already have drafted emails waiting in Outreach.");
      return;
    }
    setCancel(false);
    waveCancel.current = false;
    let stopped = false;
    setWave({ done: 0, total: todo.length });
    let done = 0;
    for (const { l, days } of todo) {
      if (!active.current || waveCancel.current) {
        stopped = true;
        break;
      }
      try {
        const r = await fetchDraft(l, days);
        if (!active.current || waveCancel.current) {
          stopped = true;
          break;
        }
        if (!readOverrides(scope)[l.id]) saveOverride(scope, l.id, r);
        setDrafts((d) => {
          const n = { ...d, [l.id]: r };
          persist(n);
          return n;
        });
        done++;
        setWave({ done, total: todo.length });
      } catch (e) {
        toast.error(`Stopped: ${(e as Error).message}`);
        stopped = true;
        break;
      }
    }
    waveCancel.current = false;
    setWave(null);
    if (done > 0)
      toast.success(
        `${done} win-back email${done === 1 ? "" : "s"} drafted${stopped ? " (stopped early)" : ""} — they're loaded into each store's email in Outreach. Review, tick, and send.`,
      );
  };

  const copy = async (id: string) => {
    const d = drafts[id];
    if (!d || d === "loading") return;
    await navigator.clipboard.writeText(`Subject: ${d.subject}\n\n${d.body}`);
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  };

  if (cold.length === 0) return null;

  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
          <RotateCcw className="h-4 w-4" />
        </span>
        <h3 className="font-display text-sm font-semibold">Win back</h3>
        <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
          {allCold.length}
        </span>
      </div>
      <p className="mb-2 text-xs text-muted-foreground">
        Stores that went cold — a fresh nudge can reopen the door.
      </p>
      {waveTargets.length > 0 && (
        <div className="mb-3 flex items-center gap-2">
          <Button size="sm" className="flex-1" disabled={!!wave} onClick={runWave}>
            {wave ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Waves className="h-3.5 w-3.5" />
            )}
            {wave
              ? `Drafting ${wave.done}/${wave.total}…`
              : `Draft win-back wave (${waveTargets.length})`}
          </Button>
          {wave && (
            <Button
              size="sm"
              variant="outline"
              disabled={cancel}
              onClick={() => {
                waveCancel.current = true;
                setCancel(true);
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      )}
      <ul className="space-y-2">
        {cold.map(({ l, days }) => (
          <li key={l.id} className="rounded-xl border border-border p-2.5">
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => onOpen(l)} className="min-w-0 flex-1 text-left">
                <div className="truncate text-sm font-medium">{l.business_name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {l.status === "closed_lost" ? "Marked lost" : `Silent ${days} days`}
                  {l.city ? ` · ${l.city}` : ""}
                </div>
              </button>
              <Button
                size="sm"
                variant="outline"
                disabled={drafts[l.id] === "loading"}
                onClick={() => getDraft(l, days)}
              >
                {drafts[l.id] === "loading" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Draft
              </Button>
            </div>
            {drafts[l.id] && drafts[l.id] !== "loading" && (
              <div className="mt-2 rounded-lg border border-emerald/30 bg-emerald/5 p-2 text-xs">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="font-semibold">{(drafts[l.id] as Draft).subject}</span>
                  <button
                    type="button"
                    onClick={() => copy(l.id)}
                    title="Copy draft"
                    className="rounded-md p-1 text-muted-foreground hover:bg-emerald/15 hover:text-emerald"
                  >
                    {copied === l.id ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
                <p className="whitespace-pre-line text-muted-foreground">
                  {(drafts[l.id] as Draft).body}
                </p>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
