"use client";

import { ErrorState } from "@/components/shared/feedback";

/** The flights page could not render, e.g. the API is down (GEN-16). */
export default function FlightsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-5xl py-6">
      <ErrorState title="We could not load flights" error={error} onRetry={reset} />
    </div>
  );
}
