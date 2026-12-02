"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { loginHref, safeNext } from "@/lib/auth/roles";

export function RefreshSession() {
  const router = useRouter();
  const params = useSearchParams();

  useEffect(() => {
    const next = safeNext(params.get("next")) ?? "/";
    let cancelled = false;
    fetch("/api/auth/refresh", { method: "POST", credentials: "include" })
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          router.replace(next);
          router.refresh();
        } else {
          router.replace(loginHref(next));
        }
      })
      .catch(() => !cancelled && router.replace(loginHref(next)));
    return () => {
      cancelled = true;
    };
  }, [params, router]);

  return null;
}
