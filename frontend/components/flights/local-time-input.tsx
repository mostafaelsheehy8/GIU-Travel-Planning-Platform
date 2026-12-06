"use client";

import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * FLT-03, FLT-05, GEN-06: a wall-clock time at one airport, entered as
 * `datetime-local` and sent as it is ("2026-12-01T08:30", no offset). The
 * label names the airport's time zone so the moderator knows which clock
 * they are typing in; the API converts it to UTC with that zone.
 */
export function LocalTimeInput({
  id,
  label,
  airportCode,
  timeZone,
  value,
  onChange,
  error,
  disabled,
}: {
  /** Also the DTO field name (departureLocal or arrivalLocal). */
  id: "departureLocal" | "arrivalLocal";
  label: string;
  airportCode?: string;
  timeZone?: string;
  value: string;
  onChange: (value: string) => void;
  error: unknown;
  disabled?: boolean;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>
        {label}
        {timeZone ? ` (local time at ${airportCode ?? "the airport"})` : ""}
      </Label>
      <Input
        id={id}
        type="datetime-local"
        step={60}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        aria-invalid={!!fieldMessages(error, id) || undefined}
        aria-describedby={`${id}-zone ${id}-error`}
      />
      <p id={`${id}-zone`} className="text-xs text-muted-foreground">
        {timeZone ? `Time zone: ${timeZone}` : "Choose the airport first to see its time zone."}
      </p>
      <FieldErrors id={`${id}-error`} error={error} field={id} />
    </div>
  );
}
