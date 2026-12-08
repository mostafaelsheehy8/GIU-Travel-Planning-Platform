"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { formatCountdown, useCountdown } from "@/components/payments/use-countdown";
import { cn } from "@/lib/utils";

/**
 * FLT-22: the 10-minute hold on a Pending Payment booking. Calls `onExpire`
 * once when it reaches 0 (the backend then expires the booking and frees
 * the seats).
 */
export function HoldCountdown({
  until,
  onExpire,
  className,
}: {
  until: string;
  onExpire?: () => void;
  className?: string;
}) {
  // Member 6's shared timer. It already counts during the server render, which
  // would differ from the browser's first render by the time the page took to
  // arrive (a hydration mismatch), so nothing is shown until the page runs in
  // the browser. An ended hold is still reported on that first browser render.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const remaining = useCountdown(until);
  const left = mounted ? remaining : null;
  const expired = left === 0;
  useEffect(() => {
    if (expired) onExpire?.();
  }, [expired, onExpire]);

  if (left === null) return null;
  const urgent = left < 60_000;
  return (
    <p
      role="timer"
      aria-live={urgent ? "assertive" : "off"}
      className={cn(
        "inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium",
        expired
          ? "border-destructive/40 bg-destructive/5 text-destructive"
          : urgent
            ? "border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300"
            : "bg-muted/50",
        className,
      )}
    >
      <Clock aria-hidden className="size-4" />
      {expired ? "Your hold has expired" : <>Seats held for {formatCountdown(left)}</>}
    </p>
  );
}
