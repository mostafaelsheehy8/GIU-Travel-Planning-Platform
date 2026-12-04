"use client";

import { useRouter } from "next/navigation";
import { startTransition } from "react";
import { ErrorState } from "@/components/shared/feedback";

/**
 * My itineraries or the editor could not load (backend down, or an API
 * error). Retry fetches the page again on the server: reset() alone would
 * only re-render the old error.
 */
export default function MyItinerariesError({ reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-3xl py-6">
      <ErrorState
        title="This page could not load"
        message="Please check your connection and try again."
        onRetry={() =>
          startTransition(() => {
            router.refresh();
            reset();
          })
        }
      />
    </div>
  );
}
