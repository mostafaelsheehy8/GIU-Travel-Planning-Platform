"use client";

import { FieldErrors } from "@/components/shared/field-errors";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatFlightMoney } from "@/lib/flight-bookings/types";
import {
  TYPE_LABEL,
  type BaggageRules,
  type FieldMessages,
  type PassengerDraft,
} from "@/lib/flight-bookings/booking-rules";

type TextField = Exclude<keyof PassengerDraft, "type">;

/** FLT-19: one passenger's details and extra baggage. */
export function PassengerFields({
  index,
  passenger,
  errors,
  rules,
  currency,
  onChange,
}: {
  index: number;
  passenger: PassengerDraft;
  /** Keyed like the API's details: "passengers.0.fullName". */
  errors: FieldMessages;
  rules: BaggageRules;
  currency: string;
  onChange: (patch: Partial<PassengerDraft>) => void;
}) {
  const id = (name: TextField) => `passenger-${index}-${name}`;
  const messages = (name: TextField) => errors[`passengers.${index}.${name}`];
  const field = (name: TextField, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="grid gap-1.5">
      <Label htmlFor={id(name)}>{label}</Label>
      <Input
        id={id(name)}
        name={id(name)}
        value={passenger[name]}
        onChange={(e) => onChange({ [name]: e.target.value })}
        aria-invalid={messages(name) ? true : undefined}
        aria-describedby={messages(name) ? `${id(name)}-error` : undefined}
        {...props}
      />
      <FieldErrors id={`${id(name)}-error`} messages={messages(name)} />
    </div>
  );

  const maxBags = rules.freeBags + rules.maxExtraBags;
  const baggageHint =
    rules.maxExtraBags > 0
      ? `${rules.freeBags} free bag(s), then ${formatFlightMoney(rules.extraBagPrice, currency)} per extra bag, up to ${maxBags}. ${rules.maxWeightKg} kg per bag.`
      : `${rules.freeBags} free bag(s) of up to ${rules.maxWeightKg} kg each. This airline sells no extra bags.`;

  return (
    <fieldset className="grid gap-4 rounded-xl border p-4 sm:p-5">
      <legend className="px-1 font-semibold">
        Passenger {index + 1} · {TYPE_LABEL[passenger.type]}
      </legend>
      <div className="grid gap-4 sm:grid-cols-2">
        {field("fullName", "Full name (as on the passport)", { autoComplete: "name" })}
        {field("dateOfBirth", "Date of birth", { type: "date" })}
        {field("passportOrIdNumber", "Passport or ID number", { autoComplete: "off" })}
      </div>
      {passenger.type === "infant" && (
        <p className="text-sm text-muted-foreground">
          Infants sit on an adult&apos;s lap, so they have no seat and pay 10% of the fare.
        </p>
      )}
      <div className="grid gap-2">
        <p className="text-sm font-medium">Checked baggage (optional)</p>
        <p className="text-xs text-muted-foreground">{baggageHint}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {field("baggageBags", "Number of bags", { type: "number", min: 0, max: maxBags, step: 1, inputMode: "numeric" })}
          {field("baggageWeightKg", "Total weight (kg)", { type: "number", min: 0, step: 1, inputMode: "numeric" })}
        </div>
      </div>
    </fieldset>
  );
}
