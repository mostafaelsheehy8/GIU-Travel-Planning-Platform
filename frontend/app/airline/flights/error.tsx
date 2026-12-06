"use client";

import { ErrorState } from "@/components/shared/feedback";

/**
 * A /airline/flights page could not load, e.g. the API is down (GEN-16).
 * Nested pages without their own error.tsx use it too, so the wording stays
 * general.
 */
export default function AirlineFlightsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorState title="We could not load the flights" error={error} onRetry={reset} />;
}
