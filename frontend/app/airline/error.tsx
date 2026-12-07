"use client";

import { ErrorState } from "@/components/shared/feedback";

/**
 * An /airline page could not render, e.g. the API is down (GEN-16). Pages
 * under /airline without their own error.tsx fall back to this one, so the
 * wording stays general.
 */
export default function AirlineError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorState title="We could not load this page" error={error} onRetry={reset} />;
}
