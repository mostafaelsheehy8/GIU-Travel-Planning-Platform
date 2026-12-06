import "server-only";

import { serverFetch } from "@/lib/api/server";
import { Role } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";
import type { Airline } from "./types";

/**
 * For /airline pages (FLT-01, FLT-08, FLT-09): the signed-in moderator's
 * airline, read per request (Dynamic SSR). Null when the account is not
 * linked to an airline. Same pattern as Member 4's `lib/hotels/my-hotel.ts`.
 * The API still checks ownership on every write.
 */
export async function loadMyAirline(): Promise<Airline | null> {
  const airlineId = await myAirlineId();
  if (!airlineId) return null;
  // GET /api/airlines/:id returns the profile with both policies.
  return serverFetch<Airline>(`/api/airlines/${airlineId}`);
}

/** Only the moderator's airline id, for pages that do not need the profile. */
export async function myAirlineId(): Promise<string | null> {
  const user = await requireUser([Role.AIRLINE_MODERATOR]);
  return user.assignedProvider?.type === "airline" ? user.assignedProvider.id : null;
}
