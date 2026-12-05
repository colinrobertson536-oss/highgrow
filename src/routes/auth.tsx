import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Leaf, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { ensureAdminUser } from "@/lib/admin-auth.functions";
import { ADMIN_EMAIL } from "@/lib/admin-constants";
import { useAuth } from "@/lib/auth";
import { lastRoute } from "@/lib/last-route";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Unlock · Highgrow" },
      {
        name: "description",
        content: "Private outreach CRM. Enter your passcode to continue.",
      },
      { property: "og:title", content: "Unlock · Highgrow" },
      { property: "og:description", content: "Secure access to your Highgrow outreach workspace." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: GatePage,
});

function GatePage() {
  const navigate = useNavigate();
  const { session, loading } = useAuth();
  const ensureAdmin = useServerFn(ensureAdminUser);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && session) {
      navigate({ to: lastRoute() });
    }
  }, [loading, session, navigate]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;
    setBusy(true);
    try {
      // Try signing in first. Resetting the admin password on every unlock
      // revokes sessions on other devices, so only do it if sign-in fails.
      let { error } = await supabase.auth.signInWithPassword({
        email: ADMIN_EMAIL,
        password,
      });
      if (error) {
        await ensureAdmin();
        ({ error } = await supabase.auth.signInWithPassword({
          email: ADMIN_EMAIL,
          password,
        }));
      }
      if (error) {
        toast.error("Incorrect passcode.");
        setBusy(false);
        return;
      }
      // onAuthStateChange + the effect above will route to the dashboard.
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-background">
      <div className="pointer-events-none absolute inset-0 bg-hero-glow" />
      <div className="pointer-events-none absolute inset-0 grid-pattern opacity-[0.35]" />

      <div className="relative mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
        <div className="glass rounded-3xl p-7 shadow-elegant sm:p-9">
          <div className="mb-7 flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-primary">
              <Leaf className="h-5 w-5 text-primary-foreground" />
            </span>
            <span className="font-display text-lg font-bold">
              Green<span className="text-emerald">Reach</span>
            </span>
          </div>

          <h1 className="font-display text-2xl font-bold">Enter your passcode</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            This is your private outreach CRM. Everything saves to one profile.
          </p>

          <form onSubmit={handleUnlock} className="mt-6 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="password">Passcode</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="password"
                  type="password"
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="pl-9"
                  required
                />
              </div>
            </div>

            <Button
              type="submit"
              variant="hero"
              className="w-full"
              disabled={busy || !password.trim()}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Unlock"}
            </Button>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          Private workspace · access restricted to the account owner.
        </p>
      </div>
    </div>
  );
}
