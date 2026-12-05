// Settings → Connections: the user's own AI provider and Google keys.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, KeyRound, Loader2, Sparkles, MapPin } from "lucide-react";
import {
  getConnections,
  removeAiConnection,
  saveAiConnection,
  saveMapsBrowserKey,
  savePlacesKey,
  testAiConnection,
  testPlacesKey,
} from "@/lib/connections.functions";
import { AI_PRESETS, type AiProviderId } from "@/lib/ai-presets";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

function Badge({ ok, okText, offText }: { ok: boolean; okText: string; offText: string }) {
  return ok ? (
    <span className="flex items-center gap-1 rounded-full bg-emerald/15 px-2 py-0.5 text-xs font-medium text-emerald">
      <Check className="h-3 w-3" /> {okText}
    </span>
  ) : (
    <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
      {offText}
    </span>
  );
}

function Field({
  id,
  label,
  children,
  hint,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
  hint?: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-xs text-muted-foreground">
        {label}
      </label>
      {children}
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function ConnectionsCard() {
  const qc = useQueryClient();
  const fetchConnections = useServerFn(getConnections);
  const { data, isLoading } = useQuery({
    queryKey: ["connections"],
    queryFn: () => fetchConnections(),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["connections"] });
    void qc.invalidateQueries({ queryKey: ["maps-browser-key"] });
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-card">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
          <KeyRound className="h-4 w-4" />
        </span>
        <h2 className="font-display text-base font-semibold">Connections</h2>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        Highgrow uses your own accounts for AI and store search, so you only pay the providers for
        what you use. Keys are encrypted and stay on this computer.
      </p>
      {isLoading || !data ? (
        <Skeleton className="h-40 rounded-xl" />
      ) : (
        <div className="space-y-4">
          <AiSection view={data.ai} onSaved={refresh} />
          <GoogleSection places={data.places.hasKey} maps={data.maps.hasOwnKey} onSaved={refresh} />
        </div>
      )}
    </div>
  );
}

function AiSection({
  view,
  onSaved,
}: {
  view: {
    provider: AiProviderId | null;
    baseUrl: string;
    model: string;
    hasKey: boolean;
    ready: boolean;
  };
  onSaved: () => void;
}) {
  const save = useServerFn(saveAiConnection);
  const remove = useServerFn(removeAiConnection);
  const test = useServerFn(testAiConnection);
  const [provider, setProvider] = useState<AiProviderId>(view.provider ?? "gemini");
  const [baseUrl, setBaseUrl] = useState(view.baseUrl);
  const [model, setModel] = useState(view.model);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState<null | "save" | "test" | "remove">(null);

  // A different provider means the saved key (if any) belongs to another service.
  const keyIsSaved = view.hasKey && provider === view.provider;
  useEffect(() => {
    if (provider !== view.provider) {
      setBaseUrl("");
      setModel("");
    } else {
      setBaseUrl(view.baseUrl);
      setModel(view.model);
    }
    setApiKey("");
  }, [provider, view.provider, view.baseUrl, view.model]);

  const preset = AI_PRESETS[provider];
  const payload = () => ({
    provider,
    baseUrl,
    model,
    // Switching provider without typing a key clears the old provider's key.
    apiKey: apiKey ? apiKey : keyIsSaved ? undefined : "",
  });

  const run = async (kind: "save" | "test" | "remove") => {
    setBusy(kind);
    try {
      if (kind === "test") {
        const r = await test({ data: payload() });
        toast.success(
          `${preset.label} answered "${r.reply || "(empty)"}" in ${(r.ms / 1000).toFixed(1)}s.`,
        );
      } else if (kind === "save") {
        await save({ data: payload() });
        setApiKey("");
        toast.success("AI provider saved.");
        onSaved();
      } else {
        await remove();
        setApiKey("");
        toast.success("AI provider removed.");
        onSaved();
      }
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-emerald" />
          <span className="font-medium">AI drafts and research</span>
          <Badge
            ok={view.ready}
            okText={view.provider ? AI_PRESETS[view.provider].label : "Ready"}
            offText="Not set up"
          />
        </div>
        {view.provider ? (
          <button
            type="button"
            onClick={() => run("remove")}
            disabled={busy !== null}
            className="text-xs text-muted-foreground underline-offset-2 hover:text-destructive hover:underline disabled:opacity-50"
          >
            Remove
          </button>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Writes email drafts and follow-ups, rewrites, reply suggestions, creator lists and reads
        business cards.
      </p>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field id="ai-provider" label="Provider">
          <select
            id="ai-provider"
            value={provider}
            onChange={(e) => setProvider(e.target.value as AiProviderId)}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            {(Object.keys(AI_PRESETS) as AiProviderId[]).map((id) => (
              <option key={id} value={id}>
                {AI_PRESETS[id].label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="ai-model" label="Model">
          <Input
            id="ai-model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={preset.defaultModel || "model name"}
            autoComplete="off"
          />
        </Field>
        {(provider === "custom" || provider === "ollama" || baseUrl) && (
          <Field id="ai-url" label="Server address">
            <Input
              id="ai-url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={preset.baseUrl || "https://…/v1"}
              autoComplete="off"
            />
          </Field>
        )}
        {(preset.needsKey || provider === "custom") && (
          <Field
            id="ai-key"
            label={`API key${preset.needsKey ? "" : " (if the server needs one)"}`}
            hint={
              preset.keyHelpUrl ? (
                <a
                  href={preset.keyHelpUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-2"
                >
                  Get a {preset.label} key
                </a>
              ) : null
            }
          >
            <Input
              id="ai-key"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={keyIsSaved ? "••••••••  (saved)" : "Paste your key"}
              autoComplete="off"
            />
          </Field>
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {preset.note}
        {provider === "ollama" ? (
          <>
            {" "}
            <a
              href={preset.keyHelpUrl}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2"
            >
              Download Ollama
            </a>
            , then run <code>ollama pull {model || preset.defaultModel}</code>.
          </>
        ) : null}
      </p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={() => run("save")} disabled={busy !== null}>
          {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save
        </Button>
        <Button size="sm" variant="outline" onClick={() => run("test")} disabled={busy !== null}>
          {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Test
        </Button>
      </div>
    </div>
  );
}

function GoogleSection({
  places,
  maps,
  onSaved,
}: {
  places: boolean;
  maps: boolean;
  onSaved: () => void;
}) {
  const savePlaces = useServerFn(savePlacesKey);
  const testPlaces = useServerFn(testPlacesKey);
  const saveMaps = useServerFn(saveMapsBrowserKey);
  const [placesKey, setPlacesKey] = useState("");
  const [mapsKey, setMapsKey] = useState("");
  const [busy, setBusy] = useState<null | string>(null);

  const run = async (kind: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(kind);
    try {
      await fn();
      toast.success(ok);
      if (kind !== "test") onSaved();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <MapPin className="h-4 w-4 text-emerald" />
        <span className="font-medium">Google store search and map</span>
        <Badge ok={places} okText="Key saved" offText="Not set up" />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Discover searches Google for dispensaries and smoke shops; the Map shows your leads. In{" "}
        <a
          href="https://console.cloud.google.com/apis/credentials"
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          Google Cloud
        </a>
        , enable <b>Places API (New)</b>, <b>Geocoding API</b> and <b>Maps JavaScript API</b>, then
        create an API key. Google bills searches to your account after its monthly free usage.
      </p>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <Field id="places-key" label="Google Maps Platform API key">
            <Input
              id="places-key"
              type="password"
              value={placesKey}
              onChange={(e) => setPlacesKey(e.target.value)}
              placeholder={places ? "••••••••  (saved)" : "AIza…"}
              autoComplete="off"
            />
          </Field>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={busy !== null || !placesKey}
            onClick={() =>
              run(
                "save",
                async () => {
                  await savePlaces({ data: { key: placesKey } });
                  setPlacesKey("");
                },
                "Google key saved.",
              )
            }
          >
            Save
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null || (!placesKey && !places)}
            onClick={() =>
              run(
                "test",
                () => testPlaces({ data: { key: placesKey || undefined } }),
                "Google search works.",
              )
            }
          >
            {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Test
          </Button>
          {places ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy !== null}
              onClick={() =>
                run("remove", () => savePlaces({ data: { key: "" } }), "Google key removed.")
              }
            >
              Remove
            </Button>
          ) : null}
        </div>
      </div>

      <details className="mt-3 text-xs text-muted-foreground">
        <summary className="cursor-pointer">
          Use a separate key for the map{maps ? " (saved)" : ""}
        </summary>
        <p className="mt-2">
          The map uses the key above unless you add one here. A separate key lets you restrict the
          map key to the Maps JavaScript API only.
        </p>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <Input
            type="password"
            value={mapsKey}
            onChange={(e) => setMapsKey(e.target.value)}
            placeholder={maps ? "••••••••  (saved)" : "Map-only key (optional)"}
            autoComplete="off"
          />
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null || (!mapsKey && !maps)}
            onClick={() =>
              run(
                "maps",
                async () => {
                  await saveMaps({ data: { key: mapsKey } });
                  setMapsKey("");
                },
                mapsKey ? "Map key saved." : "Map key removed.",
              )
            }
          >
            {mapsKey || !maps ? "Save" : "Remove"}
          </Button>
        </div>
      </details>
    </div>
  );
}
