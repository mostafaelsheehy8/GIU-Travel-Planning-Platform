import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { CancelReservation } from "@/components/hotels/cancel-reservation";
import { CancellationPolicy } from "@/components/hotels/cancellation-policy";
import { RefreshButton } from "@/components/hotels/refresh-button";
import { guestsText, ReservationStatusBadge } from "@/components/hotels/reservation-status";
import { RetryRefund } from "@/components/hotels/retry-refund";
import { ReviewSection } from "@/components/hotels/review-form";
import { SuccessMessage } from "@/components/shared/feedback";
import { RefundStatus } from "@/components/shared/refund-status";
import { buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import { Role } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";
import { formatDateTime, formatMoney } from "@/lib/format";
import type { CancellationQuote, HotelReservationDetails, MyHotelReview } from "@/lib/hotels/booking";
import { formatDay, todayInCairo } from "@/lib/hotels/dates";

export const metadata: Metadata = { title: "Reservation" };

/** The API's answer, or null for the given "expected" statuses (404 no review, 409 cannot cancel). */
async function optional<T>(path: string, nullOn: number[]): Promise<T | null> {
  try {
    return await serverFetch<T>(path);
  } catch (err) {
    if (err instanceof ApiError && nullOn.includes(err.status)) return null;
    throw err;
  }
}

/**
 * HTL-20, HTL-21, HTL-23, and HTL-17's confirmation page (Member 6's payment
 * page returns here). Dynamic SSR: the reservation belongs to the signed-in
 * user and its status changes with payment, cancellation and completion, so
 * it is read per request. Cancelling and the review form are Client
 * Components that refresh this page when they succeed.
 */
export default async function ReservationPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser([Role.USER]);
  const { id } = await params;

  let r: HotelReservationDetails;
  try {
    r = await serverFetch<HotelReservationDetails>(`/api/hotel-bookings/${id}`);
  } catch (err) {
    // Not found, another user's, an expired hold or an invalid id.
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }

  // HTL-23: a stay can be reviewed once its check-out date has passed. The
  // daily job marks it Completed at 00:05 Cairo time; until then it is still
  // Confirmed, but the API already accepts the review (and completes it).
  const ended = r.status === "Completed" || (r.status === "Confirmed" && r.checkOut < todayInCairo());
  const [quote, review] = await Promise.all([
    // Only a Confirmed stay before its check-in date can be cancelled (409 otherwise).
    r.status === "Confirmed" && !ended
      ? optional<CancellationQuote>(`/api/hotel-bookings/${id}/cancellation-quote`, [409])
      : null,
    ended ? optional<MyHotelReview>(`/api/hotel-bookings/${id}/review`, [404]) : null,
  ]);
  const payHref = `/pay/hotel/${r.id}?returnTo=${encodeURIComponent(`/account/reservations/${r.id}`)}`;
  // HTL-21: owed money, but the refund is missing or failed, so offer a retry.
  const canRetryRefund =
    r.status === "Cancelled" && (r.refundAmount ?? 0) > 0 && (r.refund === null || r.refund.status === "Failed");

  return (
    <div className="mx-auto grid max-w-3xl gap-4 py-6">
      <Link href="/account/reservations" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft aria-hidden className="size-4" /> My reservations
      </Link>

      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          <Link href={`/hotels/${r.hotelId}`} className="hover:underline">{r.hotelName}</Link>
        </h1>
        <ReservationStatusBadge status={r.status} />
      </header>

      {/* HTL-17: the confirmation shown after payment. */}
      {r.status === "Confirmed" && (
        <SuccessMessage>
          Your reservation is confirmed. Booking reference <strong>{r.reference}</strong>.
        </SuccessMessage>
      )}
      {r.status === "Pending Payment" && (
        <div role="status" className="grid gap-2 rounded-xl border bg-muted p-4 text-sm sm:flex sm:items-center sm:justify-between">
          <span>
            Your rooms are held until <strong>{r.holdExpiresAt ? formatDateTime(r.holdExpiresAt) : "the hold ends"}</strong>.
            If you have just paid, the confirmation can take a moment.
          </span>
          <span className="flex gap-2">
            <RefreshButton />
            <Link href={payHref} className={buttonVariants({ size: "sm" })}>Pay now</Link>
          </span>
        </div>
      )}
      {r.status === "Cancelled" && (
        <section aria-label="Cancellation" className="grid gap-2 rounded-xl border p-4 text-sm">
          <p>Cancelled{r.cancelledAt ? ` on ${formatDateTime(r.cancelledAt)}` : ""}.</p>
          {/* PAY-03: Member 6's shared refund status (Pending, Refunded, Failed). */}
          {r.refund ? <RefundStatus refund={r.refund} /> : <p className="text-muted-foreground">No refund has been issued.</p>}
          {canRetryRefund && (
            <>
              <p>
                You are owed <strong>{formatMoney(r.refundAmount ?? 0, r.currency)}</strong>, but the refund did not go
                through.
              </p>
              <RetryRefund reservationId={r.id} amount={r.refundAmount ?? 0} currency={r.currency} />
            </>
          )}
        </section>
      )}

      <section aria-label="Stay" className="grid gap-1 rounded-xl border p-4 text-sm">
        <p>
          <strong>{formatDay(r.checkIn)}</strong> to <strong>{formatDay(r.checkOut)}</strong> · {r.nights}{" "}
          {r.nights === 1 ? "night" : "nights"}
        </p>
        <p className="text-muted-foreground">
          Check-in from {r.policy.checkInTime ?? "the hotel's usual time"} · check-out by{" "}
          {r.policy.checkOutTime ?? "the hotel's usual time"}
        </p>
        {r.reference && <p>Reference <strong>{r.reference}</strong></p>}
      </section>

      <section aria-labelledby="rooms-title" className="grid gap-2">
        <h2 id="rooms-title" className="font-medium">Rooms</h2>
        <ul className="grid gap-2">
          {r.rooms.map((room) => (
            <li key={room.roomId} className="flex flex-wrap justify-between gap-2 rounded-xl border p-3 text-sm">
              <span>
                <strong>{room.type} · Room {room.name}</strong>
                <br />
                {guestsText(room.adults, room.childAges)}
              </span>
              <span className="text-muted-foreground">{formatMoney(room.pricePerNight, r.currency)} per night</span>
            </li>
          ))}
        </ul>
        <p className="text-right text-lg font-semibold">Total {formatMoney(r.totalAmount, r.currency)}</p>
      </section>

      {r.status === "Confirmed" && !ended && (
        <>
          <section aria-labelledby="policy-title" className="grid gap-2 rounded-xl border p-4">
            <h2 id="policy-title" className="font-medium">Cancellation policy (as when you booked)</h2>
            <CancellationPolicy tiers={r.policy.cancellationTiers} />
          </section>
          {quote ? (
            <CancelReservation reservation={r} quote={quote} />
          ) : (
            <p className="text-sm text-muted-foreground">This reservation can no longer be cancelled: the check-in date has been reached.</p>
          )}
        </>
      )}

      {ended && (
        <section aria-labelledby="review-title" className="grid gap-3 rounded-xl border p-4">
          <h2 id="review-title" className="font-medium">{review ? "Your review" : "How was your stay?"}</h2>
          {/* Remounts with fresh state after the review is saved or deleted. */}
          <ReviewSection key={review?.updatedAt ?? "none"} reservationId={r.id} review={review} />
        </section>
      )}
    </div>
  );
}
