"use client";

import { BedDouble, Link2, Plane } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/forms/form-alert";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { Page } from "@/lib/api/types";
import { formatCalendarDate } from "@/lib/itineraries/format";
import { formatItineraryMoney } from "@/lib/itineraries/money";
import type {
  MyFlightBooking,
  MyHotelReservation,
} from "@/lib/itineraries/types";

/** Only these can be linked (the backend answers 409 for the others). */
const LINKABLE = ["Confirmed", "Completed"];

type Choice = {
  type: "flight" | "hotel";
  id: string;
  title: string;
  detail: string;
  linked: boolean;
};

/**
 * ITN-27 (Bonus): link one of the user's own bookings. It lists their flight
 * bookings (Member 3) and hotel reservations (Member 5), upcoming and past,
 * newest first, 10 of each kind per group; only Confirmed and Completed ones
 * can be linked. The backend puts it on the day of its check-in or outbound
 * departure, and says so if the itinerary has no such day.
 */
export function LinkBookingDialog({
  itineraryId,
  linkedReferences,
}: {
  itineraryId: string;
  /** References of the bookings already linked (a link does not show the booking id). */
  linkedReferences: string[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  async function load() {
    setChoices(null);
    setLoadError(null);
    try {
      // shortcut: only page 1 (the newest 10) of each group and kind; add "Show more" if users have more bookings than that.
      const groups = ["Upcoming", "Past"];
      const [flights, hotels] = await Promise.all([
        Promise.all(
          groups.map((g) =>
            apiFetch<Page<MyFlightBooking>>(`/api/flight-bookings?group=${g}`),
          ),
        ),
        Promise.all(
          groups.map((g) =>
            apiFetch<Page<MyHotelReservation>>(
              `/api/hotel-bookings?group=${g}`,
            ),
          ),
        ),
      ]);
      setChoices([
        ...flights
          .flatMap((p) => p.data)
          .filter((b) => LINKABLE.includes(b.status))
          .map((b) => {
            const outbound = b.segments[0]?.flight;
            return {
              type: "flight" as const,
              id: b._id,
              title: [
                `Flight ${outbound?.flightNumber ?? ""}`.trim(),
                b.reference && `(${b.reference})`,
              ]
                .filter(Boolean)
                .join(" "),
              detail: [
                outbound &&
                  `${outbound.departureAirport} → ${outbound.arrivalAirport}`,
                b.roundTripGroupId ? "Round trip" : "One way",
                // The airport's local date: the day the backend links the trip to.
                outbound &&
                  `departs ${formatCalendarDate(outbound.departure.local.slice(0, 10))}`,
                formatItineraryMoney(b.tripTotalAmount, b.currency),
              ]
                .filter(Boolean)
                .join(" · "),
              linked:
                b.reference !== null && linkedReferences.includes(b.reference),
            };
          }),
        ...hotels
          .flatMap((p) => p.data)
          .filter((r) => LINKABLE.includes(r.status))
          .map((r) => ({
            type: "hotel" as const,
            id: r.id,
            title: r.reference
              ? `${r.hotelName} (${r.reference})`
              : r.hotelName,
            detail: `${formatCalendarDate(r.checkIn)} – ${formatCalendarDate(r.checkOut)} · ${formatItineraryMoney(r.totalAmount, r.currency)}`,
            linked:
              r.reference !== null && linkedReferences.includes(r.reference),
          })),
      ]);
    } catch (err) {
      setLoadError(err);
    }
  }

  function changeOpen(next: boolean) {
    if (linking) return;
    setOpen(next);
    setError(null);
    if (next) void load();
  }

  async function link(choice: Choice) {
    setLinking(choice.id);
    setError(null);
    try {
      await apiFetch(`/api/itineraries/${itineraryId}/bookings`, {
        method: "POST",
        json: { type: choice.type, bookingId: choice.id },
      });
      toast.success("Booking linked. It now counts in the budget.");
      setLinking(null);
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err);
      setLinking(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger className={buttonVariants()}>
        <Link2 aria-hidden />
        Link a booking
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Link a booking</DialogTitle>
          <DialogDescription>
            Your confirmed or completed flights and hotel stays. It goes on the
            day of its check-in or departure.
          </DialogDescription>
        </DialogHeader>
        <FormAlert>{error ? errorMessage(error) : null}</FormAlert>
        {loadError ? (
          <ErrorState error={loadError} onRetry={() => void load()} />
        ) : choices === null ? (
          <LoadingState rows={3} label="Loading your bookings" />
        ) : choices.length === 0 ? (
          <EmptyState
            title="No bookings to link"
            description="Book a flight or a hotel first. Only confirmed or completed bookings can be linked."
          />
        ) : (
          <ul className="grid gap-2">
            {choices.map((choice) => {
              const Icon = choice.type === "flight" ? Plane : BedDouble;
              return (
                <li
                  key={choice.id}
                  className="flex items-center justify-between gap-3 rounded-lg border p-3"
                >
                  <span className="flex min-w-0 items-start gap-2">
                    <Icon
                      aria-hidden
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    />
                    <span className="grid min-w-0 gap-0.5">
                      <span className="text-sm font-medium break-words">
                        {choice.title}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {choice.detail}
                      </span>
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={choice.linked || linking !== null}
                    onClick={() => void link(choice)}
                  >
                    {choice.linked
                      ? "Linked"
                      : linking === choice.id
                        ? "Linking…"
                        : "Link"}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
