"use client";

import { useEffect, useState } from "react";
import { selectClass } from "@/components/admin/filter-bar";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import type { City, Country } from "@/lib/hotels/types";
import { cn } from "@/lib/utils";

/**
 * GEN-12: choose a country, then one of its official cities. The API takes
 * only the cityId; it sets the country from the city.
 *
 * Temporary, for the hotel forms: when Member 6 adds a shared city picker to
 * components/shared, the hotel forms switch to it and this file goes.
 */
export function CityPicker({
  cityId,
  countryCode,
  onChange,
  error,
}: {
  cityId: string;
  countryCode: string;
  onChange: (value: { cityId: string; countryCode: string }) => void;
  /** The caught API error; its "cityId" messages are shown. */
  error?: unknown;
}) {
  const [countries, setCountries] = useState<Country[] | null>(null);
  const [cities, setCities] = useState<City[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<Country[]>("/api/countries")
      .then((list) => !cancelled && setCountries(list))
      .catch(() => !cancelled && setLoadError("The list of countries could not be loaded. Reload the page."));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!countryCode) {
      setCities([]);
      return;
    }
    let cancelled = false;
    setCities(null);
    apiFetch<City[]>(`/api/cities?countryCode=${encodeURIComponent(countryCode)}`)
      .then((list) => !cancelled && setCities(list))
      .catch(() => !cancelled && setLoadError("The list of cities could not be loaded. Reload the page."));
    return () => {
      cancelled = true;
    };
  }, [countryCode]);

  const invalid = !!fieldMessages(error, "cityId");

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="grid gap-2">
        <Label htmlFor="countryCode">Country</Label>
        <select
          id="countryCode"
          value={countryCode}
          disabled={!countries}
          className={cn(selectClass, "h-9 w-full")}
          onChange={(e) => onChange({ countryCode: e.target.value, cityId: "" })}
        >
          <option value="">{countries ? "Choose a country" : "Loading…"}</option>
          {countries?.map((country) => (
            <option key={country.code} value={country.code}>
              {country.name}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="cityId">City</Label>
        <select
          id="cityId"
          name="cityId"
          value={cityId}
          disabled={!countryCode || !cities}
          aria-describedby="cityId-error"
          aria-invalid={invalid || undefined}
          className={cn(selectClass, "h-9 w-full")}
          onChange={(e) => onChange({ countryCode, cityId: e.target.value })}
        >
          <option value="">
            {!countryCode ? "Choose a country first" : cities ? "Choose a city" : "Loading…"}
          </option>
          {cities?.map((city) => (
            <option key={city.cityId} value={city.cityId}>
              {city.name}
            </option>
          ))}
        </select>
        <FieldErrors id="cityId-error" error={error} field="cityId" />
      </div>
      {loadError && (
        <p role="alert" className="text-sm text-destructive sm:col-span-2">
          {loadError}
        </p>
      )}
    </div>
  );
}
