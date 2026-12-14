import { useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { RouteError } from "@/components/app/RouteError";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowLeft,
  Building2,
  Mail,
  Phone,
  Globe,
  Instagram,
  MapPin,
  IdCard,
  Pencil,
  Archive,
  Plus,
  Trash2,
  Check,
  Copy,
  Sparkles,
  CalendarClock,
  User,
  Star,
  Send,
} from "lucide-react";
import { getLead, archiveLead, updateLeadStatus, updateLead, logEvent } from "@/lib/crm.functions";
import { createNote, updateNote, deleteNote, togglePinNote } from "@/lib/notes.functions";
import { updateTask, deleteTask } from "@/lib/tasks.functions";
import { createContact, updateContact, deleteContact } from "@/lib/contacts.functions";
import { getAttachments, createAttachment, deleteAttachment } from "@/lib/attachments.functions";
import { sendGmail } from "@/lib/gmail.functions";
import { useSendFrom } from "@/lib/send-from-store";
import { generateDrafts } from "@/lib/email-drafts";
import { TagInput } from "@/components/app/TagInput";
import { V2ConfirmationEditor } from "@/components/app/V2ConfirmationEditor";
import { ACTIVITY_LABEL } from "@/lib/activity";
import {
  BUSINESS_TYPE_LABEL,
  PIPELINE_STAGES,
  type BusinessType,
  type LeadStatus,
} from "@/lib/crm-constants";
import { formatCurrency, relativeDate } from "@/lib/format";
import { isCleanEmail } from "@/lib/email-sanitize";
import { LeadForm } from "@/components/app/LeadForm";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { TaskForm } from "@/components/app/TaskForm";
import { TASK_TYPE_LABEL } from "@/lib/task-constants";

