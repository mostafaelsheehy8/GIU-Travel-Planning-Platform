/**
 * What the favourites module (BON-02, Member 4) needs from Member 7's
 * itineraries, behind a token so the tests can use a fake. Bound in
 * FavouritesModule over ItinerariesService.
 */
import { PublicItinerarySummary } from '../itineraries/itinerary.views';

export const FAVOURITE_ITINERARIES = Symbol('FAVOURITE_ITINERARIES');
export interface FavouriteItineraries {
  /**
   * Whether other users can see the itinerary: PUBLIC, not hidden, and its
   * owner not deactivated. False for an unknown or malformed id.
   */
  isPublic(id: string): Promise<boolean>;

  /**
   * The public summary of each of these itineraries that is still public by
   * the same rule as isPublic; the others are left out. Any order.
   */
  findPublicSummaries(ids: string[]): Promise<PublicItinerarySummary[]>;
}
