import { BedDouble, Plane, Ticket } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { formatCalendarDate, formatDay } from "@/lib/itineraries/format";
import { formatItineraryMoney } from "@/lib/itineraries/money";
import type { BookingLink } from "@/lib/itineraries/types";
import { LinkBookingDialog } from "./link-booking-dialog";
import { UnlinkBookingButton } from "./unlink-booking-button";

/**
 * The editor's "Bookings" tab (ITN-27, Bonus): the flights and hotel stays
 * linked to the itinerary, in day order, as the backend reads them again
 * from each booking. A counted booking is in the budget (hotel under
 * accommodation, flight under intercity transport); one that is no longer
 * Confirmed or Completed stays listed but no longer counts.
 */
export function BookingsSection({
  itineraryId,
  links,
}: {
  itineraryId: string;
  links: BookingLink[];
}) {
  const linkedReferences = links
    .map((l) => l.reference)
    .filter((r): r is string => r !== null);

  return (
    <section aria-labelledby="bookings-heading" className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-1">
          <h2
            id="bookings-heading"
            className="text-lg font-semibold tracking-tight"
          >
            Bookings
          </h2>
          <p className="text-sm text-muted-foreground">
            Linked bookings count in the budget at what you paid.
          </p>
        </div>
        <LinkBookingDialog
          itineraryId={itineraryId}
          linkedReferences={linkedReferences}
        />
      </div>

      {links.length === 0 ? (
        <EmptyState
          icon={Ticket}
          title="No bookings linked yet"
          description="Link a flight or hotel you booked, and it appears on its day and in the budget."
        />
      ) : (
        <ul className="grid gap-2">
          {links.map((link) => {
            const Icon = link.type === "flight" ? Plane : BedDouble;
            const title = link.hotel
              ? link.hotel.hotelName
              : link.flight
                ? `Flight ${link.flight.flightNumbers.join(", ")}`
                : `Booked ${link.type} (no longer available)`;
            return (
              <li
                key={link.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
              >
                <span className="flex min-w-0 items-start gap-2">
                  <Icon
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                  />
                  <span className="grid min-w-0 gap-0.5">
                    <span className="font-medium break-words">
                      {title}
                      {link.reference && (
                        <span className="ml-1.5 text-sm font-normal text-muted-foreground">
                          {link.reference}
                        </span>
                      )}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      Day {link.dayNumber} · {formatDay(link.date)}
                      {link.hotel && (
                        <> · until {formatCalendarDate(link.hotel.checkOut)}</>
                      )}
                      {link.flight?.returnDate && (
                        <>
                          {" "}
                          · returns {formatCalendarDate(link.flight.returnDate)}
                          {link.flight.returnDayNumber !== null && (
                            <> (day {link.flight.returnDayNumber})</>
                          )}
                        </>
                      )}
                    </span>
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  {link.amount && (
                    <span className="text-sm tabular-nums">
                      {formatItineraryMoney(
                        link.amount.amount,
                        link.amount.currency,
                      )}
                    </span>
                  )}
                  <Badge variant={link.counted ? "secondary" : "destructive"}>
                    {link.counted
                      ? link.status
                      : `${link.status} · not counted`}
                  </Badge>
                  <UnlinkBookingButton
                    itineraryId={itineraryId}
                    linkId={link.id}
                    title={title}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
