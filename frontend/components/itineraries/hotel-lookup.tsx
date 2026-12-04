"use client";

import { BedDouble, Search, Star } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { EmptyState } from "@/components/shared/empty-state";
import { LoadingState, Spinner } from "@/components/shared/feedback";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Pagination } from "@/components/shared/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { dayRange, formatCalendarDate } from "@/lib/itineraries/format";
import { formatItineraryMoney } from "@/lib/itineraries/money";
import type { CityGroup, ItineraryHotels } from "@/lib/itineraries/types";
import { cn } from "@/lib/utils";
import { SELECT_CLASS } from "./money-field";

/**
 * ITN-25: hotels free for one city group's dates (check-in on its first day,
 * check-out the day after its last), from Member 5's hotel search. Only the
 * group, guests and rooms are entered (team decision). Booking happens on
 * the hotel's page (Member 5).
 */
export function HotelLookup({
  itineraryId,
  groups,
  cityName,
}: {
  itineraryId: string;
  groups: CityGroup[];
  cityName: Record<string, string>;
}) {
  const [group, setGroup] = useState(String(groups[0]?.groupNumber ?? ""));
  const [guests, setGuests] = useState("1");
  const [rooms, setRooms] = useState("1");
  const [result, setResult] = useState<ItineraryHotels | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function search(page = 1) {
    setPending(true);
    setError(null);
    try {
      const query = new URLSearchParams({
        group,
        guests,
        rooms,
        page: String(page),
      });
      setResult(
        await apiFetch<ItineraryHotels>(
          `/api/itineraries/${itineraryId}/hotels?${query}`,
        ),
      );
    } catch (err) {
      setError(err);
      setResult(null);
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="hotels-heading" className="grid gap-4">
      <h3 id="hotels-heading" className="flex items-center gap-2 font-medium">
        <BedDouble aria-hidden className="size-4" />
        Hotels
      </h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
        noValidate
        className="grid gap-4 rounded-xl border bg-card p-4"
      >
        <FormAlert>{error ? errorMessage(error) : null}</FormAlert>
        <div className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
          <div className="grid content-start gap-2">
            <Label htmlFor="hotel-group">Stay</Label>
            <select
              id="hotel-group"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              aria-invalid={!!fieldMessages(error, "group")}
              aria-describedby="hotel-group-error"
              className={cn(SELECT_CLASS, "w-full")}
            >
              {groups.map((g) => (
                <option key={g.groupNumber} value={g.groupNumber}>
                  {cityName[g.cityId] ?? g.cityId} ·{" "}
                  {dayRange(g.firstDayNumber, g.lastDayNumber)}
                </option>
              ))}
            </select>
            <FieldErrors id="hotel-group-error" error={error} field="group" />
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor="hotel-guests">Guests</Label>
            <Input
              id="hotel-guests"
              type="number"
              min={1}
              value={guests}
              onChange={(e) => setGuests(e.target.value)}
              aria-invalid={!!fieldMessages(error, "guests")}
              aria-describedby="hotel-guests-error"
            />
            <FieldErrors id="hotel-guests-error" error={error} field="guests" />
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor="hotel-rooms">Rooms</Label>
            <Input
              id="hotel-rooms"
              type="number"
              min={1}
              value={rooms}
              onChange={(e) => setRooms(e.target.value)}
              aria-invalid={!!fieldMessages(error, "rooms")}
              aria-describedby="hotel-rooms-error"
            />
            <FieldErrors id="hotel-rooms-error" error={error} field="rooms" />
          </div>
        </div>
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? (
              <Spinner label="Searching…" className="text-primary-foreground" />
            ) : (
              <>
                <Search aria-hidden />
                Find hotels
              </>
            )}
          </Button>
        </div>
      </form>

      {pending && !result && <LoadingState rows={2} label="Searching hotels" />}

      {result && (
        <div className="grid gap-3" aria-live="polite">
          <p className="text-sm text-muted-foreground">
            {result.search.group.cityName}: check in{" "}
            {formatCalendarDate(result.search.checkIn)}, check out{" "}
            {formatCalendarDate(result.search.checkOut)} ·{" "}
            {result.search.nights === 1
              ? "1 night"
              : `${result.search.nights} nights`}{" "}
            ·{" "}
            {result.search.guests === 1
              ? "1 guest"
              : `${result.search.guests} guests`}{" "}
            ·{" "}
            {result.search.rooms === 1
              ? "1 room"
              : `${result.search.rooms} rooms`}
          </p>
          {result.total === 0 ? (
            <EmptyState
              icon={BedDouble}
              title="No hotels are free for these dates"
              description="Try fewer guests or rooms, or another stay."
            />
          ) : (
            <>
              <ul className="grid gap-2">
                {result.data.map((hotel) => (
                  <li key={hotel.id}>
                    <Link
                      // The same link as Member 5's search results (#93), so the hotel page shows the rooms free for this stay.
                      href={`/hotels/${hotel.id}?${new URLSearchParams({
                        checkIn: result.search.checkIn,
                        checkOut: result.search.checkOut,
                        guests: String(result.search.guests),
                        rooms: String(result.search.rooms),
                      })}`}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-foreground/20"
                    >
                      <span className="grid gap-0.5">
                        <span className="font-medium">{hotel.name}</span>
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          {hotel.starClass > 0 && (
                            <>{"★".repeat(hotel.starClass)} · </>
                          )}
                          {hotel.averageRating !== null ? (
                            <>
                              <Star aria-hidden className="size-3" />
                              {hotel.averageRating.toFixed(1)} (
                              {hotel.ratingCount})
                            </>
                          ) : (
                            "No reviews yet"
                          )}
                        </span>
                      </span>
                      <span className="text-right text-sm">
                        <span className="font-medium tabular-nums">
                          {formatItineraryMoney(
                            hotel.cheapestPricePerNight,
                            hotel.currency,
                          )}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          per night, from
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Pagination
                page={result}
                onPageChange={(page) => void search(page)}
              />
            </>
          )}
        </div>
      )}
    </section>
  );
}
