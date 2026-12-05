import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { hasLegacyDrafts, recoverLegacyDrafts, type BrowserScope } from "@/lib/browser-drafts";

export function RecoverBrowserDrafts({
  scope,
  leadIds,
  disabled = false,
}: {
  scope: BrowserScope;
  leadIds: string[];
  disabled?: boolean;
}) {
  const [recovered, setRecovered] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [available, setAvailable] = useState(false);
  const [failed, setFailed] = useState(false);
  const idsKey = JSON.stringify(leadIds);
  useEffect(() => {
    setAvailable(hasLegacyDrafts(JSON.parse(idsKey)));
  }, [idsKey]);
  if (recovered || !available) return null;
  return (
    <div className="rounded-xl border border-border bg-card p-3 text-sm">
      <p className="font-medium">Older drafts are saved on this browser</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Recover matching leads into this account and workspace. Existing edits and the original
        copies stay intact. Recovery does not select or send emails.
      </p>
      <label className="mt-3 flex items-center gap-2 text-xs">
        <Checkbox
          checked={confirmed}
          disabled={disabled}
          onCheckedChange={(value) => setConfirmed(value === true)}
        />
        These older drafts belong to me.
      </label>
      <Button
        className="mt-3"
        size="sm"
        variant="outline"
        disabled={disabled || !confirmed}
        onClick={() => {
          const saved = recoverLegacyDrafts(scope, leadIds);
          setRecovered(saved);
          setFailed(!saved);
        }}
      >
        Recover older drafts
      </Button>
      {failed && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          Browser storage could not save every draft. Your original copies are intact. Free some
          browser storage and retry.
        </p>
      )}
    </div>
  );
}