export const Route = createFileRoute("/_authenticated/leads/$leadId")({
  head: () => ({
    meta: [
      { title: "Lead Detail — Highgrow" },
      {
        name: "description",
        content:
          "Full lead profile with conversation history, activity timeline, notes, and follow-ups.",
      },
      { property: "og:title", content: "Lead Detail — Highgrow" },
      {
        property: "og:description",
        content:
          "Full lead profile with conversation history, activity timeline, notes, and follow-ups.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  errorComponent: ({ error, reset }) => <RouteError error={error} reset={reset} />,
  component: LeadDetailPage,
});

function LeadDetailPage() {
  const { leadId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fetchLead = useServerFn(getLead);
  const archive = useServerFn(archiveLead);
  const setStatus = useServerFn(updateLeadStatus);

  const { data, isLoading } = useQuery({
    queryKey: ["lead", leadId],
    queryFn: () => fetchLead({ data: { id: leadId } }),
  });

  const [editOpen, setEditOpen] = useState(false);

  const stageMutation = useMutation({
    mutationFn: (status: LeadStatus) => setStatus({ data: { id: leadId, status } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["lead", leadId] });
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Stage updated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const archiveMutation = useMutation({
    mutationFn: () => archive({ data: { id: leadId } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Lead archived");
      navigate({ to: "/leads" });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading || !data) {
    return (
      <div className="mx-auto max-w-[1200px] space-y-4 p-4 sm:p-6 lg:p-8">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-[400px] rounded-2xl" />
          <Skeleton className="h-[400px] rounded-2xl lg:col-span-2" />
        </div>
      </div>
    );
  }

  const { lead, notes, tasks, contacts, activity } = data;

  return (
    <div className="mx-auto max-w-[1200px] space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/leads"
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to leads
        </Link>
        <div className="flex items-center gap-2">
          <Button variant="glass" size="sm" onClick={() => setEditOpen(true)}>
            <Pencil className="h-4 w-4" /> Edit
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" size="sm" className="text-destructive">
                <Archive className="h-4 w-4" /> Archive
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Archive this lead?</AlertDialogTitle>
                <AlertDialogDescription>
                  {lead.business_name} will be hidden from your leads and pipeline. This can be
                  undone by support.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => archiveMutation.mutate()}>
                  Archive
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left: profile */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-5 shadow-card">
            <div className="flex items-start gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald/15 text-emerald">
                <Building2 className="h-6 w-6" />
              </span>
              <div className="min-w-0">
                <h1 className="font-display text-xl font-bold leading-tight">
                  {lead.business_name}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {BUSINESS_TYPE_LABEL[lead.business_type as BusinessType]}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              <label className="text-xs font-medium text-muted-foreground">Pipeline stage</label>
              <Select
                value={lead.status}
                onValueChange={(v) => stageMutation.mutate(v as LeadStatus)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PIPELINE_STAGES.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex flex-wrap gap-2 pt-1">
                <Badge variant="outline" className="border-border">
                  {lead.priority} priority
                </Badge>
                {Number(lead.estimated_revenue ?? 0) > 0 && (
                  <Badge variant="outline" className="border-emerald/30 bg-emerald/10 text-emerald">
                    {formatCurrency(Number(lead.estimated_revenue), true)}
                  </Badge>
                )}
              </div>
            </div>

            <div className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
              {lead.email && !isCleanEmail(lead.email) ? (
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Mail className="h-4 w-4 shrink-0" />
                  <span className="truncate text-destructive">{lead.email}</span>
                  <span
                    className="shrink-0 rounded-full border border-destructive/30 bg-destructive/15 px-1.5 py-0.5 text-[10px] font-medium text-destructive"
                    title="This address is masked or malformed and would bounce. Edit the lead to fix it."
                  >
                    Bad Email
                  </span>
                </span>
              ) : (
                <InfoRow
                  icon={Mail}
                  value={lead.email}
                  href={lead.email ? `mailto:${lead.email}` : undefined}
                />
              )}
              <InfoRow
                icon={Phone}
                value={lead.phone}
                href={lead.phone ? `tel:${lead.phone}` : undefined}
              />
              <InfoRow
                icon={Globe}
                value={lead.website}
                href={lead.website ? toUrl(lead.website) : undefined}
              />
              <InfoRow icon={Instagram} value={lead.instagram} />
              <InfoRow
                icon={MapPin}
                value={
                  [lead.address, lead.city, lead.state, lead.zip].filter(Boolean).join(", ") || null
                }
              />
              <InfoRow icon={IdCard} value={lead.license_number} />
              <InfoRow
                icon={CalendarClock}
                value={
                  lead.next_follow_up ? `Follow up ${relativeDate(lead.next_follow_up)}` : null
                }
              />
            </div>

            <div className="mt-4 border-t border-border pt-4">
              <label className="text-xs font-medium text-muted-foreground">Tags</label>
              <div className="mt-2">
                <TagsEditor leadId={leadId} tags={lead.tags ?? []} />
              </div>
            </div>

            <V2ConfirmationEditor key={lead.id} lead={lead} />

            {lead.notes && (
              <p className="mt-4 whitespace-pre-wrap border-t border-border pt-4 text-sm text-muted-foreground">
                {lead.notes}
              </p>
            )}
          </div>
        </div>

        {/* Right: tabs */}
        <div className="lg:col-span-2">
          <Tabs defaultValue="notes">
            <TabsList>
              <TabsTrigger value="notes">Notes ({notes.length})</TabsTrigger>
              <TabsTrigger value="contacts">Contacts ({contacts.length})</TabsTrigger>
              <TabsTrigger value="tasks">Tasks ({tasks.length})</TabsTrigger>
              <TabsTrigger value="files">Files</TabsTrigger>
              <TabsTrigger value="email">Email</TabsTrigger>
              <TabsTrigger value="activity">Activity</TabsTrigger>
            </TabsList>

            <TabsContent value="notes" className="mt-4">
              <NotesTab leadId={leadId} notes={notes} />
            </TabsContent>
            <TabsContent value="contacts" className="mt-4">
              <ContactsTab leadId={leadId} contacts={contacts} />
            </TabsContent>
            <TabsContent value="tasks" className="mt-4">
              <TasksTab leadId={leadId} orgId={lead.org_id} tasks={tasks} />
            </TabsContent>
            <TabsContent value="files" className="mt-4">
              <AttachmentsTab leadId={leadId} />
            </TabsContent>
            <TabsContent value="email" className="mt-4">
              <EmailTab lead={lead} />
            </TabsContent>
            <TabsContent value="activity" className="mt-4">
              <ActivityTab activity={activity} />
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <LeadForm open={editOpen} onOpenChange={setEditOpen} orgId={lead.org_id} lead={lead} />
    </div>
  );
}

function toUrl(s: string) {
  return s.startsWith("http") ? s : `https://${s}`;
}

function InfoRow({
  icon: Icon,
  value,
  href,
}: {
  icon: typeof Mail;
  value: string | null;
  href?: string;
}) {
  if (!value) return null;
  const content = (
    <span className="flex items-center gap-2 text-muted-foreground">
      <Icon className="h-4 w-4 shrink-0" />
      <span className="truncate">{value}</span>
    </span>
  );
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className="block hover:text-foreground">
      {content}
    </a>
  ) : (
    content
  );
}

// ---------------- Tags editor ----------------
function TagsEditor({ leadId, tags }: { leadId: string; tags: string[] }) {
  const qc = useQueryClient();
  const save = useServerFn(updateLead);
  const mutate = useMutation({
    mutationFn: (next: string[]) => save({ data: { id: leadId, tags: next } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["lead", leadId] });
      qc.invalidateQueries({ queryKey: ["leads"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return <TagInput value={tags} onChange={(next) => mutate.mutate(next)} />;
}

// ---------------- Attachments ----------------
function AttachmentsTab({ leadId }: { leadId: string }) {
  const qc = useQueryClient();
  const list = useServerFn(getAttachments);
  const record = useServerFn(createAttachment);
  const remove = useServerFn(deleteAttachment);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const { data: files } = useQuery({
    queryKey: ["attachments", leadId],
    queryFn: () => list({ data: { lead_id: leadId } }),
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ["attachments", leadId] });

  const onFile = async (file: File) => {
    setUploading(true);
    try {
      const path = `${leadId}/${Date.now()}-${file.name.replace(/[^\w.-]/g, "_")}`;
      const { error } = await supabase.storage.from("lead-attachments").upload(path, file);
      if (error) throw new Error(error.message);
      await record({
        data: {
          lead_id: leadId,
          file_name: file.name,
          file_type: file.type || null,
          file_size: file.size,
          storage_path: path,
        },
      });
      invalidate();
      toast.success("File uploaded");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const delM = useMutation({
    mutationFn: (a: { id: string; storage_path: string }) =>
      remove({ data: { id: a.id, storage_path: a.storage_path } }),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-dashed border-border bg-card p-6 text-center shadow-card">
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
          }}
        />
        <Button
          variant="hero"
          size="sm"
          disabled={uploading}
          onClick={() => fileRef.current?.click()}
        >
          <Plus className="h-4 w-4" /> {uploading ? "Uploading…" : "Upload file"}
        </Button>
      </div>
      {(files ?? []).length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No attachments yet.</p>
      ) : (
        <div className="space-y-2">
          {(files ?? []).map((f) => (
            <div
              key={f.id}
              className="flex items-center justify-between rounded-xl border border-border bg-card p-3 shadow-card"
            >
              <a
                href={f.url ?? "#"}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 truncate text-sm font-medium hover:text-emerald"
              >
                {f.file_name}
              </a>
              <button
                className="rounded p-1 text-muted-foreground hover:text-destructive"
                onClick={() => delM.mutate({ id: f.id, storage_path: f.storage_path })}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Notes ----------------
type Note = { id: string; body: string; created_at: string; is_pinned?: boolean };

function NotesTab({ leadId, notes }: { leadId: string; notes: Note[] }) {
  const qc = useQueryClient();
  const add = useServerFn(createNote);
  const edit = useServerFn(updateNote);
  const remove = useServerFn(deleteNote);
  const pin = useServerFn(togglePinNote);
  const [body, setBody] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["lead", leadId] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const addM = useMutation({
    mutationFn: () => add({ data: { lead_id: leadId, body: body.trim() } }),
    onSuccess: () => {
      setBody("");
      invalidate();
      toast.success("Note added");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const editM = useMutation({
    mutationFn: () => edit({ data: { id: editId!, body: editBody.trim() } }),
    onSuccess: () => {
      setEditId(null);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const delM = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: () => invalidate(),
    onError: (e: Error) => toast.error(e.message),
  });
  const pinM = useMutation({
    mutationFn: (n: Note) => pin({ data: { id: n.id, is_pinned: !n.is_pinned } }),
    onSuccess: () => invalidate(),
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write a note about this lead…"
          rows={3}
        />
        <div className="mt-2 flex justify-end">
          <Button
            variant="hero"
            size="sm"
            disabled={!body.trim() || addM.isPending}
            onClick={() => addM.mutate()}
          >
            <Plus className="h-4 w-4" /> Add note
          </Button>
        </div>
      </div>

      {notes.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No notes yet.</p>
      ) : (
        <div className="space-y-3">
          {notes.map((n) => (
            <div
              key={n.id}
              className={`rounded-2xl border bg-card p-4 shadow-card ${n.is_pinned ? "border-gold/40" : "border-border"}`}
            >
              {editId === n.id ? (
                <div className="space-y-2">
                  <Textarea
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    rows={3}
                  />
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setEditId(null)}>
                      Cancel
                    </Button>
                    <Button
                      variant="hero"
                      size="sm"
                      disabled={editM.isPending}
                      onClick={() => editM.mutate()}
                    >
                      Save
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="whitespace-pre-wrap text-sm">{n.body}</p>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">
                      {n.is_pinned ? "📌 " : ""}
                      {relativeDate(n.created_at)}
                    </span>
                    <div className="flex gap-1">
                      <button
                        className={`rounded p-1 hover:text-gold ${n.is_pinned ? "text-gold" : "text-muted-foreground"}`}
                        onClick={() => pinM.mutate(n)}
                        title={n.is_pinned ? "Unpin" : "Pin"}
                      >
                        <Star className="h-3.5 w-3.5" />
                      </button>
                      <button
                        className="rounded p-1 text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          setEditId(n.id);
                          setEditBody(n.body);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        className="rounded p-1 text-muted-foreground hover:text-destructive"
                        onClick={() => delM.mutate(n.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Contacts ----------------
type Contact = {
  id: string;
  name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
  is_primary: boolean;
};

type ContactDraft = {
  name: string;
  role: string;
  email: string;
  phone: string;
  is_primary: boolean;
};
const emptyContact: ContactDraft = { name: "", role: "", email: "", phone: "", is_primary: false };

function ContactsTab({ leadId, contacts }: { leadId: string; contacts: Contact[] }) {
  const qc = useQueryClient();
  const add = useServerFn(createContact);
  const edit = useServerFn(updateContact);
  const remove = useServerFn(deleteContact);
  const [draft, setDraft] = useState<ContactDraft>(emptyContact);
  const [editId, setEditId] = useState<string | null>(null);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["lead", leadId] });

  const addM = useMutation({
    mutationFn: () =>
      add({
        data: {
          lead_id: leadId,
          name: draft.name.trim(),
          role: draft.role.trim() || null,
          email: draft.email.trim() || null,
          phone: draft.phone.trim() || null,
          is_primary: draft.is_primary,
        },
      }),
    onSuccess: () => {
      setDraft(emptyContact);
      invalidate();
      toast.success("Contact added");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const editM = useMutation({
    mutationFn: () =>
      edit({
        data: {
          id: editId!,
          name: draft.name.trim(),
          role: draft.role.trim() || null,
          email: draft.email.trim() || null,
          phone: draft.phone.trim() || null,
          is_primary: draft.is_primary,
        },
      }),
    onSuccess: () => {
      setEditId(null);
      setDraft(emptyContact);
      invalidate();
      toast.success("Contact updated");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const delM = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });

  const startEdit = (c: Contact) => {
    setEditId(c.id);
    setDraft({
      name: c.name,
      role: c.role ?? "",
      email: c.email ?? "",
      phone: c.phone ?? "",
      is_primary: c.is_primary,
    });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
        <div className="grid gap-2 sm:grid-cols-2">
          <Input
            placeholder="Name *"
            value={draft.name}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          />
          <Input
            placeholder="Role / title"
            value={draft.role}
            onChange={(e) => setDraft((d) => ({ ...d, role: e.target.value }))}
          />
          <Input
            type="email"
            placeholder="Email"
            value={draft.email}
            onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))}
          />
          <Input
            placeholder="Phone"
            value={draft.phone}
            onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
          />
        </div>
        <div className="mt-3 flex items-center justify-between">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={draft.is_primary}
              onChange={(e) => setDraft((d) => ({ ...d, is_primary: e.target.checked }))}
              className="h-4 w-4 rounded border-border accent-emerald"
            />
            Primary contact
          </label>
          <div className="flex gap-2">
            {editId && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditId(null);
                  setDraft(emptyContact);
                }}
              >
                Cancel
              </Button>
            )}
            <Button
              variant="hero"
              size="sm"
              disabled={!draft.name.trim() || addM.isPending || editM.isPending}
              onClick={() => (editId ? editM.mutate() : addM.mutate())}
            >
              <Plus className="h-4 w-4" /> {editId ? "Save contact" : "Add contact"}
            </Button>
          </div>
        </div>
      </div>

      {contacts.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No contacts yet.</p>
      ) : (
        <div className="space-y-2">
          {contacts.map((c) => (
            <div
              key={c.id}
              className="flex items-start gap-3 rounded-2xl border border-border bg-card p-3 shadow-card"
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
                <User className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  {c.name}
                  {c.is_primary && <Star className="h-3.5 w-3.5 fill-gold text-gold" />}
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                  {c.role && <span>{c.role}</span>}
                  {c.email && (
                    <a
                      href={`mailto:${c.email}`}
                      className="flex items-center gap-1 hover:text-foreground"
                    >
                      <Mail className="h-3 w-3" /> {c.email}
                    </a>
                  )}
                  {c.phone && (
                    <a
                      href={`tel:${c.phone}`}
                      className="flex items-center gap-1 hover:text-foreground"
                    >
                      <Phone className="h-3 w-3" /> {c.phone}
                    </a>
                  )}
                </div>
              </div>
              <div className="flex gap-1">
                <button
                  className="rounded p-1 text-muted-foreground hover:text-foreground"
                  onClick={() => startEdit(c)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  className="rounded p-1 text-muted-foreground hover:text-destructive"
                  onClick={() => delM.mutate(c.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Tasks ----------------
type Task = {
  id: string;
  title: string;
  task_type: string;
  status: string;
  priority: string;
  due_date: string | null;
  notes: string | null;
};

function TasksTab({ leadId, orgId, tasks }: { leadId: string; orgId: string; tasks: Task[] }) {
  const qc = useQueryClient();
  const upd = useServerFn(updateTask);
  const del = useServerFn(deleteTask);
  const [open, setOpen] = useState(false);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["lead", leadId] });
    qc.invalidateQueries({ queryKey: ["tasks"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const toggleM = useMutation({
    mutationFn: (t: Task) =>
      upd({ data: { id: t.id, status: t.status === "completed" ? "open" : "completed" } }),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });
  const delM = useMutation({
    mutationFn: (id: string) => del({ data: { id } }),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button variant="hero" size="sm" onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" /> New task
        </Button>
      </div>
      {tasks.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No tasks yet.</p>
      ) : (
        <div className="space-y-2">
          {tasks.map((t) => (
            <div
              key={t.id}
              className="flex items-start gap-3 rounded-2xl border border-border bg-card p-3 shadow-card"
            >
              <button
                onClick={() => toggleM.mutate(t)}
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                  t.status === "completed"
                    ? "border-emerald bg-emerald text-white"
                    : "border-border hover:border-emerald"
                }`}
              >
                {t.status === "completed" && <Check className="h-3 w-3" />}
              </button>
              <div className="min-w-0 flex-1">
                <p
                  className={`text-sm font-medium ${t.status === "completed" ? "text-muted-foreground line-through" : ""}`}
                >
                  {t.title}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="rounded-full bg-muted px-1.5 py-0.5">
                    {TASK_TYPE_LABEL[t.task_type] ?? t.task_type}
                  </span>
                  {t.due_date && <span>Due {relativeDate(t.due_date)}</span>}
                  <span>{t.priority}</span>
                </div>
                {t.notes && <p className="mt-1 text-xs text-muted-foreground">{t.notes}</p>}
              </div>
              <button
                className="rounded p-1 text-muted-foreground hover:text-destructive"
                onClick={() => delM.mutate(t.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      <TaskForm open={open} onOpenChange={setOpen} orgId={orgId} leadId={leadId} />
    </div>
  );
}

// ---------------- Email (auto-generated, no templates) ----------------
type LeadForMerge = {
  id: string;
  org_id: string;
  business_name: string;
  owner_name: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  business_type: string | null;
};

function EmailTab({ lead }: { lead: LeadForMerge }) {
  const qc = useQueryClient();
  const log = useServerFn(logEvent);
  const send = useServerFn(sendGmail);
  // The inbox picked under Settings → "Sends from here".
  const sendFrom = useSendFrom();

  const drafts = useMemo(() => generateDrafts(lead), [lead]);
  const [variant, setVariant] = useState(0);
  const [to, setTo] = useState(lead.email ?? "");
  const [subject, setSubject] = useState(drafts[0].subject);
  const [body, setBody] = useState(drafts[0].body);
  const [edited, setEdited] = useState(false);

  const applyDraft = (i: number) => {
    setVariant(i);
    setSubject(drafts[i].subject);
    setBody(drafts[i].body);
    setEdited(false);
  };

  const shuffle = () => applyDraft((variant + 1) % drafts.length);

  const sendM = useMutation({
    mutationFn: (force: boolean = false) =>
      send({
        data: {
          org_id: lead.org_id,
          lead_id: lead.id,
          to: to.trim(),
          subject: subject.trim(),
          body,
          from_account: sendFrom,
          force_resend: force,
        },
      }),
    onSuccess: () => {
      toast.success(`Email sent to ${to.trim()}`);
      qc.invalidateQueries({ queryKey: ["lead", lead.id] });
      qc.invalidateQueries({ queryKey: ["leads"] });
    },
    onError: (e: Error, force) => {
      // The server refuses repeat emails to an address unless asked to resend.
      if (!force && /^Already emailed/.test(e.message)) {
        if (window.confirm(`You've emailed ${to.trim()} before. Send this email anyway?`))
          sendM.mutate(true);
        return;
      }
      toast.error(e.message);
    },
  });

  const handleCopy = async () => {
    const text = `Subject: ${subject}\n\n${body}`;
    await navigator.clipboard.writeText(text);
    toast.success("Email copied to clipboard");
    log({
      data: {
        org_id: lead.org_id,
        lead_id: lead.id,
        action: "email_copied",
        detail: subject || "Email",
      },
    }).catch(() => {});
  };

  const canSend = /\S+@\S+\.\S+/.test(to.trim()) && subject.trim() && body.trim();

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">To</label>
            <Input
              type="email"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="owner@business.com"
              className="sm:w-72"
            />
          </div>
          <Button variant="glass" size="sm" onClick={shuffle} className="mt-5">
            <Sparkles className="h-4 w-4" /> Try another draft
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {drafts.map((d, i) => (
            <button
              key={i}
              type="button"
              onClick={() => applyDraft(i)}
              className={
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors " +
                (variant === i && !edited
                  ? "border-emerald/40 bg-emerald/15 text-emerald"
                  : "border-border text-muted-foreground hover:bg-accent")
              }
            >
              {d.subject}
            </button>
          ))}
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground">Subject</label>
          <Input
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setEdited(true);
            }}
            placeholder="Quick question for your store"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground">Message</label>
          <Textarea
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              setEdited(true);
            }}
            rows={12}
            placeholder="Write your outreach email…"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            Auto-written for this lead. Tweak it, then send from{" "}
            {sendFrom ?? "your connected Gmail"}.
          </p>
          <div className="flex gap-2">
            <Button
              variant="glass"
              size="sm"
              onClick={handleCopy}
              disabled={!subject.trim() && !body.trim()}
            >
              <Copy className="h-4 w-4" /> Copy
            </Button>
            <Button
              variant="hero"
              size="sm"
              disabled={!canSend || sendM.isPending}
              onClick={() => sendM.mutate(false)}
            >
              {sendM.isPending ? (
                <Skeleton className="h-4 w-4 rounded-full" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Send email
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------- Activity ----------------
type Activity = { id: string; action: string; detail: string | null; created_at: string };

function ActivityTab({ activity }: { activity: Activity[] }) {
  const items = useMemo(() => activity, [activity]);
  if (items.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No activity yet.</p>;
  }
  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
      <ol className="relative space-y-4 border-l border-border pl-6">
        {items.map((a) => (
          <li key={a.id} className="relative">
            <span className="absolute -left-[1.65rem] flex h-5 w-5 items-center justify-center rounded-full bg-emerald/15 text-emerald">
              <Sparkles className="h-2.5 w-2.5" />
            </span>
            <p className="text-sm">
              <span className="text-muted-foreground">{ACTIVITY_LABEL[a.action] ?? a.action}</span>{" "}
              {a.detail && <span className="font-medium">{a.detail}</span>}
            </p>
            <p className="text-xs text-muted-foreground">{relativeDate(a.created_at)}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
