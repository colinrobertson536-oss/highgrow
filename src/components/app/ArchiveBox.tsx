import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Archive, ChevronDown, ChevronUp, RotateCcw } from "lucide-react";
import { getArchivedLeads, restoreLead } from "@/lib/crm.functions";
import { Button } from "@/components/ui/button";

export function ArchiveBox() {
  const qc = useQueryClient();
  const fetchArchived = useServerFn(getArchivedLeads);
  const restore = useServerFn(restoreLead);
  const [open, setOpen] = useState(false);
  const { data = [] } = useQuery({ queryKey: ["archived-leads"], queryFn: () => fetchArchived() });

  async function undo(id: string, name: string) {
    try {
      await restore({ data: { id } });
      toast.success(`${name} is back in your leads`);
      qc.invalidateQueries({ queryKey: ["archived-leads"] });
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-card">
      <button className="flex w-full items-center gap-2 text-left" onClick={() => setOpen(!open)}>
        <Archive className="h-4 w-4 text-muted-foreground" />
        <h2 className="font-display text-sm font-semibold">Archive</h2>
        <span className="text-xs text-muted-foreground">{data.length} stores</span>
        <span className="ml-auto">
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>
      {open &&
        (data.length === 0 ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Nothing archived yet. Stores you archive land here.
          </p>
        ) : (
          <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto">
            {data.map((l) => (
              <li
                key={l.id}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/40"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm">{l.business_name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {[l.city, l.state].filter(Boolean).join(", ")}
                    {l.deleted_at
                      ? ` · archived ${new Date(l.deleted_at).toLocaleDateString()}`
                      : ""}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => undo(l.id, l.business_name)}
                  title="Restore"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Restore
                </Button>
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}
