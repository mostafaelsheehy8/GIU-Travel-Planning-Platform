import { Logger } from '@nestjs/common';
import { Page, toPage } from '../common/pagination';

/**
 * What the blog module needs from other members' modules. Each default below
 * is temporary: the owner's module replaces it once it is on develop.
 */

/** One public itinerary on an author page (BLG-12), as agreed with Member 7. */
export interface PublicItinerarySummary {
  id: string;
  title: string;
  /** Official country codes such as "EG". */
  countryCodes: string[];
  startDate: Date | string;
  dayCount: number;
  updatedAt: Date | string;
  author: { id: string | null; name: string };
}

/**
 * Member 7 (ITN-20): the public, non-hidden itineraries of one user, 10 per
 * page. Gives an empty page when the owner is deactivated.
 * When ItinerariesModule is on develop, import it in BlogModule and provide
 * this token with `useExisting: ItinerariesService`.
 */
export const PUBLIC_ITINERARIES = Symbol('PUBLIC_ITINERARIES');
export interface PublicItineraries {
  findPublicByOwner(
    userId: string,
    page: number,
  ): Promise<Page<PublicItinerarySummary>>;
}

const logger = new Logger('BlogIntegration');
let warned = false;

/** Until Member 7's code is merged, author pages show no itineraries. */
export const itinerariesNotConnected: PublicItineraries = {
  findPublicByOwner: async (_userId, page) => {
    if (!warned) {
      warned = true;
      logger.warn(
        'Itineraries are not connected yet (Member 7); author pages show no itineraries',
      );
    }
    return toPage([], 0, page);
  },
};
