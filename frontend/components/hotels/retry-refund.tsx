"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CONFIRM_BODY, ConfirmDialog } from "@/components/shared/confirm-dialog";
import { apiFetch } from "@/lib/api/client";
import { formatMoney } from "@/lib/format";
import type { HotelReservationDetails } from "@/lib/hotels/booking";

/**
 * HTL-21, PAY-03: a Cancelled reservation was owed a refund, but none was
 * created or it failed. Calling cancel again only retries the refund (the
 * backend's agreed behaviour), so this offers that, after asking first.
 */
export function RetryRefund({ reservationId, amount, currency }: { reservationId: string; amount: number; currency: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger="Retry refund"
      triggerClassName="w-fit"
      title="Try the refund again?"
      description={`We will ask the payment provider again to send ${formatMoney(amount, currency)} back to your card.`}
      confirmLabel="Retry refund"
      pendingLabel="Retrying…"
      cancelLabel="Not now"
      destructive={false}
      onConfirm={async () => {
        let result: HotelReservationDetails;
        try {
          result = await apiFetch<HotelReservationDetails>(`/api/hotel-bookings/${reservationId}/cancel`, {
            method: "POST",
            json: CONFIRM_BODY,
          });
        } finally {
          // Show the refund's new status either way.
          router.refresh();
        }
        // The backend only retries a refund Stripe never accepted. One that
        // Stripe accepted and then failed comes back unchanged, still Failed:
        // retrying again will not help, so the dialog says so (it stays open
        // and shows this message, like any API error).
        if (result.refund?.status === "Failed") {
          throw new Error(
            "The refund could not be completed. Please contact support with your booking reference so they can return your money.",
          );
        }
        toast.success("The refund was requested again.");
      }}
    />
  );
}
