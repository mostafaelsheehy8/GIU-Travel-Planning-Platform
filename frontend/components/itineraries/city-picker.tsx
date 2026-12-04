"use client";

import { Check } from "lucide-react";
import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import type { City, Country } from "@/lib/itineraries/types";
import { cn } from "@/lib/utils";

/**
 * Pick a day's city from the reference list (ITN-05, GEN-12). The backend
 * accepts any city, so all are listed, with the itinerary's own countries
 * first. The shared components have no city picker yet.
 */
export function CityPicker({
  cities,
  countries,
  preferredCountryCodes,
  value,
  onChange,
  invalid,
  describedBy,
}: {
  cities: City[];
  countries: Country[];
  /** The itinerary's countries; their cities are listed first. */
  preferredCountryCodes: string[];
  value: string;
  onChange: (cityId: string) => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [query, setQuery] = useState("");
  const listId = useId();
  const countryName = new Map(countries.map((c) => [c.code, c.name]));
  const rank = (city: City) => {
    const i = preferredCountryCodes.indexOf(city.countryCode);
    return i === -1 ? preferredCountryCodes.length : i;
  };
  const q = query.trim().toLowerCase();
  const shown = cities
    .filter((c) => !q || c.name.toLowerCase().includes(q) || (countryName.get(c.countryCode) ?? "").toLowerCase().includes(q))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));

  return (
    <div className="grid gap-2">
      <Input
        type="search"
        placeholder="Search cities or countries"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-controls={listId}
        aria-invalid={invalid}
        aria-describedby={describedBy}
      />
      <div id={listId} role="radiogroup" aria-label="City" className="max-h-52 overflow-y-auto rounded-lg border p-1">
        {cities.length === 0 ? (
          <p role="alert" className="px-2 py-3 text-center text-sm text-destructive">
            The city list could not load. Please reload the page.
          </p>
        ) : shown.length === 0 ? (
          <p className="px-2 py-3 text-center text-sm text-muted-foreground">No city matches “{query.trim()}”.</p>
        ) : (
          shown.map((city) => {
            const selected = city.cityId === value;
            return (
              <label
                key={city.cityId}
                className={cn(
                  // The radio itself is hidden, so the row shows its keyboard focus.
                  "flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  selected && "bg-muted font-medium",
                )}
              >
                <input
                  type="radio"
                  name={listId}
                  value={city.cityId}
                  checked={selected}
                  onChange={() => onChange(city.cityId)}
                  className="sr-only"
                />
                <span>
                  {city.name}
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    {countryName.get(city.countryCode) ?? city.countryCode}
                  </span>
                </span>
                {selected && <Check aria-hidden className="size-4" />}
              </label>
            );
          })
        )}
      </div>
    </div>
  );
}
