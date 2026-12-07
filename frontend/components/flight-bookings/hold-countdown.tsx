"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Milliseconds left until `until`, updated every second; null before the
 * first browser tick, so the server and the browser render the same HTML.
 * TODO: switch to Member 6's useCountdown (components/payments) once
 * feature/PAY-01-payment-page is merged; it has the same behaviour.
 */
export function useHoldCountdown(until: string): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  if (now === null) return null;
  const end = Date.parse(until);
  return Number.isNaN(end) ? null : Math.max(0, end - now);
}

/** 547000 -> "9:07". */
export function formatHold(ms: number): string {
  const total = Math.ceil(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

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
  const left = useHoldCountdown(until);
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
      {expired ? "Your hold has expired" : <>Seats held for {formatHold(left)}</>}
    </p>
  );
}
