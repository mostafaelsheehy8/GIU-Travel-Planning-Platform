import "server-only";

import { serverFetch } from "@/lib/api/server";
import { Role } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";
import { assignedHotelId, type HotelProfile } from "./types";

/**
 * For /hotel-manage pages: the signed-in moderator's hotel, read per request
 * (Dynamic SSR). Null when the account is not linked to a hotel. The API
 * still checks ownership on every request.
 */
export async function loadMyHotel(): Promise<HotelProfile | null> {
  const hotelId = await myHotelId();
  if (!hotelId) return null;
  // Member 5's GET /api/hotels/:id returns the profile, photos and policy.
  return serverFetch<HotelProfile>(`/api/hotels/${hotelId}`);
}

/** Only the moderator's hotel id, for pages that do not need the profile. */
export async function myHotelId(): Promise<string | null> {
  const user = await requireUser([Role.HOTEL_MODERATOR]);
  return assignedHotelId(user);
}
