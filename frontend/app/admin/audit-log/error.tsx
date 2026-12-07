"use client";

import { useRouter } from "next/navigation";
import { startTransition } from "react";
import { ErrorState } from "@/components/shared/feedback";

/**
 * The audit log could not load. Retry fetches the page again on the server:
 * reset() alone would only re-render the old error.
 */
export default function AuditLogError({ reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  return (
    <ErrorState
      title="The audit log could not load"
      message="Please check your connection and try again."
      onRetry={() =>
        startTransition(() => {
          router.refresh();
          reset();
        })
      }
    />
  );
}
