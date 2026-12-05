"use server";

import { revalidatePath } from "next/cache";

/**
 * ITN-20: the public itinerary page is ISR, but making an itinerary private
 * (or deleting it) must remove it from public view at once, not after the
 * cache expires. Called after the owner's change has succeeded.
 *
 * Anyone can call a server action, so this only drops a cached page; the next
 * visitor gets a fresh copy from the API, which decides what is public.
 */
export async function refreshPublicItinerary(id: string): Promise<void> {
  if (!/^[a-f0-9]{24}$/i.test(id)) return;
  revalidatePath(`/itineraries/${id}`);
}
