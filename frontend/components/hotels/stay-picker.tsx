"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { Spinner } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { stayQuery, type StayQuery } from "@/lib/hotels/booking";
import { addDays } from "@/lib/hotels/dates";

/**
 * HTL-15: the dates (and guests and rooms, kept from the search) for which the
 * hotel page lists free rooms. It only changes the URL; the server page then
 * asks the API for the rooms free for that stay.
 */
export function StayPicker({
  hotelId,
  stay,
  today,
  message,
}: {
  hotelId: string;
  stay: StayQuery;
  /** Today in Africa/Cairo, from the server. */
  today: string;
  /** The API's message when the dates were refused. */
  message?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState({
    checkIn: stay.checkIn ?? "",
    checkOut: stay.checkOut ?? "",
    guests: stay.guests ?? "2",
    rooms: stay.rooms ?? "1",
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    startTransition(() => router.push(`/hotels/${hotelId}?${stayQuery(form)}#rooms`, { scroll: false }));
  };

  return (
    <form onSubmit={submit} aria-label="Your stay" className="grid gap-3 rounded-xl border p-4">
      <FormAlert>{message}</FormAlert>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
        <div className="grid gap-1.5">
          <Label htmlFor="stay-checkIn">Check-in</Label>
          <Input
            id="stay-checkIn" type="date" required min={today} value={form.checkIn}
            onChange={(e) => set({ checkIn: e.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="stay-checkOut">Check-out</Label>
          <Input
            id="stay-checkOut" type="date" required min={addDays(form.checkIn || today, 1)} value={form.checkOut}
            onChange={(e) => set({ checkOut: e.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="stay-guests">Guests</Label>
          <Input
            id="stay-guests" type="number" inputMode="numeric" min={1} step={1} value={form.guests}
            onChange={(e) => set({ guests: e.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="stay-rooms">Rooms</Label>
          <Input
            id="stay-rooms" type="number" inputMode="numeric" min={1} step={1} value={form.rooms}
            onChange={(e) => set({ rooms: e.target.value })}
          />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? <Spinner label="Checking…" /> : "Show free rooms"}
        </Button>
      </div>
    </form>
  );
}
