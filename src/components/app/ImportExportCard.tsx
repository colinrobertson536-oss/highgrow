// Settings → Your data: back up this workspace, or replace it with an export
// (for example the one-time export from the hosted Highgrow app).
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Database, Download, Loader2, Upload } from "lucide-react";
import { LOCAL_API_HEADER } from "@/integrations/local-db/local-user";
import { Button } from "@/components/ui/button";

const LABELS: Record<string, string> = {
  leads: "leads",
  contacts: "contacts",
  notes: "notes",
  tasks: "tasks",
  activity_logs: "activity entries",
  email_templates: "templates",
  email_events: "email events",
  email_suppressions: "do-not-email entries",
  social_collaborators: "collaborators",
  discovered_creators: "creators",
};

export function ImportExportCard() {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState<null | "import" | "export">(null);

  const onExport = async () => {
    setBusy("export");
    try {
      const res = await fetch("/api/export", {
        method: "POST",
        headers: { [LOCAL_API_HEADER]: "1" },
      });
      if (!res.ok) throw new Error("Export failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `highgrow-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed.");
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (
      !confirm(
        `Import "${file.name}"?\n\nThis replaces every lead, note, task and email record in this app with the file's contents. Export a backup first if you want to keep the current data.`,
      )
    )
      return;
    setBusy("import");
    try {
      const res = await fetch("/api/import", {
        method: "POST",
        headers: { "content-type": "application/json", [LOCAL_API_HEADER]: "1" },
        body: await file.text(),
      });
      const j = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        summary?: { counts: Record<string, number> };
      } | null;
      if (!res.ok || !j?.ok) throw new Error(j?.error ?? "Import failed.");
      const parts = Object.entries(j.summary?.counts ?? {})
        .filter(([t, n]) => n > 0 && LABELS[t])
        .map(([t, n]) => `${n.toLocaleString()} ${LABELS[t]}`);
      toast.success(`Imported ${parts.join(", ") || "the file"}.`);
      await qc.invalidateQueries();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-card">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
          <Database className="h-4 w-4" />
        </span>
        <h2 className="font-display text-base font-semibold">Your data</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Everything is stored on this computer. Export a backup file any time, or import one to move
        your CRM here from another computer or from the hosted Highgrow app. The export includes CRM
        records, not attachment files or Gmail credentials.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onExport} disabled={busy !== null}>
          {busy === "export" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          Export backup
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => fileRef.current?.click()}
          disabled={busy !== null}
        >
          {busy === "import" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Upload className="h-4 w-4" />
          )}
          {busy === "import" ? "Importing…" : "Import a file"}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => onFile(e.target.files?.[0])}
        />
      </div>
    </div>
  );
}
