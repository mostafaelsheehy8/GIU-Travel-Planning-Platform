"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { loginHref } from "@/lib/auth/roles";

/**
 * ACC-10: a guest who tries to book, review, post, like, comment or report is
 * sent to login and comes back to the same page afterwards.
 *
 *   const requireAuth = useRequireAuth();
 *   <Button onClick={() => requireAuth(() => setBookingOpen(true))}>Book</Button>
 *
 * When the action opens another page, pass that page as `next`, so the guest
 * lands there after login instead of having to click again:
 *
 *   requireAuth(() => router.push(href), href)
 *
 * Returns true when the action ran. The backend still refuses guests (401).
 */
export function useRequireAuth() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();

  return useCallback(
    (action?: () => void, next?: string): boolean => {
      // Still checking the session: do nothing rather than send a signed-in user to login.
      if (loading) return false;
      if (user) {
        action?.();
        return true;
      }
      const query = search.toString();
      router.push(loginHref(next ?? (query ? `${pathname}?${query}` : pathname)));
      return false;
    },
    [user, loading, router, pathname, search],
  );
}
