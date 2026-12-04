"use client";

import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/utils";

/**
 * GEN-16: loading, success and error feedback, the same on every page.
 * All three stack on mobile and fit tablet and desktop widths.
 */

/** Skeleton rows while data loads. Use in `loading.tsx` or while a client fetch runs. */
export function LoadingState({
  rows = 3,
  label = "Loading",
  className,
}: {
  rows?: number;
  /** Read by screen readers. */
  label?: string;
  className?: string;
}) {
  return (
    <div role="status" aria-label={label} className={cn("grid gap-3", className)}>
      <Skeleton className="h-6 w-2/3 max-w-xs" />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-16 w-full" />
      ))}
    </div>
  );
}

/** A small inline spinner with text, e.g. inside a button or next to a list. */
export function Spinner({ label = "Loading…", className }: { label?: string; className?: string }) {
  return (
    <span role="status" className={cn("inline-flex items-center gap-2 text-sm text-muted-foreground", className)}>
      <Loader2 aria-hidden className="size-4 animate-spin" />
      {label}
    </span>
  );
}

/**
 * The page or section could not load. Shows the API's message (or a safe
 * default) and a way to recover.
 *
 *   <ErrorState error={error} onRetry={() => void load()} />
 */
export function ErrorState({
  title = "Something went wrong",
  error,
  message,
  onRetry,
  retryLabel = "Try again",
  className,
}: {
  title?: string;
  /** A thrown value; its message is shown. */
  error?: unknown;
  /** Overrides the message taken from `error`. */
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  const text = message ?? (error !== undefined ? errorMessage(error) : "Please try again.");
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 sm:flex-row sm:items-center",
        className,
      )}
    >
      <AlertCircle aria-hidden className="size-5 shrink-0 text-destructive" />
      <div className="grid flex-1 gap-0.5">
        <p className="font-medium text-destructive">{title}</p>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="w-full sm:w-auto">
          {retryLabel}
        </Button>
      )}
    </div>
  );
}

/**
 * An action worked. Inline, for a message that should stay on the page; for
 * a short notice use `toast.success(...)` from `sonner` instead.
 */
export function SuccessMessage({
  children,
  action,
  className,
}: {
  children: React.ReactNode;
  /** Optional next step, e.g. a link to the new booking. */
  action?: React.ReactNode;
  className?: string;
}) {
  if (!children) return null;
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col items-start gap-3 rounded-xl border border-emerald-600/30 bg-emerald-600/10 p-4 text-sm text-emerald-800 sm:flex-row sm:items-center dark:text-emerald-300",
        className,
      )}
    >
      <CheckCircle2 aria-hidden className="size-5 shrink-0" />
      <div className="flex-1">{children}</div>
      {action}
    </div>
  );
}
