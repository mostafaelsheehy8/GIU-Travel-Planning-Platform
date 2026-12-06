"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { OptionCombobox, type ComboOption } from "./option-combobox";
import { citiesPath, useReferenceList, type City, type Country } from "./reference-data";

export type { City, Country } from "./reference-data";

export type PlaceMode = "city" | "country" | "either";
export type CityValue = { cityId: string };
export type CountryValue = { countryCode: string };
/** "either" mode: a city, or a whole country. Tell them apart with `"cityId" in value`. */
export type PlaceValue = CityValue | CountryValue;

/** The value type for each mode. */
export type PlaceValueFor<M extends PlaceMode> = M extends "city"
  ? CityValue
  : M extends "country"
    ? CountryValue
    : PlaceValue;

interface CommonProps {
  id: string;
  label: string;
  required?: boolean;
  disabled?: boolean;
  /** Set when the API returned a field error for this input (GEN-02). */
  invalid?: boolean;
  /** Id of the FieldErrors element, for `aria-describedby`. */
  describedBy?: string;
  className?: string;
}

/**
 * GEN-12: pick a city, a country, or either, from the seeded reference data
 * (`GET /api/countries`, `GET /api/cities?countryCode=`). Values use the
 * official dataset IDs, as the API expects: `{ cityId }` (e.g. "cairo") or
 * `{ countryCode }` (e.g. "EG").
 *
 *   const [city, setCity] = useState<CityValue | null>(null);
 *   <PlacePicker mode="city" id="city" label="City" value={city} onChange={setCity} />
 *
 * - "city": one box of cities; `countryCode` limits it to one country.
 * - "country": one box of countries.
 * - "either": a Country box, then an optional City box narrowed to that
 *   country. The value is the city once one is chosen, otherwise the country.
 *
 * With `name` (city and country modes), a hidden input carries the ID for a
 * plain `<form>`.
 */
export function PlacePicker<M extends PlaceMode>(
  props: CommonProps & {
    mode: M;
    value: PlaceValueFor<M> | null;
    onChange: (value: PlaceValueFor<M> | null) => void;
    /** "city" mode only: list just this country's cities. */
    countryCode?: string;
    /** "city" and "country" modes: name of a hidden input with the ID. */
    name?: string;
  },
) {
  const { mode, value, onChange, countryCode, name, ...common } = props;
  // The casts are safe: each branch only produces the value type of its mode.
  const emit = onChange as (value: PlaceValue | null) => void;
  const current = value as PlaceValue | null;

  if (mode === "country") {
    const code = current && "countryCode" in current ? current.countryCode : null;
    return (
      <>
        <CountryBox {...common} value={code} onChange={(c) => emit(c ? { countryCode: c } : null)} />
        {name && <input type="hidden" name={name} value={code ?? ""} />}
      </>
    );
  }
  if (mode === "city") {
    const cityId = current && "cityId" in current ? current.cityId : null;
    return (
      <>
        <CityBox {...common} countryCode={countryCode} value={cityId} onChange={(c) => emit(c ? { cityId: c } : null)} />
        {name && <input type="hidden" name={name} value={cityId ?? ""} />}
      </>
    );
  }
  return <EitherBoxes {...common} value={current} onChange={emit} />;
}

function CountryBox({
  value,
  onChange,
  placeholder = "Search countries",
  ...common
}: CommonProps & { value: string | null; onChange: (code: string | null) => void; placeholder?: string }) {
  const { data, error, loading, retry } = useReferenceList<Country>("/api/countries");
  const options = useMemo<ComboOption[]>(
    () => (data ?? []).map((c) => ({ value: c.code, label: c.name, hint: c.code })),
    [data],
  );
  return (
    <OptionCombobox
      {...common}
      options={options}
      value={value}
      onChange={onChange}
      loading={loading}
      error={error}
      onRetry={retry}
      placeholder={placeholder}
      emptyText="No countries match"
    />
  );
}

