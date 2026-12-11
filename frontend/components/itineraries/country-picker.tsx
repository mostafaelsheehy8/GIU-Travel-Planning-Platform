"use client";

import { X } from "lucide-react";
import { useId, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { Country } from "@/lib/itineraries/types";

/**
 * Pick one or more countries from the reference list (ITN-01, GEN-12). The
 * shared components have no country picker yet, so this one lives here.
 * Selected countries show as chips above a searchable checkbox list.
 */
export function CountryPicker({
  countries,
  value,
  onChange,
  invalid,
  describedBy,
}: {
  countries: Country[];
  /** Selected country codes, in the order picked. */
  value: string[];
  onChange: (codes: string[]) => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [query, setQuery] = useState("");
  const listId = useId();
  const names = new Map(countries.map((c) => [c.code, c.name]));
  const q = query.trim().toLowerCase();
  const shown = q ? countries.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q) : countries;

  const toggle = (code: string, on: boolean) =>
    onChange(on ? [...value, code] : value.filter((c) => c !== code));

  return (
    <div className="grid gap-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Selected countries">
          {value.map((code) => (
            <li key={code} className="inline-flex items-center gap-1 rounded-full bg-secondary py-0.5 pr-1 pl-2.5 text-xs font-medium">
              {names.get(code) ?? code}
              <button
                type="button"
                onClick={() => toggle(code, false)}
                className="rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                aria-label={`Remove ${names.get(code) ?? code}`}
              >
                <X className="size-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Input
        type="search"
        placeholder="Search countries"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-controls={listId}
        aria-invalid={invalid}
        aria-describedby={describedBy}
      />
      <div id={listId} role="group" aria-label="Countries" className="max-h-44 overflow-y-auto rounded-lg border p-1">
        {countries.length === 0 ? (
          <p role="alert" className="px-2 py-3 text-center text-sm text-destructive">
            The country list could not load. Please reload the page.
          </p>
        ) : shown.length === 0 ? (
          <p className="px-2 py-3 text-center text-sm text-muted-foreground">No country matches “{query.trim()}”.</p>
        ) : (
          shown.map((country) => {
            const id = `${listId}-${country.code}`;
            return (
              <label key={country.code} htmlFor={id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                <Checkbox id={id} checked={value.includes(country.code)} onCheckedChange={(on) => toggle(country.code, on === true)} />
                {country.name}
              </label>
            );
          })
        )}
      </div>
    </div>
  );
}
