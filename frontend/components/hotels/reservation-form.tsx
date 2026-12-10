"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Minus, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { ResendVerificationButton } from "@/components/auth/resend-verification-button";
import { FormAlert } from "@/components/forms/form-alert";
import { Spinner } from "@/components/shared/feedback";
import { FieldErrors } from "@/components/shared/field-errors";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { formatMoney } from "@/lib/format";
import {
  MAX_CHILD_AGE,
  type FreeRoom,
  type HotelReservation,
  type ReservationRoomRequest,
} from "@/lib/hotels/booking";
import { NativeSelect } from "./native-select";

interface RoomGuests {
  adults: number;
  childAges: number[];
}

/** Spreads the searched guests over the rooms as adults, up to each room's maximum. */
function initialGuests(rooms: FreeRoom[], guests: number): RoomGuests[] {
  let left = Math.max(guests, rooms.length);
  return rooms.map((room, i) => {
    const roomsAfter = rooms.length - i - 1;
    // Leave at least one guest for every room still to fill.
    const adults = Math.max(1, Math.min(room.maxOccupancy, left - roomsAfter));
    left -= adults;
    return { adults, childAges: [] };
  });
}

/** The browser's own check, mirroring the backend's (which still decides). */
function roomProblem(room: FreeRoom, guests: RoomGuests): string | null {
  const count = guests.adults + guests.childAges.length;
  if (count === 0) return "Each room needs at least one guest.";
  if (count > room.maxOccupancy) {
    const guests = room.maxOccupancy === 1 ? "guest" : "guests";
    return `This room holds at most ${room.maxOccupancy} ${guests} (children count too).`;
  }
  return null;
}

/**
 * HTL-16, HTL-18: the guests in each selected room (adults, and each child's
 * age), then one hold for all of them. Children count toward a room's
 * maximum, and the reservation needs at least one adult (Member 5's rules).
 * On success the rooms are held for 10 minutes and the guest goes to Member
 * 6's payment page (HTL-17), which comes back to the reservation.
 */
