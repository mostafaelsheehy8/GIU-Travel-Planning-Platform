"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CONFIRM_BODY, ConfirmDialog } from "@/components/shared/confirm-dialog";
import { apiFetch } from "@/lib/api/client";
import { formatMoney } from "@/lib/format";
import type { CancellationQuote, HotelReservationDetails } from "@/lib/hotels/booking";

/**
 * HTL-21: cancel the whole reservation. The refund shown is the API's quote
 * (the tiers copied at booking time); the dialog asks before anything
 * happens (GEN-03), and the backend requires { confirm: true }.
 */
export function CancelReservation({
  reservation,
  quote,
}: {
  reservation: Pick<HotelReservationDetails, "id" | "hotelName">;
  quote: CancellationQuote;
}) {
  const router = useRouter();
  const refund =
    quote.refundAmount > 0
      ? `You will get ${formatMoney(quote.refundAmount, quote.currency)} back (${quote.refundPercent}%).`
      : "You will not get any money back.";

  return (
    <section aria-labelledby="cancel-title" className="grid gap-2 rounded-xl border p-4">
      <h2 id="cancel-title" className="font-medium">Cancel this reservation</h2>
      <p className="text-sm">
        {quote.daysBeforeCheckIn} {quote.daysBeforeCheckIn === 1 ? "day" : "days"} before check-in: {refund}
      </p>
      <p className="text-sm text-muted-foreground">All rooms are cancelled together; you cannot cancel only some of them.</p>
      <ConfirmDialog
        trigger="Cancel reservation"
        triggerClassName="w-fit"
        title={`Cancel your stay at ${reservation.hotelName}?`}
        description={`${refund} This cannot be undone.`}
        confirmLabel="Cancel reservation"
        pendingLabel="Cancelling…"
        cancelLabel="Keep reservation"
        onConfirm={async () => {
          try {
            await apiFetch(`/api/hotel-bookings/${reservation.id}/cancel`, { method: "POST", json: CONFIRM_BODY });
          } catch (err) {
            // If the refund failed, the reservation is still cancelled (calling
            // cancel again retries the refund), so show the new status too.
            router.refresh();
            throw err;
          }
          toast.success("Your reservation is cancelled.");
          router.refresh();
        }}
      />
    </section>
  );
}
