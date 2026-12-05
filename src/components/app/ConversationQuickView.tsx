import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Mail } from "lucide-react";
import type { Database } from "@/integrations/supabase/types";
import { getConversationWithLead } from "@/lib/gmail.functions";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Lead = Database["public"]["Tables"]["leads"]["Row"];

// A focused dialog that shows ONLY the email conversation with a lead.
// Used on the Pipeline board so clicking a card jumps straight to the
// back-and-forth instead of the full profile card.
export function ConversationQuickView({
  lead,
  onClose,
}: {
  lead: Lead | null;
  onClose: () => void;
}) {
  const open = !!lead;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        {lead && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <Mail className="h-4 w-4 text-emerald" />
                Conversation · {lead.business_name}
              </DialogTitle>
              {lead.email && <p className="text-xs text-muted-foreground">{lead.email}</p>}
            </DialogHeader>
            {lead.email ? (
              <Thread email={lead.email} />
            ) : (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                No email on file for this lead yet.
              </p>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Thread({ email }: { email: string }) {
  const fetchConvo = useServerFn(getConversationWithLead);
  const { data, isLoading } = useQuery({
    queryKey: ["conversation", email],
    queryFn: () => fetchConvo({ data: { email } }),
    staleTime: 60_000,
  });
  if (isLoading) {
    return <p className="text-sm text-muted-foreground">Loading conversation…</p>;
  }
  const msgs = data?.messages ?? [];
  if (msgs.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
        No emails exchanged with {email} yet.
      </p>
    );
  }
  return (
    <ol className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
      {msgs.slice(0, 30).map((m) => (
        <li
          key={m.id}
          className={
            "rounded-xl border p-3 text-sm " +
            (m.direction === "in" ? "border-emerald/30 bg-emerald/5" : "border-border bg-card")
          }
        >
          <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="truncate font-medium">
              {m.direction === "in" ? "From " + m.from : "To " + m.to}
            </span>
            <span className="shrink-0">{new Date(m.internalDate || m.date).toLocaleString()}</span>
          </div>
          <div className="truncate text-xs font-semibold">{m.subject || "(no subject)"}</div>
          <div className="mt-1 line-clamp-4 text-xs text-muted-foreground">{m.snippet}</div>
        </li>
      ))}
    </ol>
  );
}
