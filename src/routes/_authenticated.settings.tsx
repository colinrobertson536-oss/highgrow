import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/app/RouteError";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Building2,
  ShieldCheck,
  Mail,
  Check,
  Plus,
  Trash2,
  Send,
  Ban,
  Activity,
} from "lucide-react";
import { getMyContext } from "@/lib/crm.functions";
import { getGmailAccounts } from "@/lib/gmail.functions";
import {
  startGmailConnect,
  saveGmailConnection,
  listConnectedGmailAccounts,
  disconnectGmailAccount,
} from "@/lib/gmail-connect.functions";
import {
  getSendingStatus,
  upsertSendingIdentity,
  deleteSendingIdentity,
  getDeliverability,
  listSuppressions,
  addSuppression,
  removeSuppression,
} from "@/lib/mailgun.functions";
import {
  getEmailProviders,
  saveEmailProviderKey,
  removeEmailProviderKey,
  sendProviderTestEmail,
} from "@/lib/email-providers.functions";
import { connectAppUser } from "@/integrations/lovable/appUserConnectorClient";
import { useAuth } from "@/lib/auth";
import { useSendFrom, setSendFrom } from "@/lib/send-from-store";
import { ConnectionsCard } from "@/components/app/ConnectionsCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Highgrow" },
      {
        name: "description",
        content:
          "Connect inboxes, manage sending identities, and tune account-protection send limits.",
      },
      { property: "og:title", content: "Settings — Highgrow" },
      {
        property: "og:description",
        content:
          "Connect inboxes, manage sending identities, and tune account-protection send limits.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  errorComponent: ({ error, reset }) => <RouteError error={error} reset={reset} />,
  component: SettingsPage,
});

const GATEWAY_BASE_URL = "https://connector-gateway.lovable.dev";

function SettingsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const fetchContext = useServerFn(getMyContext);
  const fetchAccounts = useServerFn(getGmailAccounts);
  const fetchConnected = useServerFn(listConnectedGmailAccounts);
  const startConnect = useServerFn(startGmailConnect);
  const saveConnection = useServerFn(saveGmailConnection);
  const disconnect = useServerFn(disconnectGmailAccount);
  const [connecting, setConnecting] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const { data: context, isLoading } = useQuery({
    queryKey: ["my-context"],
    queryFn: () => fetchContext(),
  });
  const { data: accounts, isLoading: loadingAccounts } = useQuery({
    queryKey: ["gmail-accounts"],
    queryFn: () => fetchAccounts(),
  });
  const { data: connected, isLoading: loadingConnected } = useQuery({
    queryKey: ["connected-gmail"],
    queryFn: () => fetchConnected(),
  });

  const sendFrom = useSendFrom();
  // Prefer user-connected inboxes; fall back to workspace-provisioned ones.
  const inboxes = [
    ...(connected ?? []).map((c) => ({
      id: c.id,
      email: c.email ?? "Connected Gmail",
      source: "user" as const,
    })),
    ...(accounts ?? []).map((a) => ({
      id: a.id,
      email: a.email,
      source: "workspace" as const,
    })),
  ];
  const activeFrom = sendFrom ?? inboxes[0]?.id ?? null;
  const org = context?.orgs?.[0];

  const handleConnect = async () => {
    setConnecting(true);
    try {
      const result = await connectAppUser({
        connectorId: "google_mail",
        gatewayBaseUrl: GATEWAY_BASE_URL,
        start: (targetOrigin) => startConnect({ data: targetOrigin }),
      });
      if (!result.success) {
        toast.error(result.error ?? "Sign in was cancelled.");
        return;
      }
      if (!result.connectionAPIKey) {
        toast.message("Connected, but no offline access was granted.");
        return;
      }
      const saved = await saveConnection({ data: { connectionAPIKey: result.connectionAPIKey } });
      toast.success(`Connected ${saved.email ?? "Gmail inbox"}.`);
      qc.invalidateQueries({ queryKey: ["connected-gmail"] });
      qc.invalidateQueries({ queryKey: ["gmail-accounts"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to connect Gmail.");
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async (id: string, email: string) => {
    if (!confirm(`Disconnect ${email}?`)) return;
    setRemoving(id);
    try {
      await disconnect({ data: { id } });
      toast.success("Disconnected.");
      qc.invalidateQueries({ queryKey: ["connected-gmail"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to disconnect.");
    } finally {
      setRemoving(null);
    }
  };

  const activeInbox = inboxes.find((i) => i.id === activeFrom);

  return (
    <div className="mx-auto max-w-[800px] space-y-6 p-4 sm:p-6 lg:p-8">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage your account, connections and inboxes.
        </p>
      </div>

      {isLoading ? (
        <Skeleton className="h-40 rounded-2xl" />
      ) : (
        <>
          <Card title="Account" icon={ShieldCheck}>
            <Row
              label="Primary email"
              value={activeInbox?.email ?? user?.email ?? "No inbox connected"}
            />
            <Row label="Workspace" value={org?.name ?? "—"} />
          </Card>

          <ConnectionsCard />

          <Card title="Connected email accounts" icon={Mail}>
            <p className="text-sm text-muted-foreground">
              Connect any Gmail inbox to send outreach and sync replies. Click "Use this" to pick
              the default sending inbox.
            </p>
            <Button
              variant="hero"
              size="sm"
              className="mt-3"
              onClick={handleConnect}
              disabled={connecting}
            >
              <Plus className="h-4 w-4" />
              {connecting ? "Opening Google…" : "Connect a new Gmail inbox"}
            </Button>

            {loadingAccounts || loadingConnected ? (
              <Skeleton className="mt-3 h-16 rounded-xl" />
            ) : inboxes.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                No Gmail inbox connected yet. Click the button above to sign in with Google.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {inboxes.map((a) => {
                  const active = a.id === activeFrom;
                  return (
                    <div
                      key={a.id}
                      className={
                        "flex w-full items-center gap-3 rounded-xl border p-3 text-left text-sm transition-colors " +
                        (active
                          ? "border-emerald/50 bg-emerald/10"
                          : "border-border hover:bg-accent")
                      }
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
                        <Mail className="h-4 w-4" />
                      </span>
                      <button
                        type="button"
                        onClick={() => setSendFrom(a.id)}
                        className="min-w-0 flex-1 truncate text-left font-medium"
                      >
                        {a.email}
                      </button>
                      {active ? (
                        <span className="flex items-center gap-1 text-xs font-medium text-emerald">
                          <Check className="h-4 w-4" /> Sends from here
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSendFrom(a.id)}
                          className="text-xs text-muted-foreground hover:text-foreground"
                        >
                          Use this
                        </button>
                      )}
                      {a.source === "user" ? (
                        <button
                          type="button"
                          onClick={() => handleDisconnect(a.id, a.email)}
                          disabled={removing === a.id}
                          className="text-muted-foreground hover:text-destructive disabled:opacity-50"
                          aria-label={`Disconnect ${a.email}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {org?.id ? <EmailSendingCard orgId={org.id} /> : null}
        </>
      )}
    </div>
  );
}

const PROVIDERS = [
  {
    id: "mailgun" as const,
    label: "Mailgun",
    placeholder: "key-…",
    help: "Get an API key in Mailgun → Settings → API keys, and verify your sending domain's DNS.",
    hasRegion: true,
  },
  {
    id: "resend" as const,
    label: "Resend",
    placeholder: "re_…",
    help: "Get an API key in Resend → API Keys, and verify your sending domain in Resend → Domains.",
    hasRegion: false,
  },
];

function EmailSendingCard({ orgId }: { orgId: string }) {
  const qc = useQueryClient();
  const fetchProviders = useServerFn(getEmailProviders);
  const saveKey = useServerFn(saveEmailProviderKey);
  const removeKey = useServerFn(removeEmailProviderKey);
  const sendTest = useServerFn(sendProviderTestEmail);

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [regions, setRegions] = useState<Record<string, "us" | "eu">>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [testTo, setTestTo] = useState("");
  const [testFrom, setTestFrom] = useState("");
  const [testProvider, setTestProvider] = useState<"mailgun" | "resend">("mailgun");
  const [testing, setTesting] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["email-providers", orgId],
    queryFn: () => fetchProviders({ data: { org_id: orgId } }),
  });

  const saved = (provider: string) => (data?.keys ?? []).find((k) => k.provider === provider);

  const handleSave = async (provider: "mailgun" | "resend") => {
    const api_key = (drafts[provider] ?? "").trim();
    if (api_key.length < 10) {
      toast.error("That API key looks too short.");
      return;
    }
    setBusy(provider);
    try {
      await saveKey({
        data: {
          org_id: orgId,
          provider,
          api_key,
          region: provider === "mailgun" ? (regions[provider] ?? "us") : null,
          is_active: true,
        },
      });
      setDrafts((d) => ({ ...d, [provider]: "" }));
      toast.success(`${provider === "resend" ? "Resend" : "Mailgun"} key saved securely.`);
      qc.invalidateQueries({ queryKey: ["email-providers", orgId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save that key.");
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async (provider: "mailgun" | "resend") => {
    if (!confirm(`Remove the stored ${provider} key?`)) return;
    setBusy(provider);
    try {
      await removeKey({ data: { org_id: orgId, provider } });
      toast.success("Key removed.");
      qc.invalidateQueries({ queryKey: ["email-providers", orgId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't remove that key.");
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async () => {
    if (!testTo || !testFrom) {
      toast.error("Add both a from and a to address.");
      return;
    }
    setTesting(true);
    try {
      const res = await sendTest({
        data: {
          org_id: orgId,
          provider: testProvider,
          to: testTo,
          from_email: testFrom,
          from_name: "Just a Pinch",
        },
      });
      toast.success(`Test sent via ${res.provider}.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Test send failed.");
    } finally {
      setTesting(false);
    }
  };

  return (
    <Card title="Email sending" icon={Send}>
      <p className="text-sm text-muted-foreground">
        Send cold outreach through Mailgun or Resend instead of Gmail, so your Google account is
        never at risk. Keys are encrypted on the server — never stored in your browser. Gmail stays
        the default until a provider key is saved.
      </p>

      {isLoading ? (
        <Skeleton className="h-24 rounded-xl" />
      ) : (
        <div className="space-y-4">
          {PROVIDERS.map((p) => {
            const existing = saved(p.id);
            return (
              <div key={p.id} className="rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{p.label}</span>
                    {existing ? (
                      <span className="flex items-center gap-1 rounded-full bg-emerald/15 px-2 py-0.5 text-xs font-medium text-emerald">
                        <Check className="h-3 w-3" /> Key saved
                      </span>
                    ) : (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                        Not configured
                      </span>
                    )}
                  </div>
                  {existing ? (
                    <button
                      type="button"
                      onClick={() => handleRemove(p.id)}
                      disabled={busy === p.id}
                      className="text-xs text-muted-foreground underline-offset-2 hover:text-destructive hover:underline disabled:opacity-50"
                    >
                      Remove key
                    </button>
                  ) : null}
                </div>

                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor={`${p.id}-key`}
                      className="mb-1 block text-xs text-muted-foreground"
                    >
                      {p.label} API key
                    </label>
                    <Input
                      id={`${p.id}-key`}
                      type="password"
                      autoComplete="off"
                      placeholder={existing ? "••••••••  (saved)" : p.placeholder}
                      value={drafts[p.id] ?? ""}
                      onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
                    />
                  </div>
                  {p.hasRegion ? (
                    <div className="sm:w-32">
                      <label
                        htmlFor={`${p.id}-region`}
                        className="mb-1 block text-xs text-muted-foreground"
                      >
                        Region
                      </label>
                      <select
                        id={`${p.id}-region`}
                        value={regions[p.id] ?? "us"}
                        onChange={(e) =>
                          setRegions((r) => ({
                            ...r,
                            [p.id]: e.target.value as "us" | "eu",
                          }))
                        }
                        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      >
                        <option value="us">US</option>
                        <option value="eu">EU</option>
                      </select>
                    </div>
                  ) : null}
                  <div className="flex items-end">
                    <Button
                      size="sm"
                      variant="hero"
                      onClick={() => handleSave(p.id)}
                      disabled={busy === p.id}
                    >
                      {busy === p.id ? "Saving…" : existing ? "Replace" : "Save key"}
                    </Button>
                  </div>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">{p.help}</p>
              </div>
            );
          })}

          <div className="rounded-xl border border-dashed border-border p-4">
            <div className="mb-2 flex items-center gap-2 text-sm font-medium">
              <Activity className="h-4 w-4 text-emerald" /> Send a test email
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="min-w-0 flex-1">
                <label htmlFor="test-from" className="mb-1 block text-xs text-muted-foreground">
                  From (verified domain)
                </label>
                <Input
                  id="test-from"
                  type="email"
                  placeholder="hello@yourdomain.com"
                  value={testFrom}
                  onChange={(e) => setTestFrom(e.target.value)}
                />
              </div>
              <div className="min-w-0 flex-1">
                <label htmlFor="test-to" className="mb-1 block text-xs text-muted-foreground">
                  To
                </label>
                <Input
                  id="test-to"
                  type="email"
                  placeholder="you@example.com"
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                />
              </div>
              <div className="sm:w-32">
                <label htmlFor="test-provider" className="mb-1 block text-xs text-muted-foreground">
                  Provider
                </label>
                <select
                  id="test-provider"
                  value={testProvider}
                  onChange={(e) => setTestProvider(e.target.value as "mailgun" | "resend")}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="mailgun">Mailgun</option>
                  <option value="resend">Resend</option>
                </select>
              </div>
              <div className="flex items-end">
                <Button size="sm" onClick={handleTest} disabled={testing}>
                  {testing ? "Sending…" : "Send test"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

function Card({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof Building2;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-card">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
          <Icon className="h-4 w-4" />
        </span>
        <h2 className="font-display text-base font-semibold">{title}</h2>
      </div>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm font-medium">{value}</span>
    </div>
  );
}
