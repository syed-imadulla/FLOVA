import { createContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { getSession, onAuthChange } from "../services/auth";

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  loading: boolean;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    let hadSession = false;

    // Fetch active session on mount
    getSession()
      .then((initialSession) => {
        if (!mounted) return;
        if (initialSession) hadSession = true;
        setSession(initialSession);
        setUser(initialSession?.user ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (!mounted) return;
        setSession(null);
        setUser(null);
        setLoading(false);
      });

    // Subscribe to session changes (login, logout, token refresh)
    const unsubscribe = onAuthChange((newSession) => {
      if (!mounted) return;
      if (newSession) {
        hadSession = true;
      } else if (hadSession) {
        // A real sign-out (not the "no session yet" event at page load). Loaded on demand: the
        // assistant and its engine are not part of the website's first download.
        hadSession = false;
        void import("../ai/sessionContext").then((m) => m.clearAssistantSession());
      }
      setSession(newSession);
      setUser(newSession?.user ?? null);
      setLoading(false);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  return (
    <AuthContext.Provider value={{ session, user, loading }}>
      {children}
    </AuthContext.Provider>
  );
}
