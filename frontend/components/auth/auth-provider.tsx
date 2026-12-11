"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { apiFetch } from "@/lib/api/client";
import type { CurrentUser } from "@/lib/api/types";

interface AuthState {
  /** Null for a guest, and while `loading`. */
  user: CurrentUser | null;
  /** True until the first /api/auth/me answer. */
  loading: boolean;
  /** Re-reads /api/auth/me, e.g. after a profile change. */
  reload: () => Promise<void>;
  /** Saves the user returned by login, then re-renders server components. */
  signedIn: (user: CurrentUser) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

/**
 * Loads the user in the browser, so the root layout never reads cookies and
 * public pages can stay static or ISR (spec section 9). Protected areas still
 * check the user on the server in their own layouts (lib/auth/require.ts).
 * apiFetch refreshes an expired access cookie on the way.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      setUser(await apiFetch<CurrentUser>("/api/auth/me"));
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const signedIn = useCallback(
    (next: CurrentUser) => {
      setUser(next);
      setLoading(false);
      router.refresh();
    },
    [router],
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      router.push("/");
      router.refresh();
    }
  }, [router]);

  const value = useMemo(
    () => ({ user, loading, reload, signedIn, logout }),
    [user, loading, reload, signedIn, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
}
