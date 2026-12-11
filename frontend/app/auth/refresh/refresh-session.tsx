"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { refreshOnce } from "@/lib/api/client";
import { loginHref, safeNext } from "@/lib/auth/roles";

export function RefreshSession() {
  const router = useRouter();
  const params = useSearchParams();
  const { reload } = useAuth();

  useEffect(() => {
    const next = safeNext(params.get("next")) ?? "/";
    let cancelled = false;
    // Shared with apiFetch: the navbar's /api/auth/me may be refreshing too.
    void refreshOnce().then(async (ok) => {
      if (cancelled) return;
      if (ok) {
        // The navbar may have loaded as a guest before the refresh finished.
        await reload();
        router.replace(next);
        router.refresh();
      } else {
        router.replace(loginHref(next));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [params, router, reload]);

  return null;
}
