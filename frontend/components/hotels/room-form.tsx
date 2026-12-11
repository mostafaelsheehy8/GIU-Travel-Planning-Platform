"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/forms/form-alert";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { dollarsToCents, type Room } from "@/lib/hotels/types";

/** "" is sent as null so the API reports the field instead of saving 0. */
const toInt = (value: string): number | null => (value.trim() === "" ? null : Number(value));

/**
 * HTL-03 (add a room) and HTL-05 (edit beds, occupancy, price). Name and type
 * are set once: the API does not let them change. The price is typed in
 * dollars and sent in cents. Every rule is checked by the API.
 */
export function RoomForm({ hotelId, room }: { hotelId: string; room?: Room }) {
  const router = useRouter();
  const editing = room !== undefined;
  const [name, setName] = useState(room?.name ?? "");
  const [type, setType] = useState(room?.type ?? "");
  const [beds, setBeds] = useState(room ? String(room.beds) : "");
  const [maxOccupancy, setMaxOccupancy] = useState(room ? String(room.maxOccupancy) : "");
  const [price, setPrice] = useState(room ? (room.pricePerNight / 100).toFixed(2) : "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const fields = {
      beds: toInt(beds),
      maxOccupancy: toInt(maxOccupancy),
      pricePerNight: dollarsToCents(price),
    };
    try {
      if (editing) {
        await apiFetch(`/api/hotels/${hotelId}/rooms/${room.id}`, { method: "PATCH", json: fields });
        toast.success("Room saved. New reservations use these values; existing ones keep theirs.");
        router.refresh();
      } else {
        const created = await apiFetch<Room>(`/api/hotels/${hotelId}/rooms`, {
          method: "POST",
          json: { name, type, ...fields },
        });
        toast.success(`Room ${created.name} added. Add bookable dates so guests can book it.`);
        router.push(`/hotel-manage/rooms/${created.id}`);
      }
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  const field = (key: string) => ({
    "aria-invalid": !!fieldMessages(error, key) || undefined,
    "aria-describedby": `${key}-error`,
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      <FormAlert>{error ? errorMessage(error) : null}</FormAlert>

      {editing ? (
        <dl className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="text-muted-foreground">Room</dt>
            <dd className="font-medium">{room.name}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Type</dt>
            <dd className="font-medium">{room.type}</dd>
          </div>
        </dl>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="name">Room number or name</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="101" {...field("name")} />
            <FieldErrors id="name-error" error={error} field="name" />
            <p className="text-xs text-muted-foreground">Unique in your hotel. It cannot be changed later.</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="type">Type</Label>
            <Input id="type" value={type} onChange={(e) => setType(e.target.value)} placeholder="Double, Suite…" {...field("type")} />
            <FieldErrors id="type-error" error={error} field="type" />
            <p className="text-xs text-muted-foreground">It cannot be changed later.</p>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="grid gap-2">
          <Label htmlFor="beds">Beds</Label>
          <Input id="beds" type="number" inputMode="numeric" min={1} step={1} value={beds}
            onChange={(e) => setBeds(e.target.value)} {...field("beds")} />
          <FieldErrors id="beds-error" error={error} field="beds" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="maxOccupancy">Max guests</Label>
          <Input id="maxOccupancy" type="number" inputMode="numeric" min={1} step={1} value={maxOccupancy}
            onChange={(e) => setMaxOccupancy(e.target.value)} {...field("maxOccupancy")} />
          <FieldErrors id="maxOccupancy-error" error={error} field="maxOccupancy" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="pricePerNight">Price per night (EGP)</Label>
          <Input id="pricePerNight" type="number" inputMode="decimal" min={0.01} step={0.01} value={price}
            onChange={(e) => setPrice(e.target.value)} {...field("pricePerNight")} />
          <FieldErrors id="pricePerNight-error" error={error} field="pricePerNight" />
        </div>
      </div>

      {editing && (
        <p className="text-sm text-muted-foreground">
          Changes apply to new reservations only. Existing reservations keep the price they were made at.
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save room" : "Add room"}
        </Button>
        {!editing && (
          <Button type="button" variant="ghost" onClick={() => router.back()}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
