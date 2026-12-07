"use client";

import Link from "next/link";
import { ErrorState } from "@/components/shared/feedback";

/** The flight could not be loaded, e.g. the API is down (GEN-16). */
export default function FlightError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto grid max-w-5xl gap-3 py-6">
      <ErrorState title="We could not load this flight" error={error} onRetry={reset} />
      <Link href="/flights" className="text-sm text-primary hover:underline">Back to flight search</Link>
    </div>
  );
}
