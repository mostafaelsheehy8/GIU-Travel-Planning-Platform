import { PublicAuthor } from '../users/public-author';
import { PublicItinerarySummary } from './itinerary.views';
import { PlaceNames } from './place-names';

/** The stored fields a public summary reads, from a lean query. */
export interface SummaryRow {
  _id: unknown;
  title: string;
  countryCodes: string[];
  startDate: string;
  days: { cityId: string }[];
  updatedAt: Date;
}

/**
 * One public itinerary as it appears in a list: public search (ITN-21) and
 * the author page (Member 8, BLG-12). The author is already in its public
 * form (toPublicAuthor), so no email can appear here.
 */
export function toPublicSummary(
  row: SummaryRow,
  author: PublicAuthor,
  names: PlaceNames,
): PublicItinerarySummary {
  return {
    id: String(row._id),
    title: row.title,
    countryCodes: row.countryCodes,
    countries: names.countriesOf(row.countryCodes),
    cities: names.citiesOfDays(row.days),
    startDate: row.startDate,
    dayCount: row.days.length,
    updatedAt: row.updatedAt,
    author,
  };
}