function CityBox({
  value,
  onChange,
  countryCode,
  placeholder = "Search cities",
  ...common
}: CommonProps & {
  value: string | null;
  onChange: (cityId: string | null) => void;
  countryCode?: string | null;
  placeholder?: string;
}) {
  const cities = useReferenceList<City>(citiesPath(countryCode));
  // Country names for the second line; the same cached request as CountryBox.
  const countries = useReferenceList<Country>("/api/countries");
  const options = useMemo<ComboOption[]>(() => {
    const countryName = new Map((countries.data ?? []).map((c) => [c.code, c.name]));
    return (cities.data ?? []).map((c) => ({
      value: c.cityId,
      label: c.name,
      hint: countryName.get(c.countryCode) ?? c.countryCode,
    }));
  }, [cities.data, countries.data]);
  return (
    <OptionCombobox
      {...common}
      options={options}
      value={value}
      onChange={onChange}
      loading={cities.loading}
      error={cities.error}
      onRetry={cities.retry}
      placeholder={placeholder}
      emptyText="No cities match"
    />
  );
}

/** "either" mode: Country, then an optional City in that country. */
function EitherBoxes({
  id,
  label,
  value,
  onChange,
  required,
  disabled,
  invalid,
  describedBy,
  className,
}: CommonProps & { value: PlaceValue | null; onChange: (value: PlaceValue | null) => void }) {
  const hintId = useId();
  const [country, setCountry] = useState<string | null>(
    value && "countryCode" in value ? value.countryCode : null,
  );

  // A city value from the parent: find its country (all cities, cached).
  const cityId = value && "cityId" in value ? value.cityId : null;
  const allCities = useReferenceList<City>(cityId && !country ? citiesPath() : null);
  useEffect(() => {
    const city = allCities.data?.find((c) => c.cityId === cityId);
    if (city) setCountry(city.countryCode);
  }, [allCities.data, cityId]);

  // A country value from the parent replaces the one chosen here.
  useEffect(() => {
    if (value && "countryCode" in value) setCountry(value.countryCode);
  }, [value]);

  function chooseCountry(code: string | null) {
    setCountry(code);
    onChange(code ? { countryCode: code } : null);
  }

  function chooseCity(next: string | null) {
    if (next) onChange({ cityId: next });
    else onChange(country ? { countryCode: country } : null);
  }

  return (
    <fieldset className={className} aria-describedby={describedBy}>
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <CountryBox
          id={`${id}-country`}
          label="Country"
          value={country}
          onChange={chooseCountry}
          required={required}
          disabled={disabled}
          invalid={invalid}
        />
        <CityBox
          id={`${id}-city`}
          label="City (optional)"
          countryCode={country}
          value={cityId}
          onChange={chooseCity}
          disabled={disabled || !country}
          invalid={invalid}
          describedBy={hintId}
          placeholder={country ? "Any city" : "Choose a country first"}
        />
      </div>
      <p id={hintId} className="mt-1.5 text-xs text-muted-foreground">
        Leave the city empty to choose the whole country.
      </p>
    </fieldset>
  );
}

/**
 * GEN-12: PlacePicker in "city" mode. The value is `{ cityId }`.
 *
 *   <CityPicker id="city" label="City" value={city} onChange={setCity} countryCode="EG" />
 */
export function CityPicker(
  props: CommonProps & {
    value: CityValue | null;
    onChange: (value: CityValue | null) => void;
    /** List just this country's cities. */
    countryCode?: string;
    name?: string;
  },
) {
  return <PlacePicker mode="city" {...props} />;
}

/**
 * GEN-12: PlacePicker in "country" mode. The value is `{ countryCode }`.
 *
 *   <CountryPicker id="country" label="Country" value={country} onChange={setCountry} />
 */
export function CountryPicker(
  props: CommonProps & {
    value: CountryValue | null;
    onChange: (value: CountryValue | null) => void;
    name?: string;
  },
) {
  return <PlacePicker mode="country" {...props} />;
}
