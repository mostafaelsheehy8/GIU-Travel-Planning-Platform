"use client";

import { useEffect, useState } from "react";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import type { City, Country } from "@/lib/hotels/types";
import { NativeSelect } from "./native-select";

/**
 * HTL-11: one country, and optionally one of its cities (GEN-12 reference
 * data). With no city chosen the search covers the whole country.
 *
 * Temporary until Member 6's shared place picker is ready; it has the same
 * job, so it can be swapped without changing the search form.
 */
export function PlaceSelect({
  countries,
  country,
  city,
  initialCities,
  onChange,
  invalid,
  describedBy,
}: {
  countries: Country[];
  country: string;
  city: string;
  /** The chosen country's cities, loaded by the server page. */
  initialCities: City[];
  onChange: (place: { country: string; city: string }) => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [cities, setCities] = useState<City[]>(initialCities);
  const [loadedFor, setLoadedFor] = useState(country);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  // Loads the cities whenever the country changes (public route, small list).
  useEffect(() => {
    if (!country || country === loadedFor) return;
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    apiFetch<City[]>(`/api/cities?countryCode=${encodeURIComponent(country)}`)
      .then((list) => {
        if (cancelled) return;
        setCities(list);
        setLoadedFor(country);
      })
      .catch(() => !cancelled && setFailed(true))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [country, loadedFor]);

  const shownCities = country && loadedFor === country ? cities : [];

  return (
    <>
      <div className="grid gap-1.5">
        <Label htmlFor="country">Country</Label>
        <NativeSelect
          id="country"
          required
          value={country}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange({ country: e.target.value, city: "" })}
        >
          <option value="">Choose a country</option>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="city">City</Label>
        <NativeSelect
          id="city"
          value={city}
          disabled={!country || loading}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange({ country, city: e.target.value })}
        >
          <option value="">{loading ? "Loading cities…" : "Any city"}</option>
          {shownCities.map((c) => (
            <option key={c.cityId} value={c.cityId}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        {failed && (
          <p role="alert" className="text-xs text-destructive">
            Cities could not be loaded; you can still search the whole country.
          </p>
        )}
      </div>
    </>
  );
}
