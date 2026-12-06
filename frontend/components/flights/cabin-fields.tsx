"use client";

import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { dollarsToCents } from "@/lib/flights/query";
import { toNumber } from "@/lib/flights/manage";
import { CABIN_CLASSES, type CabinClass } from "@/lib/flights/types";

/** A new cabin as typed; numbers are converted only when sent. */
export interface CabinDraft {
  class: CabinClass | "";
  totalSeats: string;
  /** In dollars; sent in cents. */
  price: string;
  freeBagsPerPassenger: string;
  maxBagWeightKg: string;
}

export const emptyCabin = (cabinClass: CabinClass | "" = ""): CabinDraft => ({
  class: cabinClass,
  totalSeats: "",
  price: "",
  freeBagsPerPassenger: "",
  maxBagWeightKg: "",
});

/**
 * `CabinDto` for the API (FLT-04): the price in cents. An empty or invalid
 * value is sent as null so the API's message shows under that input.
 */
export function cabinBody(draft: CabinDraft) {
  return {
    class: draft.class === "" ? null : draft.class,
    totalSeats: toNumber(draft.totalSeats),
    price: dollarsToCents(draft.price),
    freeBagsPerPassenger: toNumber(draft.freeBagsPerPassenger),
    maxBagWeightKg: toNumber(draft.maxBagWeightKg),
  };
}

const CLASS_ITEMS = Object.fromEntries(CABIN_CLASSES.map((c) => [c.value, c.label]));

/**
 * FLT-04: the inputs of one new cabin, used in the create form (one per row)
 * and in "Add cabin" on the edit page. `prefix` is how the API names these
 * fields in its errors: "cabins.0." in the create form, "" for add cabin.
 * Classes in `takenClasses` are shown but cannot be picked again.
 */
export function CabinFields({
  idPrefix,
  prefix,
  value,
  onChange,
  error,
  takenClasses = [],
}: {
  /** Makes the input ids unique on the page. */
  idPrefix: string;
  prefix: string;
  value: CabinDraft;
  onChange: (patch: Partial<CabinDraft>) => void;
  error: unknown;
  takenClasses?: CabinClass[];
}) {
  const id = (field: string) => `${idPrefix}-${field}`;
  const invalid = (field: string) => !!fieldMessages(error, `${prefix}${field}`) || undefined;
  const errors = (field: string) => (
    <FieldErrors id={`${id(field)}-error`} error={error} field={`${prefix}${field}`} />
  );

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
      <div className="grid gap-1.5">
        <Label htmlFor={id("class")}>Cabin class</Label>
        <Select
          items={CLASS_ITEMS}
          value={value.class === "" ? null : value.class}
          onValueChange={(next) => onChange({ class: (next as CabinClass | null) ?? "" })}
        >
          <SelectTrigger
            id={id("class")}
            className="w-full"
            aria-invalid={invalid("class")}
            aria-describedby={`${id("class")}-error`}
          >
            <SelectValue placeholder="Choose a class" />
          </SelectTrigger>
          <SelectContent>
            {CABIN_CLASSES.map((c) => (
              <SelectItem
                key={c.value}
                value={c.value}
                disabled={c.value !== value.class && takenClasses.includes(c.value)}
              >
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {errors("class")}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={id("price")}>Price per seat (USD)</Label>
        <Input
          id={id("price")}
          type="number"
          inputMode="decimal"
          min={0.01}
          step={0.01}
          value={value.price}
          onChange={(e) => onChange({ price: e.target.value })}
          aria-invalid={invalid("price")}
          aria-describedby={`${id("price")}-error`}
        />
        {errors("price")}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={id("totalSeats")}>Seats</Label>
        <Input
          id={id("totalSeats")}
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          value={value.totalSeats}
          onChange={(e) => onChange({ totalSeats: e.target.value })}
          aria-invalid={invalid("totalSeats")}
          aria-describedby={`${id("totalSeats")}-error`}
        />
        {errors("totalSeats")}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={id("freeBagsPerPassenger")}>Free bags per passenger</Label>
        <Input
          id={id("freeBagsPerPassenger")}
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={value.freeBagsPerPassenger}
          onChange={(e) => onChange({ freeBagsPerPassenger: e.target.value })}
          aria-invalid={invalid("freeBagsPerPassenger")}
          aria-describedby={`${id("freeBagsPerPassenger")}-error`}
        />
        {errors("freeBagsPerPassenger")}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={id("maxBagWeightKg")}>Max weight per bag (kg)</Label>
        <Input
          id={id("maxBagWeightKg")}
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          value={value.maxBagWeightKg}
          onChange={(e) => onChange({ maxBagWeightKg: e.target.value })}
          aria-invalid={invalid("maxBagWeightKg")}
          aria-describedby={`${id("maxBagWeightKg")}-error`}
        />
        {errors("maxBagWeightKg")}
      </div>
    </div>
  );
}
