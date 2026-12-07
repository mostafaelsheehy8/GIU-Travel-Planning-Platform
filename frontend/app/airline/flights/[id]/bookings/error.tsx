"use client";

import { ErrorState } from "@/components/shared/feedback";

export default function AirlineBookingsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-5xl py-6">
      <ErrorState title="Could not load flight bookings" error={error} onRetry={reset} />
    </div>
  );
}
