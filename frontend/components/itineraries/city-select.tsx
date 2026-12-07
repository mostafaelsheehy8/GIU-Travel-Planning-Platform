"use client";

import type { City, Country } from "@/lib/itineraries/types";
import { cn } from "@/lib/utils";
import { SELECT_CLASS } from "./money-field";

/**
 * A compact city menu for the transport form (ITN-16), which needs two
 * cities in one dialog. Grouped by country, the itinerary's countries first.
 * Any reference city is allowed, as the backend accepts.
 */
export function CitySelect({
  id,
  cities,
  countries,
  preferredCountryCodes,
  value,
  onChange,
  invalid,
  describedBy,
}: {
  id: string;
  cities: City[];
  countries: Country[];
  preferredCountryCodes: string[];
  value: string;
  onChange: (cityId: string) => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const rank = (code: string) => {
    const i = preferredCountryCodes.indexOf(code);
    return i === -1 ? preferredCountryCodes.length : i;
  };
  const groups = [...countries]
    .sort((a, b) => rank(a.code) - rank(b.code) || a.name.localeCompare(b.name))
    .map((country) => ({ country, cities: cities.filter((c) => c.countryCode === country.code) }))
    .filter((g) => g.cities.length > 0);

  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-invalid={invalid}
      aria-describedby={describedBy}
      className={cn(SELECT_CLASS, "w-full")}
    >
      <option value="" disabled>
        {cities.length === 0 ? "The city list could not load" : "Choose a city"}
      </option>
      {groups.map(({ country, cities: list }) => (
        <optgroup key={country.code} label={country.name}>
          {list.map((city) => (
            <option key={city.cityId} value={city.cityId}>
              {city.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
