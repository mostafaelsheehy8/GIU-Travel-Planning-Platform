"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/use-require-auth";

/**
 * Opens Member 3's booking page. `/flights/[id]/book` is not a protected
 * area, so a guest is sent to login first and then lands on the booking
 * page itself, without a second click (ACC-10).
 * The backend still refuses guests and unbookable flights.
 */
export function BookButton({
  href,
  disabled,
  children = "Book",
  label,
  className,
}: {
  href: string;
  disabled?: boolean;
  children?: React.ReactNode;
  /** Accessible name when the visible text is not enough, e.g. "Book Economy". */
  label?: string;
  className?: string;
}) {
  const router = useRouter();
  const requireAuth = useRequireAuth();
  return (
    <Button
      type="button"
      disabled={disabled}
      aria-label={label}
      className={className}
      onClick={() => requireAuth(() => router.push(href), href)}
    >
      {children}
    </Button>
  );
}
