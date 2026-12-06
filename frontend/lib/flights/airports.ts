import "server-only";

import type { Airport } from "@/components/shared/airport-picker";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";

/**
 * The airport for an IATA code, from the public `GET /api/airports?q=`
 * (FLT-02). Null when the code is unknown or the lookup fails, so a page can
 * fall back to the bare code.
 */
export async function findAirport(code: string | undefined): Promise<Airport | null> {
  if (!code) return null;
  try {
    const page = await serverFetch<Page<Airport>>(`/api/airports?q=${encodeURIComponent(code)}`, {
      onUnauthorized: "throw",
    });
    return page.data.find((a) => a.iataCode === code.toUpperCase()) ?? null;
  } catch {
    return null;
  }
}

/** "Cairo (CAI)", or just "CAI" when the airport could not be looked up. */
export function airportName(code: string, airport: Airport | null): string {
  return airport ? `${airport.city.name} (${code})` : code;
}
