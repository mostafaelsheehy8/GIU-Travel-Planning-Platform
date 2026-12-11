"use client";

import { ErrorState } from "@/components/shared/feedback";

export default function MyBookingsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-4xl py-6">
      <ErrorState title="Could not load your flight bookings" error={error} onRetry={reset} />
    </div>
  );
}
