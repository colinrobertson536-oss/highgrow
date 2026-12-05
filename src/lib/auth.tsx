import { createContext, useContext, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { LOCAL_SESSION, LOCAL_USER } from "@/integrations/local-db/local-user";

// The desktop app has one local user and no sign-in. This keeps the shape the
// rest of the app expects from the old hosted version.
type AuthContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  signOut: () => Promise<void>;
};

const value: AuthContextValue = {
  session: LOCAL_SESSION,
  user: LOCAL_USER,
  loading: false,
  signOut: async () => {},
};

const AuthContext = createContext<AuthContextValue>(value);

export function AuthProvider({ children }: { children: ReactNode }) {
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
