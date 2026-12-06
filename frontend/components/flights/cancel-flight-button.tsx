"use client";

import { useRouter } from "next/navigation";
import { CONFIRM_BODY, ConfirmDialog } from "@/components/shared/confirm-dialog";
import { apiFetch } from "@/lib/api/client";

/**
 * FLT-06 with GEN-03: cancel the flight after a confirmation,
 * `POST /api/flights/:id/cancel` with `{ confirm: true }`. The API cancels
 * every confirmed booking with a full refund and notifies the passengers.
 *
 * On success the page reloads with `?cancelled=<cancelledCount>`, so the
 * number survives the refresh (the cancelled flight is read-only and this
 * button is no longer shown). If the API fails, the dialog stays open with
 * its message.
 */
export function CancelFlightButton({ flightId, flightNumber }: { flightId: string; flightNumber: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger="Cancel flight"
      title={`Cancel flight ${flightNumber}?`}
      description="This cannot be undone. Every confirmed booking is cancelled with a full refund, and the passengers are notified. The flight stops appearing in search."
      confirmLabel="Cancel flight"
      pendingLabel="Cancelling…"
      cancelLabel="Keep flight"
      onConfirm={async () => {
        const result = await apiFetch<{ cancelledCount: number }>(`/api/flights/${flightId}/cancel`, {
          method: "POST",
          json: CONFIRM_BODY,
        });
        router.replace(`/airline/flights/${flightId}?cancelled=${result.cancelledCount}`);
        router.refresh();
      }}
    />
  );
}
