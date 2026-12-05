import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/unsubscribe")({
  component: UnsubscribePage,
  head: () => ({
    meta: [
      { title: "Unsubscribe | Just a Pinch" },
      {
        name: "description",
        content:
          "Opt out of emails from Just a Pinch. One click removes your address from all future outreach.",
      },
      { property: "og:title", content: "Unsubscribe | Just a Pinch" },
      {
        property: "og:description",
        content: "Opt out of emails from Just a Pinch in one click.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

type State =
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "ready"; email: string }
  | { kind: "already"; email: string }
  | { kind: "done"; email: string };

function UnsubscribePage() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [working, setWorking] = useState(false);
  const [token, setToken] = useState("");

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("token") ?? "";
    setToken(t);
    if (!t) {
      setState({ kind: "invalid" });
      return;
    }
    fetch(`/api/public/unsubscribe?token=${encodeURIComponent(t)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!d?.valid) setState({ kind: "invalid" });
        else if (d.already) setState({ kind: "already", email: d.email });
        else setState({ kind: "ready", email: d.email });
      })
      .catch(() => setState({ kind: "invalid" }));
  }, []);

  async function confirm() {
    setWorking(true);
    try {
      const res = await fetch("/api/public/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const d = await res.json();
      if (d?.ok && state.kind === "ready") setState({ kind: "done", email: state.email });
    } finally {
      setWorking(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-card">
        <h1 className="font-display text-xl font-bold">Email preferences</h1>

        {state.kind === "loading" ? (
          <p className="mt-3 text-sm text-muted-foreground">Checking your link…</p>
        ) : state.kind === "invalid" ? (
          <p className="mt-3 text-sm text-muted-foreground">
            This unsubscribe link isn't valid or has expired. Reply to any of our emails with
            "unsubscribe" and we'll remove you right away.
          </p>
        ) : state.kind === "done" || state.kind === "already" ? (
          <p className="mt-3 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{state.email}</span> has been removed. You
            won't receive any further emails from us.
          </p>
        ) : (
          <>
            <p className="mt-3 text-sm text-muted-foreground">
              Unsubscribe <span className="font-medium text-foreground">{state.email}</span> from
              all future emails? This can't be undone from this page.
            </p>
            <Button variant="hero" className="mt-4 w-full" onClick={confirm} disabled={working}>
              {working ? "Unsubscribing…" : "Unsubscribe me"}
            </Button>
          </>
        )}
      </div>
    </main>
  );
}
