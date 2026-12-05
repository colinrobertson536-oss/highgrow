import { useAuth } from "@/lib/auth";
import { browserKey, readPersonal, writePersonal, type BrowserScope } from "@/lib/browser-drafts";
import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Sparkles } from "lucide-react";
import { rewriteEmail } from "@/lib/ai-assist.functions";
import { draftCreatorOutreach } from "@/lib/creator-outreach.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { type LeadRow, type Override } from "@/lib/outreach-shared";

export function EditDialog(props: EditDialogProps) {
  const { user } = useAuth();
  if (!user || !props.lead.org_id) return null;
  const scope = { userId: user.id, orgId: props.lead.org_id };
  return <ScopedEditDialog key={browserKey(props.lead.id, scope)} {...props} scope={scope} />;
}
type EditDialogProps = {
  lead: LeadRow;
  initial: Override;
  hasCustomDraft?: boolean;
  onClose: () => void;
  onSave: (id: string, val: Override) => void;
};
function ScopedEditDialog({
  scope,
  lead,
  initial,
  hasCustomDraft = false,
  onClose,
  onSave,
}: {
  scope: BrowserScope;
  lead: LeadRow;
  initial: Override;
  hasCustomDraft?: boolean;
  onClose: () => void;
  onSave: (id: string, val: Override) => void;
}) {
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const active = useRef(true);
  const currentDraft = useRef({ subject, body });
  currentDraft.current = { subject, body };
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const close = () => {
    active.current = false;
    onClose();
  };
  const rewrite = useServerFn(rewriteEmail);

  // Personal angle: your own history with this person (great for the creators
  // and YouTubers you grew up watching). Saved per lead so it sticks around.
  const noteKey = browserKey(`greenreach.personal.${lead.id}`, scope);
  const [memory, setMemory] = useState("");
  const [tone, setTone] = useState<"fan" | "casual" | "professional" | "funny" | "short">("fan");
  useEffect(() => {
    try {
      setMemory(readPersonal(scope, lead.id) ?? "");
    } catch {
      /* best-effort */
    }
    // The scope/lead key remounts the dialog; do not reset unsaved notes on rerenders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteKey]);

  const draftFn = useServerFn(draftCreatorOutreach);
  // First click may reuse a saved pitch for the same inputs; later clicks regenerate.
  const [wrotePitch, setWrotePitch] = useState(false);
  const personalM = useMutation({
    mutationFn: async () => {
      const submitted = { ...currentDraft.current };
      const note = memory.trim();
      const r = await draftFn({
        data: {
          name: lead.business_name,
          platform: null,
          handle: null,
          description: null,
          followers: null,
          memory: note || null,
          tone,
          org_id: lead.org_id,
          lead_id: lead.id,
          regenerate: wrotePitch,
        },
      });
      if (!active.current) return { ...r, kept: false };
      setWrotePitch(true);
      // A reused (cached) pitch never replaces an email you've already edited here.
      const latest = currentDraft.current;
      if (latest.subject !== submitted.subject || latest.body !== submitted.body) {
        return { ...r, ...latest, kept: true };
      }
      if (
        r.cached &&
        (hasCustomDraft || latest.subject !== initial.subject || latest.body !== initial.body)
      ) {
        return { ...r, ...latest, kept: true };
      }
      return { ...r, kept: false };
    },
    onSuccess: (r) => {
      if (!active.current) return;
      if (r.kept) {
        toast.info("Kept your edited email — review your text before generating again.");
        return;
      }
      setSubject(r.subject);
      setBody(r.body);
      toast.success("Personal pitch written.");
    },
    onError: (e: Error) => {
      if (active.current) toast.error(e.message);
    },
  });
  const rewriteM = useMutation({
    mutationFn: async (tone: "warmer" | "concise" | "punchy") => {
      const submitted = { ...currentDraft.current };
      const result = await rewrite({
        data: {
          ...submitted,
          tone,
          business_name: lead.business_name,
          org_id: lead.org_id,
          lead_id: lead.id,
        },
      });
      return { ...result, submitted };
    },
    onSuccess: (r) => {
      if (!active.current) return;
      const latest = currentDraft.current;
      if (latest.subject !== r.submitted.subject || latest.body !== r.submitted.body) {
        toast.info("Kept the edits you made while the rewrite was running.");
        return;
      }
      setSubject(r.subject);
      setBody(r.body);
      toast.success("Rewritten.");
    },
    onError: (e: Error) => {
      if (active.current) toast.error(e.message);
    },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-lg" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Edit email — {lead?.business_name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Subject</label>
            <Input
              aria-label="Email subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Message</label>
            <Textarea
              aria-label="Email message"
              rows={12}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
          <div className="space-y-2 rounded-lg border border-dashed border-border p-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Personal angle
            </span>
            <Textarea
              rows={2}
              placeholder="Your own history with them — e.g. I grew up watching their smoke sessions, their grow series got me into this"
              value={memory}
              onChange={(e) => setMemory(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Select value={tone} onValueChange={(v) => setTone(v as typeof tone)}>
                <SelectTrigger className="h-8 w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fan">Long-time fan</SelectItem>
                  <SelectItem value="casual">Casual</SelectItem>
                  <SelectItem value="professional">Professional</SelectItem>
                  <SelectItem value="funny">Funny</SelectItem>
                  <SelectItem value="short">Super short</SelectItem>
                </SelectContent>
              </Select>
              <Button
                size="sm"
                disabled={personalM.isPending || rewriteM.isPending}
                onClick={() => personalM.mutate()}
              >
                <Sparkles className="h-3 w-3" />{" "}
                {wrotePitch ? "Regenerate pitch" : "Write personal pitch"}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Nothing is invented beyond what you write here.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border p-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              AI rewrite
            </span>
            {(["warmer", "concise", "punchy"] as const).map((t) => (
              <Button
                key={t}
                variant="glass"
                size="sm"
                disabled={rewriteM.isPending || personalM.isPending}
                onClick={() => rewriteM.mutate(t)}
              >
                <Sparkles className="h-3 w-3" /> {t}
              </Button>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="glass" size="sm" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="hero"
            size="sm"
            disabled={personalM.isPending || rewriteM.isPending}
            onClick={() => {
              active.current = false;
              try {
                writePersonal(scope, lead.id, memory);
              } catch {
                /* best-effort */
              }
              onSave(lead.id, { subject, body });
            }}
          >
            Save draft
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
