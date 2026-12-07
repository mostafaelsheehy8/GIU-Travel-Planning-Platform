"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog, CONFIRM_BODY } from "@/components/shared/confirm-dialog";
import { ErrorState } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import type { CancellationQuote } from "@/lib/flight-bookings/types";
import { formatFlightMoney } from "@/lib/flight-bookings/types";

export function CancelFlightBooking({
  bookingId,
  roundTrip,
}: {
  bookingId: string;
  roundTrip: boolean;
}) {
  const router = useRouter();
  const [quote, setQuote] = useState<CancellationQuote | null>(null);
  const [quoteError, setQuoteError] = useState<unknown>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [open, setOpen] = useState(false);
  // Set when a cancel attempt failed (e.g. the trip was cancelled elsewhere),
  // so closing the dialog reloads the trip instead of showing stale data.
  const [failed, setFailed] = useState(false);

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next && failed) {
      setFailed(false);
      router.refresh();
    }
  }

  async function reviewCancellation() {
    setLoadingQuote(true);
    setQuoteError(null);
    try {
      const result = await apiFetch<CancellationQuote>(
        `/api/flight-bookings/${bookingId}/cancellation-quote`,
      );
      setQuote(result);
      setOpen(true);
    } catch (error) {
      setQuoteError(error);
    } finally {
      setLoadingQuote(false);
    }
  }

  return (
    <div className="grid justify-items-start gap-3">
      <Button
        variant="destructive"
        onClick={() => void reviewCancellation()}
        disabled={loadingQuote}
      >
        {loadingQuote ? "Getting refund quote…" : "Cancel trip"}
      </Button>
      {quoteError !== null && (
        <ErrorState
          title="Could not get the cancellation quote"
          error={quoteError}
          onRetry={() => void reviewCancellation()}
        />
      )}
      {quote && (
        <ConfirmDialog
          open={open}
          onOpenChange={changeOpen}
          title="Cancel this flight trip?"
          description={
            <span>
              The estimated refund is{" "}
              <strong>
                {formatFlightMoney(quote.refundAmount, quote.currency)}
              </strong>{" "}
              ({quote.refundPercent}% of{" "}
              {formatFlightMoney(quote.totalPaid, quote.currency)}).
              {roundTrip && " Both flights of this round trip will be cancelled."}
            </span>
          }
          confirmLabel="Cancel trip"
          cancelLabel="Keep trip"
          onConfirm={async () => {
            try {
              await apiFetch(`/api/flight-bookings/${bookingId}/cancel`, {
                method: "POST",
                json: CONFIRM_BODY,
              });
            } catch (error) {
              setFailed(true);
              throw error; // ConfirmDialog shows the API message
            }
            toast.success("Your flight trip was cancelled.");
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
