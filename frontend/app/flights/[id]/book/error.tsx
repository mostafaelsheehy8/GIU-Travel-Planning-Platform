"use client";

import { ErrorState } from "@/components/shared/feedback";

export default function BookFlightError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-3xl py-6">
      <ErrorState
        title="Could not load the booking form"
        error={error}
        message="The flight could not be loaded. Check your connection and try again."
        onRetry={reset}
      />
    </div>
  );
}
