"use client";

import { useState } from "react";
import { FieldErrors } from "@/components/shared/field-errors";
import {
  CityPicker,
  type CityValue,
  CountryPicker,
  type CountryValue,
} from "@/components/shared/place-picker";

/**
 * ITN-21: the country and city filters of public search, with the shared
 * pickers (GEN-12). Their `name`s add hidden inputs, so the plain GET form
 * still sends `countryCode` and `cityId`. Once a country is chosen, the city
 * list shows only its cities.
 */
export function SearchPlaceFilters({
  countryCode,
  cityId,
  errors,
}: {
  /** The values from the URL. */
  countryCode?: string;
  cityId?: string;
  errors: Record<string, string[]>;
}) {
  const [country, setCountry] = useState<CountryValue | null>(
    countryCode ? { countryCode } : null,
  );
  const [city, setCity] = useState<CityValue | null>(
    cityId ? { cityId } : null,
  );

  return (
    <>
      <div className="grid content-start gap-2">
        <CountryPicker
          id="countryCode"
          label="Country"
          name="countryCode"
          value={country}
          onChange={(next) => {
            setCountry(next);
            setCity(null); // a city of another country would match nothing
          }}
          invalid={!!errors.countryCode}
          describedBy="countryCode-error"
        />
        <FieldErrors id="countryCode-error" messages={errors.countryCode} />
      </div>
      <div className="grid content-start gap-2">
        <CityPicker
          id="cityId"
          label="City"
          name="cityId"
          value={city}
          onChange={setCity}
          countryCode={country?.countryCode}
          invalid={!!errors.cityId}
          describedBy="cityId-error"
        />
        <FieldErrors id="cityId-error" messages={errors.cityId} />
      </div>
    </>
  );
}
