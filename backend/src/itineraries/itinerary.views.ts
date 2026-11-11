import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PublicAuthor } from '../users/public-author';
import { ActivityView } from './activity.views';
import {
  BudgetEntryView,
  BudgetSummaryView,
  TransportCostView,
} from './budget.views';
import { ItineraryVisibility } from './schemas/itinerary.schema';

/** How an author appears to other users (ACC-12, ACC-16). */
export class PublicAuthorView implements PublicAuthor {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null for "Deleted user"',
  })
  id!: string | null;

  @ApiProperty({ example: 'Baraa Tantawy' })
  name!: string;
}

/** ITN-21: a country with its name, for readers. */
export class CountryNameView {
  @ApiProperty({ example: 'EG', description: 'Official country code' })
  code!: string;

  @ApiProperty({ example: 'Egypt' })
  name!: string;
}

/** ITN-21: a city with its name, for readers. */
export class CityNameView {
  @ApiProperty({ example: 'cairo', description: 'Official city id' })
  cityId!: string;

  @ApiProperty({ example: 'Cairo' })
  name!: string;
}

/**
 * One public itinerary in a list: the author page (Member 8, BLG-12) and
 * public search (ITN-21). Never includes the author's email.
 */
export class PublicItinerarySummary {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'Five days in Egypt' })
  title!: string;

  @ApiProperty({
    type: [String],
    example: ['EG'],
    description: 'Official country codes',
  })
  countryCodes!: string[];

  @ApiProperty({
    type: [CountryNameView],
    description: 'The same countries as countryCodes, with their names',
  })
  countries!: CountryNameView[];

  @ApiProperty({
    type: [CityNameView],
    description: 'The different cities of the days, in the order first visited',
  })
  cities!: CityNameView[];

  @ApiProperty({ example: '2026-12-20', description: 'YYYY-MM-DD' })
  startDate!: string;

  @ApiProperty({ example: 5, description: 'The duration in days' })
  dayCount!: number;

  @ApiProperty()
  updatedAt!: Date;

  @ApiProperty({ type: PublicAuthorView })
  author!: PublicAuthorView;
}

/** ITN-21: one page of public search results. */
export class PublicItinerariesPage {
  @ApiProperty({ type: [PublicItinerarySummary] })
  data!: PublicItinerarySummary[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 10 })
  pageSize!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}

/** ITN-03: one row of the owner's own list. */
export class ItineraryListItem {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'Five days in Egypt' })
  title!: string;

  @ApiProperty({ type: [String], example: ['EG'] })
  countryCodes!: string[];

  @ApiProperty({ example: '2026-12-20' })
  startDate!: string;

  @ApiProperty({ example: 5 })
  dayCount!: number;

  @ApiProperty({ enum: ItineraryVisibility })
  visibility!: ItineraryVisibility;

  @ApiProperty()
  updatedAt!: Date;
}

export class ItineraryListPage {
  @ApiProperty({ type: [ItineraryListItem] })
  data!: ItineraryListItem[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 10 })
  pageSize!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}

/** ITN-05: a day's number and date are computed from its position and the start date. */
export class ItineraryDayView {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 1 })
  dayNumber!: number;

  @ApiProperty({ example: '2026-12-20' })
  date!: string;

  @ApiProperty({
    example: 'cairo',
    description: 'Official city id (Cities.csv)',
  })
  cityId!: string;

  @ApiPropertyOptional()
  notes?: string;

  @ApiProperty({
    type: [ActivityView],
    description:
      'ITN-10: timed activities first, earliest first, then those with no time',
  })
  activities!: ActivityView[];

  @ApiProperty({
    type: [BudgetEntryView],
    description:
      'ITN-14: in the order added. Totals are in the budget summary.',
  })
  budgetEntries!: BudgetEntryView[];

  @ApiProperty({
    type: [TransportCostView],
    description:
      'ITN-16: in the order added. Totals are in the budget summary.',
  })
  transportCosts!: TransportCostView[];
}

/**
 * ITN-09: consecutive days in the same city. The budget subtotal is added
 * with budgets (ITN-14).
 */
export class CityGroupView {
  @ApiProperty({ example: 1, description: 'Used to pick a group in ITN-25' })
  groupNumber!: number;

  @ApiProperty({ example: 'cairo' })
  cityId!: string;

  @ApiProperty({ example: 1 })
  firstDayNumber!: number;

  @ApiProperty({ example: 3 })
  lastDayNumber!: number;

  @ApiProperty({ example: '2026-12-20', description: "The group's first day" })
  startDate!: string;

  @ApiProperty({ example: '2026-12-22', description: "The group's last day" })
  endDate!: string;

  @ApiProperty({ example: 3 })
  dayCount!: number;

  @ApiProperty({ type: [String] })
  dayIds!: string[];
}

/** ITN-21: who the clone came from. */
export class ClonedFromView {
  @ApiProperty()
  itineraryId!: string;

  @ApiProperty({ type: PublicAuthorView })
  author!: PublicAuthorView;
}

/** ITN-03: the full itinerary, as its owner sees it. */
export class ItineraryDetail {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ type: [String], example: ['EG'] })
  countryCodes!: string[];

  @ApiProperty({ example: '2026-12-20' })
  startDate!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-12-24',
    description: "The last day's date, or null with no days",
  })
  endDate!: string | null;

  @ApiProperty({ example: 5 })
  dayCount!: number;

  @ApiProperty({ enum: ItineraryVisibility })
  visibility!: ItineraryVisibility;

  @ApiProperty({
    description: 'GEN-10: hidden by an admin; only you and admins see it',
  })
  isHidden!: boolean;

  @ApiProperty({ type: ClonedFromView, nullable: true })
  clonedFrom!: ClonedFromView | null;

  @ApiProperty({ type: [ItineraryDayView] })
  days!: ItineraryDayView[];

  @ApiProperty({ type: [CityGroupView] })
  groups!: CityGroupView[];

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

/**
 * ITN-21: a public itinerary as anyone may read it: the author, the days with
 * their activities, and the budget. Read-only; never includes the author's
 * email. `isHidden` is true only for the author and admins looking at an
 * itinerary an admin has hidden (GEN-10); nobody else can open it.
 */
export class PublicItineraryDetail extends ItineraryDetail {
  @ApiProperty({ type: PublicAuthorView })
  author!: PublicAuthorView;

  @ApiProperty({ type: [CountryNameView] })
  countries!: CountryNameView[];

  @ApiProperty({
    type: [CityNameView],
    description: 'The different cities of the days, in the order first visited',
  })
  cities!: CityNameView[];

  @ApiProperty({
    type: BudgetSummaryView,
    description:
      'Totals by category, by day and by city group: per currency as entered, and converted to the display currency. The `converted` blocks are null when no exchange rates are available.',
  })
  budget!: BudgetSummaryView;
}
