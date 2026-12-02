"use client";

import { useAuth } from "@/components/auth/auth-provider";
import { Role } from "@/lib/api/types";
import { ResendVerificationButton } from "./resend-verification-button";

/**
 * ACC-02: a registered user who has not verified their email cannot book, so
 * say so on every page, with a way to get a new link.
 */
export function VerifyEmailBanner() {
  const { user } = useAuth();
  if (!user || user.emailVerified || user.role !== Role.USER) return null;
  return (
    <div role="status" className="border-b bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2 text-sm">
        <span className="flex-1">
          Verify your email to book flights and hotels. We sent a link to {user.email}.
        </span>
        <ResendVerificationButton size="sm" />
      </div>
    </div>
  );
}
