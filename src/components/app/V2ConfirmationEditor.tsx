import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  canQualifyV2,
  localDate,
  readV2Confirmation,
  type V2Confirmation,
  type V2ReviewLead,
} from "@/lib/v2-review";
import { saveV2Confirmation } from "@/lib/v2-review.functions";

export function V2ConfirmationEditor({ lead }: { lead: V2ReviewLead }) {
  const qc = useQueryClient();
  const save = useServerFn(saveV2Confirmation);
  const existing = readV2Confirmation(lead.custom_fields);
  const [open, setOpen] = useState(false);
  const [entry, setEntry] = useState<V2Confirmation>({
    person: "",
    buyerGroup: "",
    nextStep: "",
    agreedOn: "",
    evidence: "",
  });
  const [agreed, setAgreed] = useState(false);
  const [remove, setRemove] = useState(false);
  const mutation = useMutation({
    mutationFn: (confirmation: (V2Confirmation & { theyAgreed: true }) | null) =>
      save({ data: { id: lead.id, confirmation } }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["lead", lead.id] }),
        qc.invalidateQueries({ queryKey: ["leads"] }),
      ]);
      setOpen(false);
      setRemove(false);
    },
  });
  if (!canQualifyV2(lead) && !existing) return null;
  const update = (key: keyof V2Confirmation, value: string) =>
    setEntry((prev) => ({ ...prev, [key]: value }));
  return (
    <section
      className="mt-4 rounded-xl border border-border p-4"
      aria-label="V2 prelaunch qualification"
    >
      <h2 className="font-semibold">V2 next step</h2>
      {existing ? (
        <div className="my-2 text-sm">
          <p className="font-medium">{existing.nextStep}</p>
          <p className="text-muted-foreground">
            {existing.person} · {existing.buyerGroup} · agreed {existing.agreedOn}
          </p>
          <p className="mt-1 whitespace-pre-wrap">{existing.evidence}</p>
        </div>
      ) : (
        <p className="my-2 text-sm text-muted-foreground">No agreed next step on file.</p>
      )}
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (mutation.isPending) return;
          if (value) {
            setEntry(
              existing ?? {
                person: "",
                buyerGroup: "",
                agreedOn: localDate(),
                nextStep: "",
                evidence: "",
              },
            );
            setAgreed(false);
            setRemove(false);
            mutation.reset();
          }
          setOpen(value);
        }}
      >
        <DialogTrigger asChild>
          <Button variant="outline" className="min-h-11">
            {existing ? "Edit confirmation" : "Confirm next step"}
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {remove ? "Remove this confirmation?" : "Confirm a V2 next step"}
            </DialogTitle>
            <DialogDescription>
              {remove
                ? "The lead remains in Highgrow but this confirmation will no longer count."
                : "Use this only after the buyer or creator actually agreed. Saving does not send anything or change the lead’s stage."}
            </DialogDescription>
          </DialogHeader>
          {remove ? (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRemove(false)}
                disabled={mutation.isPending}
              >
                Back
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => mutation.mutate(null)}
                disabled={mutation.isPending}
              >
                Remove confirmation
              </Button>
            </div>
          ) : (
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (agreed && canQualifyV2(lead)) mutation.mutate({ ...entry, theyAgreed: true });
              }}
            >
              <label className="grid gap-1 text-sm">
                Who agreed?
                <Input
                  required
                  value={entry.person}
                  maxLength={120}
                  onChange={(e) => update("person", e.target.value)}
                />
              </label>
              <label className="grid gap-1 text-sm">
                Buying organization or creator name
                <Input
                  required
                  value={entry.buyerGroup}
                  maxLength={150}
                  onChange={(e) => update("buyerGroup", e.target.value)}
                />
                <span className="text-xs text-muted-foreground">
                  Use the same name across branches with the same buyer.
                </span>
              </label>
              <label className="grid gap-1 text-sm">
                Agreed next step
                <Input
                  required
                  value={entry.nextStep}
                  maxLength={240}
                  onChange={(e) => update("nextStep", e.target.value)}
                />
              </label>
              <label className="grid gap-1 text-sm">
                Date they agreed
                <Input
                  required
                  type="date"
                  max={localDate()}
                  value={entry.agreedOn}
                  onChange={(e) => update("agreedOn", e.target.value)}
                />
              </label>
              <label className="grid gap-1 text-sm">
                How did they confirm?
                <Textarea
                  required
                  maxLength={500}
                  value={entry.evidence}
                  onChange={(e) => update("evidence", e.target.value)}
                />
              </label>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  required
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                />{" "}
                They confirmed interest and agreed to this step.
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  disabled={!agreed || !canQualifyV2(lead) || mutation.isPending}
                >
                  {mutation.isPending ? "Saving…" : "Save confirmation"}
                </Button>
                {existing && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={mutation.isPending}
                    onClick={() => setRemove(true)}
                  >
                    Remove…
                  </Button>
                )}
              </div>
            </form>
          )}
          {mutation.isError && (
            <p role="alert" className="text-sm text-destructive">
              {mutation.error.message}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
