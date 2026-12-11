"use client";

import { useRouter } from "next/navigation";
import { CONFIRM_BODY, ConfirmDialog } from "@/components/shared/confirm-dialog";
import { apiFetch } from "@/lib/api/client";

/**
 * FLT-06 with GEN-03: cancel the flight after a confirmation,
 * `POST /api/flights/:id/cancel` with `{ confirm: true }`. The API cancels
 * every confirmed booking with a full refund and notifies the passengers.
 *
 * On success the page reloads with `?<resultParam>=<cancelledCount>`, so the
 * result survives the refresh. If the API fails, the dialog stays open with
 * its message.
 *
 * The same call finishes a cancellation that stopped halfway (the flight is
 * already Cancelled but some bookings or refunds were not done): the API only
 * does what is left, so nobody is refunded or notified twice. The texts and
 * `resultParam` are props for that case; their defaults are the first cancel.
 */
export function CancelFlightButton({
  flightId,
  flightNumber,
  trigger = "Cancel flight",
  title = `Cancel flight ${flightNumber}?`,
  description = "This cannot be undone. Every confirmed booking is cancelled with a full refund, and the passengers are notified. The flight stops appearing in search.",
  confirmLabel = "Cancel flight",
  pendingLabel = "Cancelling…",
  cancelLabel = "Keep flight",
  resultParam = "cancelled",
}: {
  flightId: string;
  flightNumber: string;
  trigger?: string;
  title?: string;
  description?: string;
  confirmLabel?: string;
  pendingLabel?: string;
  cancelLabel?: string;
  /** Query parameter the page reads after success, set to cancelledCount. */
  resultParam?: string;
}) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={trigger}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      pendingLabel={pendingLabel}
      cancelLabel={cancelLabel}
      onConfirm={async () => {
        const result = await apiFetch<{ cancelledCount: number }>(`/api/flights/${flightId}/cancel`, {
          method: "POST",
          json: CONFIRM_BODY,
        });
        const query = new URLSearchParams({ [resultParam]: String(result.cancelledCount) });
        router.replace(`/airline/flights/${flightId}?${query}`);
        router.refresh();
      }}
    />
  );
}
