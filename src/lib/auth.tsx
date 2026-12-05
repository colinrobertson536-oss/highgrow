import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue>({
  session: null,
  user: null,
  loading: true,
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Register the listener first to avoid missing events.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      // Never drop the local session just because a refresh call failed
      // (offline / flaky network) — only an explicit sign-out clears it.
      if (!nextSession && event === "TOKEN_REFRESHED") return;
      setSession(nextSession);
      setLoading(false);
    });

    supabase.auth.getSession().then(async ({ data }) => {
      // Legacy guest sessions must not linger — everything now lives on the
      // single admin profile, so drop anonymous sessions and show the gate.
      if (data.session?.user?.is_anonymous) {
        await supabase.auth.signOut();
        setSession(null);
        setLoading(false);
        return;
      }
      setSession(data.session);
      setLoading(false);
    });

    // Keep the session warm when the tab comes back after being idle. If the
    // stored access token has gone stale, refresh it rather than dropping the
    // user back to the passcode gate.
    const revive = () => {
      if (document.visibilityState !== "visible") return;
      supabase.auth.getSession().then(async ({ data }) => {
        if (data.session) {
          setSession(data.session);
          const expiresAt = (data.session.expires_at ?? 0) * 1000;
          if (expiresAt && expiresAt - Date.now() < 60_000) {
            const { data: refreshed } = await supabase.auth.refreshSession();
            if (refreshed.session) setSession(refreshed.session);
          }
          return;
        }
        const { data: refreshed } = await supabase.auth.refreshSession();
        if (refreshed.session) setSession(refreshed.session);
      });
    };
    document.addEventListener("visibilitychange", revive);
    window.addEventListener("online", revive);

    return () => {
      subscription.unsubscribe();
      document.removeEventListener("visibilitychange", revive);
      window.removeEventListener("online", revive);
    };
  }, []);

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ session, user: session?.user ?? null, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
