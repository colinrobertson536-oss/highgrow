import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { createLead, updateLead } from "@/lib/crm.functions";
import {
  BUSINESS_TYPES,
  PIPELINE_STAGES,
  PRIORITIES,
  type BusinessType,
  type LeadPriority,
  type LeadStatus,
} from "@/lib/crm-constants";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type LeadRecord = {
  id: string;
  business_name: string;
  business_type: string;
  status: string;
  priority: string;
  owner_name: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  instagram: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  license_number: string | null;
  tags: string[] | null;
  estimated_revenue: number | null;
  next_follow_up: string | null;
  notes: string | null;
};

type FormState = {
  business_name: string;
  business_type: BusinessType;
  status: LeadStatus;
  priority: LeadPriority;
  owner_name: string;
  email: string;
  phone: string;
  website: string;
  instagram: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  license_number: string;
  tags: string;
  estimated_revenue: string;
  next_follow_up: string;
  notes: string;
};

function emptyForm(): FormState {
  return {
    business_name: "",
    business_type: "dispensary",
    status: "new_lead",
    priority: "medium",
    owner_name: "",
    email: "",
    phone: "",
    website: "",
    instagram: "",
    address: "",
    city: "",
    state: "",
    zip: "",
    license_number: "",
    tags: "",
    estimated_revenue: "",
    next_follow_up: "",
    notes: "",
  };
}

function fromLead(l: LeadRecord): FormState {
  return {
    business_name: l.business_name ?? "",
    business_type: (l.business_type as BusinessType) ?? "dispensary",
    status: (l.status as LeadStatus) ?? "new_lead",
    priority: (l.priority as LeadPriority) ?? "medium",
    owner_name: l.owner_name ?? "",
    email: l.email ?? "",
    phone: l.phone ?? "",
    website: l.website ?? "",
    instagram: l.instagram ?? "",
    address: l.address ?? "",
    city: l.city ?? "",
    state: l.state ?? "",
    zip: l.zip ?? "",
    license_number: l.license_number ?? "",
    tags: (l.tags ?? []).join(", "),
    estimated_revenue: l.estimated_revenue ? String(l.estimated_revenue) : "",
    next_follow_up: l.next_follow_up ? l.next_follow_up.slice(0, 10) : "",
    notes: l.notes ?? "",
  };
}

export type LeadFormPrefill = Partial<FormState>;

export function LeadForm({
  open,
  onOpenChange,
  orgId,
  lead,
  prefill,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  orgId: string | null;
  lead?: LeadRecord | null;
  prefill?: LeadFormPrefill;
}) {
  const qc = useQueryClient();
  const create = useServerFn(createLead);
  const update = useServerFn(updateLead);
  const [form, setForm] = useState<FormState>(emptyForm());

  useEffect(() => {
    if (open) setForm(lead ? fromLead(lead) : { ...emptyForm(), ...(prefill ?? {}) });
  }, [open, lead, prefill]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const mutation = useMutation({
    mutationFn: async () => {
      const payload = {
        business_name: form.business_name.trim(),
        business_type: form.business_type,
        status: form.status,
        priority: form.priority,
        owner_name: form.owner_name.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        website: form.website.trim() || null,
        instagram: form.instagram.trim() || null,
        address: form.address.trim() || null,
        city: form.city.trim() || null,
        state: form.state.trim() || null,
        zip: form.zip.trim() || null,
        license_number: form.license_number.trim() || null,
        tags: form.tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        estimated_revenue: Number(form.estimated_revenue) || 0,
        next_follow_up: form.next_follow_up || null,
        notes: form.notes.trim() || null,
      };
      if (lead) {
        return update({ data: { id: lead.id, ...payload } });
      }
      if (!orgId) throw new Error("No workspace found");
      return create({ data: { org_id: orgId, ...payload } });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      if (lead) qc.invalidateQueries({ queryKey: ["lead", lead.id] });
      toast.success(lead ? "Lead updated" : "Lead created");
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{lead ? "Edit lead" : "New lead"}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.business_name.trim()) {
              toast.error("Business name is required");
              return;
            }
            mutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Business name *" className="sm:col-span-2">
              <Input
                value={form.business_name}
                onChange={(e) => set("business_name", e.target.value)}
              />
            </Field>
            <Field label="Business type">
              <SelectField
                value={form.business_type}
                onChange={(v) => set("business_type", v as BusinessType)}
                options={BUSINESS_TYPES}
              />
            </Field>
            <Field label="Owner / Buyer name">
              <Input value={form.owner_name} onChange={(e) => set("owner_name", e.target.value)} />
            </Field>
            <Field label="Stage">
              <SelectField
                value={form.status}
                onChange={(v) => set("status", v as LeadStatus)}
                options={PIPELINE_STAGES}
              />
            </Field>
            <Field label="Priority">
              <SelectField
                value={form.priority}
                onChange={(v) => set("priority", v as LeadPriority)}
                options={PRIORITIES}
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                value={form.email}
                onChange={(e) => set("email", e.target.value)}
              />
            </Field>
            <Field label="Phone">
              <Input value={form.phone} onChange={(e) => set("phone", e.target.value)} />
            </Field>
            <Field label="Website">
              <Input value={form.website} onChange={(e) => set("website", e.target.value)} />
            </Field>
            <Field label="Instagram">
              <Input value={form.instagram} onChange={(e) => set("instagram", e.target.value)} />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <Input value={form.address} onChange={(e) => set("address", e.target.value)} />
            </Field>
            <Field label="City">
              <Input value={form.city} onChange={(e) => set("city", e.target.value)} />
            </Field>
            <Field label="State">
              <Input value={form.state} onChange={(e) => set("state", e.target.value)} />
            </Field>
            <Field label="ZIP">
              <Input value={form.zip} onChange={(e) => set("zip", e.target.value)} />
            </Field>
            <Field label="License number">
              <Input
                value={form.license_number}
                onChange={(e) => set("license_number", e.target.value)}
              />
            </Field>
            <Field label="Estimated revenue ($)">
              <Input
                type="number"
                min="0"
                value={form.estimated_revenue}
                onChange={(e) => set("estimated_revenue", e.target.value)}
              />
            </Field>
            <Field label="Next follow-up">
              <Input
                type="date"
                value={form.next_follow_up}
                onChange={(e) => set("next_follow_up", e.target.value)}
              />
            </Field>
            <Field label="Tags (comma separated)" className="sm:col-span-2">
              <Input
                value={form.tags}
                onChange={(e) => set("tags", e.target.value)}
                placeholder="premium, high-volume"
              />
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <Textarea
                value={form.notes}
                onChange={(e) => set("notes", e.target.value)}
                rows={3}
              />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="hero" disabled={mutation.isPending}>
              {mutation.isPending ? "Saving…" : lead ? "Save changes" : "Create lead"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`space-y-1.5 ${className ?? ""}`}>
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function SelectField({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
