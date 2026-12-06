import { useEffect, useState } from "react";
import {
  Star,
  Phone,
  Globe,
  MapPin,
  Navigation,
  Mail,
  ExternalLink,
  Building2,
  CalendarClock,
  Pencil,
  Check,
  X,
  Loader2,
  Plus,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import type { Database } from "@/integrations/supabase/types";
import { updateLead } from "@/lib/crm.functions";
import {
  BUSINESS_TYPE_LABEL,
  STATUS_LABEL,
  type BusinessType,
  type LeadStatus,
} from "@/lib/crm-constants";
import { formatCurrency, relativeDate } from "@/lib/format";
import { isCleanEmail } from "@/lib/email-sanitize";
import { proximityPriority, formatDistance } from "@/lib/proximity";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { LeadEvidence } from "@/components/app/LeadEvidence";
import { isCreatorLike } from "@/lib/stocking-fit";
import { ActivityTimeline } from "@/components/app/ActivityTimeline";

type Lead = Database["public"]["Tables"]["leads"]["Row"];

const statusTone: Record<string, string> = {
  customer: "bg-emerald/15 text-emerald border-emerald/30",
  closed_lost: "bg-destructive/15 text-destructive border-destructive/30",
  negotiating: "bg-gold/15 text-gold border-gold/30",
  meeting_scheduled: "bg-gold/15 text-gold border-gold/30",
};

const EMAIL_OK = /^\S+@\S+\.\S+$/;

export function LeadQuickView({
  lead,
  distanceMeters,
  onClose,
}: {
  lead: Lead | null;
  distanceMeters?: number | null;
  onClose: () => void;
}) {
  const open = !!lead;
  const location = lead
    ? [lead.address, lead.city, lead.state, lead.zip].filter(Boolean).join(", ")
    : "";
  const mapsQuery = lead ? encodeURIComponent(`${lead.business_name} ${location}`.trim()) : "";
  // Priority reflects proximity when we know how far the lead is.
  const shownPriority = distanceMeters != null ? proximityPriority(distanceMeters) : lead?.priority;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto p-0">
        {lead && (
          <div>
            {/* Header band, reminiscent of a Google business panel */}
            <div className="bg-gradient-to-br from-emerald/15 to-emerald/5 p-5">
              <div className="flex items-start gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald/20 text-emerald">
                  <Building2 className="h-6 w-6" />
                </span>
                <div className="min-w-0 flex-1">
                  <DialogTitle className="font-display text-lg font-bold leading-tight line-clamp-2">
                    {lead.business_name}
                  </DialogTitle>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {BUSINESS_TYPE_LABEL[lead.business_type as BusinessType]}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    {lead.rating != null && (
                      <span className="flex items-center gap-1 font-medium text-gold">
                        <Star className="h-3.5 w-3.5 fill-gold" />
                        {lead.rating.toFixed(1)}
                        <span className="text-muted-foreground">
                          ({lead.review_count ?? 0} reviews)
                        </span>
                      </span>
                    )}
                    {distanceMeters != null && (
                      <span className="flex items-center gap-1 font-medium text-emerald">
                        <Navigation className="h-3.5 w-3.5" />
                        {formatDistance(distanceMeters)} away
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Badge
                  variant="outline"
                  className={
                    statusTone[lead.status] ?? "border-border bg-muted text-muted-foreground"
                  }
                >
                  {STATUS_LABEL[lead.status as LeadStatus]}
                </Badge>
                <Badge variant="outline" className="border-border capitalize">
                  {shownPriority} priority
                  {distanceMeters != null && <span className="ml-1 opacity-70">· by distance</span>}
                </Badge>
                <Link
                  to="/leads/$leadId"
                  params={{ leadId: lead.id }}
                  onClick={onClose}
                  className="ml-auto text-xs font-medium text-emerald hover:underline"
                >
                  Open full page →
                </Link>
                {(lead.tags ?? []).slice(0, 3).map((t) => (
                  <span
                    key={t}
                    className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground"
                  >
                    {t}
                  </span>
                ))}
              </div>
            </div>

            {/* Quick action row */}
            <div className="grid grid-cols-4 gap-px border-y border-border bg-border">
              <QuickAction
                icon={<Phone className="h-4 w-4" />}
                label="Call"
                href={lead.phone ? `tel:${lead.phone}` : undefined}
              />
              <QuickAction
                icon={<Mail className="h-4 w-4" />}
                label="Email"
                href={lead.email && isCleanEmail(lead.email) ? `mailto:${lead.email}` : undefined}
              />
              <QuickAction
                icon={<Globe className="h-4 w-4" />}
                label="Website"
                href={lead.website ?? undefined}
                external
              />
              <QuickAction
                icon={<MapPin className="h-4 w-4" />}
                label="Directions"
                href={`https://www.google.com/maps/search/?api=1&query=${mapsQuery}`}
                external
              />
            </div>

            {/* Detail lines */}
            <div className="space-y-2.5 p-5 text-sm">
              {location && <DetailRow icon={<MapPin className="h-4 w-4" />}>{location}</DetailRow>}
              {lead.phone && (
                <DetailRow icon={<Phone className="h-4 w-4" />}>{lead.phone}</DetailRow>
              )}
              <DetailRow icon={<Mail className="h-4 w-4" />}>
                <EmailField lead={lead} />
              </DetailRow>
              {lead.owner_name && (
                <DetailRow icon={<Building2 className="h-4 w-4" />}>
                  {lead.owner_name}
                  {lead.buyer_name ? ` · Buyer: ${lead.buyer_name}` : ""}
                </DetailRow>
              )}
              {lead.next_follow_up && (
                <DetailRow icon={<CalendarClock className="h-4 w-4" />}>
                  Follow up {relativeDate(lead.next_follow_up)}
                </DetailRow>
              )}
              {Number(lead.estimated_revenue ?? 0) > 0 && (
                <div className="flex items-center justify-between rounded-lg bg-emerald/10 px-3 py-2">
                  <span className="text-xs text-muted-foreground">Est. annual revenue</span>
                  <span className="font-semibold text-emerald">
                    {formatCurrency(Number(lead.estimated_revenue))}
                  </span>
                </div>
              )}
            </div>

            {!isCreatorLike(lead) && <LeadEvidence lead={lead} />}
            <div className="border-t border-border bg-muted/30 p-5">
              <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Recent activity
              </h3>
              <ActivityTimeline leadId={lead.id} />
            </div>

            {/* Email conversation lives in its own dialog now — Pipeline cards
                open it directly, so it's not lumped in with the profile. */}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function QuickAction({
  icon,
  label,
  href,
  external,
}: {
  icon: React.ReactNode;
  label: string;
  href?: string;
  external?: boolean;
}) {
  const disabled = !href;
  const content = (
    <span className="flex flex-col items-center gap-1 py-3 text-xs font-medium">
      <span className="text-emerald">{icon}</span>
      <span className="flex items-center gap-0.5">
        {label}
        {external && href && <ExternalLink className="h-3 w-3 opacity-50" />}
      </span>
    </span>
  );
  if (disabled) {
    return <span className="bg-card text-muted-foreground opacity-40">{content}</span>;
  }
  return (
    <a
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noreferrer" : undefined}
      className="bg-card transition-colors hover:bg-accent"
    >
      {content}
    </a>
  );
}

function DetailRow({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 text-muted-foreground">
      <span className="mt-0.5 shrink-0 text-emerald/70">{icon}</span>
      <span className="min-w-0 break-words text-foreground">{children}</span>
    </div>
  );
}

function EmailField({ lead }: { lead: Lead }) {
  const qc = useQueryClient();
  const update = useServerFn(updateLead);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(lead.email ?? "");

  useEffect(() => {
    setValue(lead.email ?? "");
    setEditing(false);
  }, [lead.id, lead.email]);

  const save = useMutation({
    mutationFn: async () => {
      const trimmed = value.trim();
      if (trimmed && !EMAIL_OK.test(trimmed))
        throw new Error("That doesn't look like a valid email.");
      return update({ data: { id: lead.id, email: trimmed || null } });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["lead", lead.id] });
      qc.invalidateQueries({ queryKey: ["leads-missing-email"] });
      qc.invalidateQueries({ queryKey: ["lead-evidence"] });
      qc.invalidateQueries({ queryKey: ["outreach-activity"] });
      toast.success(lead.email ? "Email updated." : "Email added.");
      setEditing(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (editing) {
    return (
      <div className="flex items-center gap-1.5">
        <Input
          autoFocus
          type="email"
          value={value}
          placeholder="name@business.com"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save.mutate();
            if (e.key === "Escape") {
              setValue(lead.email ?? "");
              setEditing(false);
            }
          }}
          className="h-8"
        />
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={save.isPending}
          className="rounded p-1 text-emerald hover:bg-emerald/10 disabled:opacity-50"
          title="Save"
        >
          {save.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Check className="h-4 w-4" />
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setValue(lead.email ?? "");
            setEditing(false);
          }}
          className="rounded p-1 text-muted-foreground hover:bg-muted"
          title="Cancel"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  if (!lead.email) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="inline-flex items-center gap-1 rounded-md border border-dashed border-border px-2 py-1 text-xs font-medium text-muted-foreground hover:border-emerald hover:text-emerald"
      >
        <Plus className="h-3 w-3" />
        Add email
      </button>
    );
  }

  const bad = !isCleanEmail(lead.email);
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      {bad ? (
        <>
          <span className="truncate text-destructive">{lead.email}</span>
          <span
            className="shrink-0 rounded-full border border-destructive/30 bg-destructive/15 px-1.5 py-0.5 text-[10px] font-medium text-destructive"
            title="This address is masked or malformed and would bounce. Edit it to fix."
          >
            Bad Email
          </span>
        </>
      ) : (
        <a href={`mailto:${lead.email}`} className="hover:text-emerald">
          {lead.email}
        </a>
      )}
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="rounded p-0.5 text-muted-foreground hover:text-emerald"
        title="Edit email"
      >
        <Pencil className="h-3 w-3" />
      </button>
    </span>
  );
}