export function ReservationForm({
  hotelId,
  checkIn,
  checkOut,
  nights,
  rooms,
  guests,
  emailVerified,
}: {
  hotelId: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  rooms: FreeRoom[];
  /** From the search; used to fill the form. */
  guests: number;
  emailVerified: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<RoomGuests[]>(() => initialGuests(rooms, guests));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [checked, setChecked] = useState(false);

  const update = (index: number, patch: (g: RoomGuests) => RoomGuests) =>
    setState((current) => current.map((g, i) => (i === index ? patch(g) : g)));

  const problems = rooms.map((room, i) => roomProblem(room, state[i]));
  const totalAdults = state.reduce((sum, g) => sum + g.adults, 0);
  const noAdult = totalAdults === 0 ? "At least one guest must be an adult." : null;
  const total = rooms.reduce((sum, r) => sum + r.totalStayPrice, 0);
  const currency = rooms[0]?.currency ?? "USD";
  const fieldErrors = error instanceof ApiError ? error.fieldErrors : {};
  const apiRoomErrors = (i: number) =>
    Object.entries(fieldErrors)
      .filter(([field]) => field === `rooms.${i}` || field.startsWith(`rooms.${i}.`))
      .flatMap(([, messages]) => messages);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setChecked(true);
    if (problems.some(Boolean) || noAdult) return;
    setPending(true);
    setError(null);
    try {
      const body: { hotelId: string; checkIn: string; checkOut: string; rooms: ReservationRoomRequest[] } = {
        hotelId,
        checkIn,
        checkOut,
        rooms: rooms.map((room, i) => ({ roomId: room.id, adults: state[i].adults, childAges: state[i].childAges })),
      };
      const reservation = await apiFetch<HotelReservation>("/api/hotel-bookings", { method: "POST", json: body });
      toast.success("Your rooms are held for 10 minutes. Complete the payment to confirm.");
      // Member 6's shared payment page; it returns here when paid (relative path only).
      const returnTo = `/account/reservations/${reservation.id}`;
      router.push(`/pay/hotel/${reservation.id}?returnTo=${encodeURIComponent(returnTo)}`);
    } catch (err) {
      setError(err);
      setPending(false);
    }
  }

  const status = error instanceof ApiError ? error.status : null;
  const notVerified = status === 403 && /verif/i.test(errorMessage(error));
  // Errors that are not about one room (dates, hotel): they have no field on
  // this form, so the API's own words go in the alert (GEN-02).
  const stayErrors = Object.entries(fieldErrors)
    .filter(([field]) => field !== "rooms" && !field.startsWith("rooms."))
    .flatMap(([, messages]) => messages);
  const roomsPage = `/hotels/${hotelId}?${new URLSearchParams({ checkIn, checkOut })}#rooms`;

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      {!emailVerified && (
        <div role="status" className="grid gap-2 rounded-md border bg-muted p-3 text-sm sm:flex sm:items-center sm:justify-between">
          <span>Verify your email address before booking. Check your inbox for the link.</span>
          <ResendVerificationButton size="sm" />
        </div>
      )}

      {error !== null && (
        <div className="grid gap-2">
          <FormAlert>
            {stayErrors.length > 0
              ? `${stayErrors.join(" ")} Please choose new dates.`
              : status === 409
                ? `${errorMessage(error)} Please choose other rooms.`
                : notVerified
                  ? "Verify your email address before booking."
                  : errorMessage(error)}
          </FormAlert>
          {(status === 409 || stayErrors.length > 0) && (
            <Link href={roomsPage} className={buttonVariants({ variant: "outline", className: "w-fit" })}>
              {stayErrors.length > 0 ? "Back to the hotel to choose dates" : "Back to the free rooms"}
            </Link>
          )}
          {notVerified && <ResendVerificationButton size="sm" />}
        </div>
      )}

      <ol className="grid gap-3">
        {rooms.map((room, i) => {
          const guestsHere = state[i];
          const problem = checked ? problems[i] : null;
          const apiErrors = apiRoomErrors(i);
          const full = guestsHere.adults + guestsHere.childAges.length >= room.maxOccupancy;
          return (
            <li key={room.id} className="grid gap-3 rounded-xl border p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-medium">
                  {room.type} · Room {room.name}
                </h3>
                <span className="text-sm text-muted-foreground">
                  Up to {room.maxOccupancy} {room.maxOccupancy === 1 ? "guest" : "guests"} ·{" "}
                  {formatMoney(room.totalStayPrice, room.currency)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Label id={`adults-label-${i}`}>Adults</Label>
                <div className="flex items-center gap-2" role="group" aria-labelledby={`adults-label-${i}`}>
                  <Button
                    type="button" size="icon" variant="outline" aria-label="One adult fewer"
                    disabled={guestsHere.adults === 0}
                    onClick={() => update(i, (g) => ({ ...g, adults: g.adults - 1 }))}
                  >
                    <Minus aria-hidden />
                  </Button>
                  <output aria-live="polite" className="w-6 text-center font-medium">{guestsHere.adults}</output>
                  <Button
                    type="button" size="icon" variant="outline" aria-label="One adult more" disabled={full}
                    onClick={() => update(i, (g) => ({ ...g, adults: g.adults + 1 }))}
                  >
                    <Plus aria-hidden />
                  </Button>
                </div>
              </div>

              <div className="grid gap-2">
                <span className="text-sm font-medium">Children</span>
                {guestsHere.childAges.map((age, c) => (
                  <div key={c} className="flex items-center gap-2">
                    <Label htmlFor={`child-${i}-${c}`} className="w-20 font-normal">Child {c + 1}</Label>
                    <NativeSelect
                      id={`child-${i}-${c}`} className="w-28" value={age}
                      onChange={(e) =>
                        update(i, (g) => ({ ...g, childAges: g.childAges.map((a, k) => (k === c ? Number(e.target.value) : a)) }))
                      }
                    >
                      {Array.from({ length: MAX_CHILD_AGE + 1 }, (_, a) => (
                        <option key={a} value={a}>{a === 0 ? "Under 1" : `${a} years`}</option>
                      ))}
                    </NativeSelect>
                    <Button
                      type="button" size="icon" variant="ghost" aria-label={`Remove child ${c + 1}`}
                      onClick={() => update(i, (g) => ({ ...g, childAges: g.childAges.filter((_, k) => k !== c) }))}
                    >
                      <X aria-hidden />
                    </Button>
                  </div>
                ))}
                <Button
                  type="button" variant="outline" size="sm" className="w-fit" disabled={full}
                  onClick={() => update(i, (g) => ({ ...g, childAges: [...g.childAges, 8] }))}
                >
                  <Plus aria-hidden /> Add a child
                </Button>
              </div>

              <FieldErrors id={`room-${i}-error`} messages={problem ? [problem, ...apiErrors] : apiErrors} />
            </li>
          );
        })}
      </ol>

      {checked && noAdult && <p role="alert" className="text-sm text-destructive">{noAdult}</p>}
      <FieldErrors id="rooms-error" messages={fieldErrors.rooms} />

      <div className="grid gap-3 rounded-xl border bg-muted/30 p-4 sm:flex sm:items-center sm:justify-between">
        <div className="text-sm">
          {rooms.length} {rooms.length === 1 ? "room" : "rooms"} · {nights} {nights === 1 ? "night" : "nights"}
          <p className="text-lg font-semibold">{formatMoney(total, currency)}</p>
          <p className="text-muted-foreground">Held for 10 minutes while you pay.</p>
        </div>
        <Button type="submit" disabled={pending || !emailVerified} className="w-full sm:w-auto">
          {pending ? <Spinner label="Holding your rooms…" /> : "Continue to payment"}
        </Button>
      </div>
    </form>
  );
}
