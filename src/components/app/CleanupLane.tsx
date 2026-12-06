import { useEffect, useMemo, useState } from "react";
import { readJSON, writeJSON } from "@/lib/local-store";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Archive, Loader2, Trash2, ChevronDown, ChevronUp } from "lucide-react";
import { archiveLead } from "@/lib/crm.functions";
import { isCleanEmail } from "@/lib/email-sanitize";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type L = {
  id: string;
  business_name: string;
  status: string;
  email: string | null;
  city: string | null;
  state: string | null;
  last_contact_at?: string | null;
};
const STALE_DAYS = 21;

function deadScore(l: L): number {
  const days = l.last_contact_at
    ? Math.floor((Date.now() - +new Date(l.last_contact_at)) / 86400000)
    : 0;
  if (l.status === "bounced") return 3000 + days;
  if (l.email && !isCleanEmail(l.email)) return 2000 + days;
  if (l.status === "closed_lost") return 1000 + days;
  return days;
}

function reason(l: L): string | null {
  if (l.status === "bounced") return "Email bounced";
  if (l.status === "closed_lost") return "Marked lost";
  if (l.email && !isCleanEmail(l.email)) return "Bad email";
  if (l.status === "contacted" && l.last_contact_at) {
    const days = Math.floor((Date.now() - +new Date(l.last_contact_at)) / 86400000);
    if (days >= STALE_DAYS) return `No reply in ${days} days`;
  }
  return null;
}

export function CleanupLane<T extends L>({
  leads,
  onOpenLead,
}: {
  leads: T[];
  onOpenLead?: (lead: T) => void;
}) {
  const qc = useQueryClient();
  const archive = useServerFn(archiveLead);
  const [open, setOpenRaw] = useState(true);
  useEffect(() => {
    if (readJSON<number>("greenreach.cleanup.open", 1) === 0) setOpenRaw(false);
  }, []);
  const setOpen = (v: boolean) => {
    setOpenRaw(v);
    writeJSON("greenreach.cleanup.open", v ? 1 : 0);
  };
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const dead = useMemo(
    () =>
      leads
        .map((l) => ({ l, why: reason(l) }))
        .filter((x): x is { l: T; why: string } => !!x.why)
        .sort((a, b) => deadScore(b.l) - deadScore(a.l))
        .slice(0, 200),
    [leads],
  );
  if (!dead.length) return null;

  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allOn = sel.size === dead.length;

  const run = async () => {
    if (!sel.size) return;
    setConfirmOpen(false);
    setBusy(true);
    const ids = [...sel];
    let ok = 0;
    for (let i = 0; i < ids.length; i += 10) {
      const res = await Promise.allSettled(
        ids.slice(i, i + 10).map((id) => archive({ data: { id } })),
      );
      ok += res.filter((r) => r.status === "fulfilled").length;
    }
    setBusy(false);
    setSel(new Set());
    toast.success(`Archived ${ok} store${ok === 1 ? "" : "s"}`);
    qc.invalidateQueries({ queryKey: ["leads"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
    qc.invalidateQueries({ queryKey: ["archived-leads"] });
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
      <button className="flex w-full items-center gap-2 text-left" onClick={() => setOpen(!open)}>
        <Trash2 className="h-4 w-4 text-muted-foreground" />
        <h2 className="font-display text-sm font-semibold">Clean up dead leads</h2>
        <span className="text-xs text-muted-foreground">
          {dead.length} suggested · deadest first
        </span>
        <span className="ml-auto">
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>
      {open && (
        <div className="mt-3 space-y-2">
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSel(allOn ? new Set() : new Set(dead.map((x) => x.l.id)))}
            >
              {allOn ? "Clear all" : "Select all"}
            </Button>
            <Button size="sm" onClick={() => setConfirmOpen(true)} disabled={!sel.size || busy}>
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Archive className="h-3.5 w-3.5" />
              )}{" "}
              Archive {sel.size || ""}
            </Button>
          </div>
          <ul className="max-h-80 space-y-1 overflow-y-auto">
            {dead.map(({ l, why }) => (
              <li
                key={l.id}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/40"
              >
                <Checkbox checked={sel.has(l.id)} onCheckedChange={() => toggle(l.id)} />
                <div className="min-w-0 flex-1">
                  {onOpenLead ? (
                    <button
                      className="truncate text-sm font-medium underline-offset-2 hover:underline"
                      onClick={() => onOpenLead(l)}
                    >
                      {l.business_name}
                    </button>
                  ) : (
                    <div className="truncate text-sm">{l.business_name}</div>
                  )}
                  <div className="truncate text-xs text-muted-foreground">
                    {[l.city, l.state].filter(Boolean).join(", ")}
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">{why}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Archive {sel.size} store{sel.size === 1 ? "" : "s"}?
            </DialogTitle>
            <DialogDescription>
              They'll leave every list and move to the Archive box on the dashboard. You can restore
              them from there anytime.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button onClick={run}>
              <Archive className="h-3.5 w-3.5" /> Archive
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
