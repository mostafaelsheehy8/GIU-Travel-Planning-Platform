"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Search } from "lucide-react";
import { FormAlert } from "@/components/forms/form-alert";
import { Spinner } from "@/components/shared/feedback";
import { FieldErrors } from "@/components/shared/field-errors";
import { PlacePicker, type PlaceValue } from "@/components/shared/place-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SORT_OPTIONS, type HotelSearchParams } from "@/lib/hotels/search";
import { NativeSelect } from "./native-select";

/** HTL-12: a minimum average rating from 1 to 5. */
const RATING_OPTIONS = ["1", "2", "3", "4", "4.5", "5"];

/** The day after a "YYYY-MM-DD" date, for the check-out minimum. */
function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** The place in the URL (`city` wins over `country`) as the picker's value. */
function initialPlace(initial: HotelSearchParams): PlaceValue | null {
  if (initial.city) return { cityId: initial.city };
  if (initial.country) return { countryCode: initial.country };
  return null;
}

/**
 * HTL-11, HTL-12: the hotel search form. A Client Component because the city
 * list follows the chosen country (Member 6's shared PlacePicker, GEN-12);
 * submitting only changes the URL, and the server page runs the search
 * (Dynamic SSR), so every result page can be shared or reloaded.
 */
export function HotelSearchForm({
  initial,
  today,
  fieldErrors = {},
  message,
}: {
  initial: HotelSearchParams;
  /** Today in the platform time zone (Africa/Cairo), from the server. */
  today: string;
  /** The API's field errors from the last search, by form field. */
  fieldErrors?: Record<string, string[]>;
  /** The API's message when the search was refused. */
  message?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // One city, or a whole country: the API takes exactly one of the two.
  const [place, setPlace] = useState<PlaceValue | null>(() => initialPlace(initial));
  const [placeMissing, setPlaceMissing] = useState(false);
  const [form, setForm] = useState({
    checkIn: initial.checkIn ?? "",
    checkOut: initial.checkOut ?? "",
    guests: initial.guests ?? "2",
    rooms: initial.rooms ?? "1",
    minPrice: initial.minPrice ?? "",
    maxPrice: initial.maxPrice ?? "",
    minRating: initial.minRating ?? "",
    sort: `${initial.sortBy ?? "price"}-${initial.order ?? "asc"}`,
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!place) {
      setPlaceMissing(true);
      return;
    }
    const [sortBy, order] = form.sort.split("-");
    const query = new URLSearchParams();
    // The URL keeps the same names as before (`city` / `country`), so links still work.
    if ("cityId" in place) query.set("city", place.cityId);
    else query.set("country", place.countryCode);
    const values: Record<string, string> = { ...form, sortBy, order };
    for (const key of ["checkIn", "checkOut", "guests", "rooms", "minPrice", "maxPrice", "minRating", "sortBy", "order"]) {
      if (values[key]) query.set(key, values[key]);
    }
    // A new search starts again at page 1.
    startTransition(() => router.push(`/hotels?${query}`));
  };

  const invalid = (field: string) => (fieldErrors[field]?.length ? true : undefined);

  return (
    <form onSubmit={submit} role="search" aria-label="Search hotels" className="grid gap-4 rounded-xl border p-4">
      <FormAlert>{message}</FormAlert>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <PlacePicker
          mode="either"
          id="place"
          label="Destination"
          required
          value={place}
          onChange={(next) => {
            setPlace(next);
            if (next) setPlaceMissing(false);
          }}
          invalid={invalid("place") || placeMissing || undefined}
          describedBy="place-error"
          className="sm:col-span-2"
        />
        <div className="grid gap-1.5 self-end">
          <Label htmlFor="checkIn">Check-in</Label>
          <Input
            id="checkIn" type="date" required min={today} value={form.checkIn}
            aria-invalid={invalid("checkIn")} aria-describedby="checkIn-error"
            onChange={(e) => set({ checkIn: e.target.value })}
          />
          <FieldErrors id="checkIn-error" messages={fieldErrors.checkIn} />
        </div>
        <div className="grid gap-1.5 self-end">
          <Label htmlFor="checkOut">Check-out</Label>
          <Input
            id="checkOut" type="date" required min={form.checkIn ? nextDay(form.checkIn) : nextDay(today)}
            value={form.checkOut} aria-invalid={invalid("checkOut")} aria-describedby="checkOut-error"
            onChange={(e) => set({ checkOut: e.target.value })}
          />
          <FieldErrors id="checkOut-error" messages={fieldErrors.checkOut} />
        </div>
      </div>
      <FieldErrors
        id="place-error"
        messages={placeMissing ? ["Choose a country, or a city."] : fieldErrors.place}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <div className="grid gap-1.5">
          <Label htmlFor="guests">Guests</Label>
          <Input
            id="guests" type="number" inputMode="numeric" required min={1} step={1} value={form.guests}
            aria-invalid={invalid("guests")} aria-describedby="guests-error"
            onChange={(e) => set({ guests: e.target.value })}
          />
          <FieldErrors id="guests-error" messages={fieldErrors.guests} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="rooms">Rooms</Label>
          <Input
            id="rooms" type="number" inputMode="numeric" required min={1} step={1} value={form.rooms}
            aria-invalid={invalid("rooms")} aria-describedby="rooms-error"
            onChange={(e) => set({ rooms: e.target.value })}
          />
          <FieldErrors id="rooms-error" messages={fieldErrors.rooms} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="minPrice">Min price / night (EGP)</Label>
          <Input
            id="minPrice" type="number" inputMode="decimal" min={0} step="any" value={form.minPrice}
            aria-invalid={invalid("minPrice")} aria-describedby="minPrice-error"
            onChange={(e) => set({ minPrice: e.target.value })}
          />
          <FieldErrors id="minPrice-error" messages={fieldErrors.minPrice} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="maxPrice">Max price / night (EGP)</Label>
          <Input
            id="maxPrice" type="number" inputMode="decimal" min={0} step="any" value={form.maxPrice}
            aria-invalid={invalid("maxPrice")} aria-describedby="maxPrice-error"
            onChange={(e) => set({ maxPrice: e.target.value })}
          />
          <FieldErrors id="maxPrice-error" messages={fieldErrors.maxPrice} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="minRating">Minimum rating</Label>
          <NativeSelect
            id="minRating" value={form.minRating} aria-invalid={invalid("minRating")}
            aria-describedby="minRating-error" onChange={(e) => set({ minRating: e.target.value })}
          >
            <option value="">Any rating</option>
            {RATING_OPTIONS.map((r) => (
              <option key={r} value={r}>{r === "5" ? "5 only" : `${r}+`}</option>
            ))}
          </NativeSelect>
          <FieldErrors id="minRating-error" messages={fieldErrors.minRating} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="sort">Sort by</Label>
          <NativeSelect id="sort" value={form.sort} onChange={(e) => set({ sort: e.target.value })}>
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </NativeSelect>
        </div>
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? <Spinner label="Searching…" /> : <><Search aria-hidden /> Search hotels</>}
        </Button>
      </div>
    </form>
  );
}
