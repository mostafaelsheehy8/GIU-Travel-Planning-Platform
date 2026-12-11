"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowLeftRight, Search } from "lucide-react";
import { FormAlert } from "@/components/forms/form-alert";
import { AirportPicker, type Airport } from "@/components/shared/airport-picker";
import { Spinner } from "@/components/shared/feedback";
import { FieldErrors } from "@/components/shared/field-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { dollarsToCents, SORT_OPTIONS, type FlightSearchParams } from "@/lib/flights/query";
import { CABIN_CLASSES } from "@/lib/flights/types";

const ANY_CABIN = "any";
const CABIN_ITEMS: Record<string, string> = {
  [ANY_CABIN]: "Any cabin",
  ...Object.fromEntries(CABIN_CLASSES.map((c) => [c.value, c.label])),
};
const SORT_ITEMS: Record<string, string> = Object.fromEntries(SORT_OPTIONS.map((o) => [o.value, o.label]));

/**
 * FLT-11, FLT-12 (form only), FLT-15: the flight search form. A Client
 * Component because the airport pickers and the trip type are interactive.
 * Submitting only changes the URL; the server page runs the search (Dynamic
 * SSR), so a result page can be shared or reloaded.
 */
export function FlightSearchForm({
  initial,
  initialFrom,
  initialTo,
  fieldErrors = {},
  message,
}: {
  initial: FlightSearchParams;
  /** The airports in the URL, looked up by the server page; null if unknown. */
  initialFrom: Airport | null;
  initialTo: Airport | null;
  /** The API's field errors from the last search, by DTO field. */
  fieldErrors?: Record<string, string[]>;
  /** The API's message when the search was refused. */
  message?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [from, setFrom] = useState<Airport | null>(initialFrom);
  const [to, setTo] = useState<Airport | null>(initialTo);
  const [roundTrip, setRoundTrip] = useState(Boolean(initial.returnDate));
  const [form, setForm] = useState({
    date: initial.date ?? "",
    returnDate: initial.returnDate ?? "",
    adults: initial.adults ?? "1",
    children: initial.children ?? "0",
    infants: initial.infants ?? "0",
    cabinClass: initial.cabinClass ?? ANY_CABIN,
    minPrice: initial.minPrice ?? "",
    maxPrice: initial.maxPrice ?? "",
    sort: `${initial.sortBy ?? "departure"}-${initial.order ?? "asc"}`,
  });
  // Checks the browser can make at once; the API checks everything again.
  const [localErrors, setLocalErrors] = useState<Record<string, string[]>>({});
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const errors = { ...fieldErrors, ...localErrors };
  const invalid = (field: string) => (errors[field]?.length ? true : undefined);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const problems: Record<string, string[]> = {};
    if (!from) problems.from = ["Choose a departure airport from the list."];
    if (!to) problems.to = ["Choose an arrival airport from the list."];
    if (!form.date) problems.date = ["Choose a departure date."];
    if (roundTrip && !form.returnDate) problems.returnDate = ["Choose a return date, or pick One way."];
    const min = dollarsToCents(form.minPrice);
    const max = dollarsToCents(form.maxPrice);
    // FLT-15: the API refuses this too; saying it here saves a round trip.
    if (min !== null && max !== null && min > max) {
      problems.maxPrice = ["The maximum price cannot be below the minimum price."];
    }
    setLocalErrors(problems);
    if (Object.keys(problems).length > 0) return;

    const [sortBy, order] = form.sort.split("-");
    const query = new URLSearchParams();
    const values: Record<string, string> = {
      from: from?.iataCode ?? "",
      to: to?.iataCode ?? "",
      date: form.date,
      returnDate: roundTrip ? form.returnDate : "",
      adults: form.adults,
      children: form.children,
      infants: form.infants,
      cabinClass: form.cabinClass === ANY_CABIN ? "" : form.cabinClass,
      minPrice: form.minPrice,
      maxPrice: form.maxPrice,
      sortBy,
      order,
    };
    for (const [key, value] of Object.entries(values)) if (value) query.set(key, value);
    // A new search starts again at page 1, with no legs chosen.
    startTransition(() => router.push(`/flights?${query}`));
  };

  const swap = () => {
    setFrom(to);
    setTo(from);
  };

  return (
    <form onSubmit={submit} role="search" aria-label="Search flights" noValidate className="grid gap-4 rounded-xl border p-4">
      <FormAlert>{message}</FormAlert>

      <fieldset className="flex flex-wrap gap-4">
        <legend className="sr-only">Trip type</legend>
        {[
          { value: false, label: "One way" },
          { value: true, label: "Round trip" },
        ].map((option) => (
          <label key={option.label} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="tripType"
              className="accent-primary"
              checked={roundTrip === option.value}
              onChange={() => setRoundTrip(option.value)}
            />
            {option.label}
          </label>
        ))}
      </fieldset>

      <div className="grid gap-3 lg:grid-cols-[1fr_auto_1fr]">
        <div className="grid gap-1">
          <AirportPicker
            id="from" label="From" value={from} onChange={setFrom} required
            invalid={invalid("from")} describedBy="from-error"
          />
          <FieldErrors id="from-error" messages={errors.from} />
        </div>
        <Button
          type="button" variant="ghost" size="icon" onClick={swap}
          aria-label="Swap departure and arrival airports" className="self-center justify-self-center lg:mt-6"
        >
          <ArrowLeftRight aria-hidden />
        </Button>
        <div className="grid gap-1">
          <AirportPicker
            id="to" label="To" value={to} onChange={setTo} required
            invalid={invalid("to")} describedBy="to-error"
          />
          <FieldErrors id="to-error" messages={errors.to} />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="grid gap-1.5">
          <Label htmlFor="date">Departure date</Label>
          <Input
            id="date" type="date" required value={form.date}
            aria-invalid={invalid("date")} aria-describedby="date-hint date-error"
            onChange={(e) => set({ date: e.target.value })}
          />
          <p id="date-hint" className="text-xs text-muted-foreground">Local date at the departure airport</p>
          <FieldErrors id="date-error" messages={errors.date} />
        </div>
        {roundTrip && (
          <div className="grid gap-1.5">
            <Label htmlFor="returnDate">Return date</Label>
            <Input
              id="returnDate" type="date" required min={form.date || undefined} value={form.returnDate}
              aria-invalid={invalid("returnDate")} aria-describedby="returnDate-error"
              onChange={(e) => set({ returnDate: e.target.value })}
            />
            <FieldErrors id="returnDate-error" messages={errors.returnDate} />
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="adults">Adults</Label>
          <Input
            id="adults" type="number" inputMode="numeric" required min={1} step={1} value={form.adults}
            aria-invalid={invalid("adults")} aria-describedby="adults-error"
            onChange={(e) => set({ adults: e.target.value })}
          />
          <FieldErrors id="adults-error" messages={errors.adults} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="children">Children</Label>
          <Input
            id="children" type="number" inputMode="numeric" min={0} step={1} value={form.children}
            aria-invalid={invalid("children")} aria-describedby="children-error"
            onChange={(e) => set({ children: e.target.value })}
          />
          <FieldErrors id="children-error" messages={errors.children} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="infants">Infants (on lap)</Label>
          <Input
            id="infants" type="number" inputMode="numeric" min={0} step={1} value={form.infants}
            aria-invalid={invalid("infants")} aria-describedby="infants-error"
            onChange={(e) => set({ infants: e.target.value })}
          />
          <FieldErrors id="infants-error" messages={errors.infants} />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="grid gap-1.5">
          <Label htmlFor="cabinClass">Cabin</Label>
          <Select
            items={CABIN_ITEMS} value={form.cabinClass}
            onValueChange={(value) => set({ cabinClass: value ?? ANY_CABIN })}
          >
            <SelectTrigger
              id="cabinClass" className="w-full"
              aria-invalid={invalid("cabinClass")} aria-describedby="cabinClass-error"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(CABIN_ITEMS).map(([value, label]) => (
                <SelectItem key={value} value={value}>{label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldErrors id="cabinClass-error" messages={errors.cabinClass} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="minPrice">Min price per seat (EGP)</Label>
          <Input
            id="minPrice" type="number" inputMode="decimal" min={0} step="0.01" value={form.minPrice}
            aria-invalid={invalid("minPrice")} aria-describedby="minPrice-error"
            onChange={(e) => set({ minPrice: e.target.value })}
          />
          <FieldErrors id="minPrice-error" messages={errors.minPrice} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="maxPrice">Max price per seat (EGP)</Label>
          <Input
            id="maxPrice" type="number" inputMode="decimal" min={0} step="0.01" value={form.maxPrice}
            aria-invalid={invalid("maxPrice")} aria-describedby="maxPrice-error"
            onChange={(e) => set({ maxPrice: e.target.value })}
          />
          <FieldErrors id="maxPrice-error" messages={errors.maxPrice} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="sort">Sort by</Label>
          <Select items={SORT_ITEMS} value={form.sort} onValueChange={(value) => value && set({ sort: value })}>
            <SelectTrigger id="sort" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? <Spinner label="Searching…" /> : <><Search aria-hidden /> Search flights</>}
        </Button>
      </div>
    </form>
  );
}
