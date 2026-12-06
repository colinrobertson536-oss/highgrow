import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { LayoutDashboard, Users, KanbanSquare, Building2 } from "lucide-react";
import { getLeads } from "@/lib/crm.functions";
import { BUSINESS_TYPE_LABEL, type BusinessType } from "@/lib/crm-constants";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const navigate = useNavigate();
  const fetchLeads = useServerFn(getLeads);

  const { data: leads } = useQuery({
    queryKey: ["leads"],
    queryFn: () => fetchLeads(),
    staleTime: 30_000,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  const go = (to: "/dashboard" | "/leads" | "/pipeline") => {
    onOpenChange(false);
    navigate({ to });
  };

  const openLead = (id: string) => {
    onOpenChange(false);
    navigate({ to: "/leads/$leadId", params: { leadId: id } });
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Search your leads by name, city, state, or email…" />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
        <CommandGroup heading="Navigation">
          <CommandItem onSelect={() => go("/dashboard")}>
            <LayoutDashboard className="mr-2 h-4 w-4" /> Dashboard
          </CommandItem>
          <CommandItem onSelect={() => go("/leads")}>
            <Users className="mr-2 h-4 w-4" /> Leads
          </CommandItem>
          <CommandItem onSelect={() => go("/pipeline")}>
            <KanbanSquare className="mr-2 h-4 w-4" /> Pipeline
          </CommandItem>
        </CommandGroup>
        {leads && leads.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading={`Your leads (${leads.length})`}>
              {leads.map((l) => (
                <CommandItem
                  key={l.id}
                  value={`${l.business_name} ${l.city ?? ""} ${l.state ?? ""} ${l.email ?? ""} ${l.phone ?? ""}`}
                  onSelect={() => openLead(l.id)}
                >
                  <Building2 className="mr-2 h-4 w-4 text-emerald" />
                  <span className="flex-1 truncate">{l.business_name}</span>
                  <span className="ml-2 truncate text-xs text-muted-foreground">
                    {[l.city, l.state].filter(Boolean).join(", ") ||
                      BUSINESS_TYPE_LABEL[l.business_type as BusinessType]}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}
