"use client";

import { useRouter } from "next/navigation";
import { ErrorState } from "@/components/shared/feedback";

/**
 * ITN-18: the summary could not be built. A 503 means a conversion was needed
 * and no exchange rates are available (the API is down and none are cached);
 * picking a currency every cost is in needs no conversion.
 */
export function BudgetUnavailable({ status, message }: { status: number; message: string }) {
  const router = useRouter();
  const ratesDown = status === 503;
  return (
    <ErrorState
      title={ratesDown ? "Exchange rates are unavailable right now" : "The budget could not load"}
      message={
        ratesDown
          ? "Try again in a moment. To see the totals now, pick a currency all your costs are in."
          : message
      }
      onRetry={() => router.refresh()}
    />
  );
}
