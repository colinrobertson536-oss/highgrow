// The user's own Google OAuth client, needed before Gmail inboxes can connect.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { getGoogleOAuthClient, saveGoogleOAuthClient } from "@/lib/gmail-connect.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function GoogleOAuthClientForm() {
  const qc = useQueryClient();
  const fetchClient = useServerFn(getGoogleOAuthClient);
  const save = useServerFn(saveGoogleOAuthClient);
  const { data } = useQuery({ queryKey: ["google-oauth-client"], queryFn: () => fetchClient() });
  const [clientId, setClientId] = useState<string | null>(null);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = !!data?.clientId && data.hasSecret;

  const onSave = async () => {
    setBusy(true);
    try {
      await save({
        data: { clientId: clientId ?? data?.clientId ?? "", clientSecret: secret || undefined },
      });
      setSecret("");
      setClientId(null);
      toast.success("Google OAuth client saved.");
      void qc.invalidateQueries({ queryKey: ["google-oauth-client"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <details
      className="mt-3 rounded-xl border border-border p-3 text-sm"
      open={data ? !ready : false}
    >
      <summary className="flex cursor-pointer items-center gap-2 font-medium">
        Your Google OAuth client
        {ready ? (
          <span className="flex items-center gap-1 rounded-full bg-emerald/15 px-2 py-0.5 text-xs font-medium text-emerald">
            <Check className="h-3 w-3" /> Saved
          </span>
        ) : (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            Needed once
          </span>
        )}
      </summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
        <li>
          In{" "}
          <a
            href="https://console.cloud.google.com/apis/library/gmail.googleapis.com"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            Google Cloud
          </a>
          , enable the <b>Gmail API</b> for your project.
        </li>
        <li>
          Under{" "}
          <a
            href="https://console.cloud.google.com/auth/audience"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            Google Auth Platform → Audience
          </a>
          , choose External, then click <b>Publish app</b> so it's &quot;In production&quot;. Left
          in Testing, Google cuts off Gmail access every 7 days. You don't need Google's review for
          your own use.
        </li>
        <li>
          Under{" "}
          <a
            href="https://console.cloud.google.com/auth/clients"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            Clients
          </a>
          , create an OAuth client of type <b>Desktop app</b> and paste its ID and secret here.
        </li>
        <li>
          Click <b>Connect a new Gmail inbox</b> below. Google will say it &quot;hasn&apos;t
          verified this app&quot;; that&apos;s expected for your own private app. Choose{" "}
          <b>Advanced → Go to (your app name)</b> and allow access.
        </li>
      </ol>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <Input
          value={clientId ?? data?.clientId ?? ""}
          onChange={(e) => setClientId(e.target.value)}
          placeholder="Client ID (…apps.googleusercontent.com)"
          autoComplete="off"
        />
        <Input
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder={data?.hasSecret ? "••••••••  (saved)" : "Client secret"}
          autoComplete="off"
        />
      </div>
      <Button size="sm" className="mt-2" onClick={onSave} disabled={busy}>
        Save
      </Button>
    </details>
  );
}
