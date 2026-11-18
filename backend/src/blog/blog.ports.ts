import { Page } from '../common/pagination';

/** What the blog module needs from other members' modules. */

/** One public itinerary on an author page (BLG-12), as agreed with Member 7. */
export interface PublicItinerarySummary {
  id: string;
  title: string;
  /** Official country codes such as "EG". */
  countryCodes: string[];
  /** The same countries, with their names (ITN-21). */
  countries: { code: string; name: string }[];
  /** The different cities of the days, in the order first visited. */
  cities: { cityId: string; name: string }[];
  startDate: Date | string;
  dayCount: number;
  updatedAt: Date | string;
  author: { id: string | null; name: string };
}

/**
 * Member 7 (ITN-20): the public, non-hidden itineraries of one user, 10 per
 * page. Gives an empty page when the owner is deactivated.
 * BlogModule provides this token with `useExisting: ItinerariesService`.
 */
export const PUBLIC_ITINERARIES = Symbol('PUBLIC_ITINERARIES');
export interface PublicItineraries {
  findPublicByOwner(
    userId: string,
    page: number,
  ): Promise<Page<PublicItinerarySummary>>;
}
