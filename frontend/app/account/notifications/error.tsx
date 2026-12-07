"use client";

import { useRouter } from "next/navigation";
import { startTransition } from "react";
import { ErrorState } from "@/components/shared/feedback";

/**
 * The notifications could not load. Retry fetches the page again on the
 * server: reset() alone would only re-render the old error.
 */
export default function NotificationsError({ reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-3xl py-6">
      <ErrorState
        title="Your notifications could not load"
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
