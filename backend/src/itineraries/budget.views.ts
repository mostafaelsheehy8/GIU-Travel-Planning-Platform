import { ApiProperty } from '@nestjs/swagger';
import { BookingLinkView } from './booking-link.views';
import {
  BUDGET_CATEGORIES,
  BudgetCategory,
} from './schemas/budget-entry.schema';
import {
  TRANSPORT_MODES,
  TransportMode,
} from './schemas/transport-cost.schema';

/** ITN-14: one budget entry of a day. */
export class BudgetEntryView {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  itineraryId!: string;

  @ApiProperty()
  dayId!: string;

  @ApiProperty({ enum: BUDGET_CATEGORIES })
  category!: BudgetCategory;

  @ApiProperty({ example: 2500, description: 'Integer minor units' })
  amount!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;
}

/** ITN-16: one intercity transport cost, counted on a day. */
export class TransportCostView {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  itineraryId!: string;

  @ApiProperty()
  dayId!: string;

  @ApiProperty({ enum: TRANSPORT_MODES })
  mode!: TransportMode;

  @ApiProperty({ example: 'cairo' })
  fromCityId!: string;

  @ApiProperty({ example: 'dubai' })
  toCityId!: string;

  @ApiProperty({ example: 30000, description: 'Integer minor units' })
  amount!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;
}

/** The stored fields the views read, from a lean query or toObject(). */
export interface StoredBudgetEntry {
  _id: unknown;
  itineraryId: unknown;
  dayId: unknown;
  category: BudgetCategory;
  amount: number;
  currency: string;
}

export interface StoredTransportCost {
  _id: unknown;
  itineraryId: unknown;
  dayId: unknown;
  mode: TransportMode;
  fromCityId: string;
  toCityId: string;
  amount: number;
  currency: string;
}

export function toBudgetEntryView(entry: StoredBudgetEntry): BudgetEntryView {
  return {
    id: String(entry._id),
    itineraryId: String(entry.itineraryId),
    dayId: String(entry.dayId),
    category: entry.category,
    amount: entry.amount,
    currency: entry.currency,
  };
}

export function toTransportCostView(
  cost: StoredTransportCost,
): TransportCostView {
  return {
    id: String(cost._id),
    itineraryId: String(cost.itineraryId),
    dayId: String(cost.dayId),
    mode: cost.mode,
    fromCityId: cost.fromCityId,
    toCityId: cost.toCityId,
    amount: cost.amount,
    currency: cost.currency,
  };
}

/**
 * Items keyed by day id, each day's list in the order the items were added
 * (ids of new documents increase over time).
 */
export function byDayInOrderAdded<T extends { id: string; dayId: string }>(
  items: T[],
): Map<string, T[]> {
  const byDay = new Map<string, T[]>();
  for (const item of [...items].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const list = byDay.get(item.dayId);
    if (list) list.push(item);
    else byDay.set(item.dayId, [item]);
  }
  return byDay;
}

// -----------------------------------------------------------------------------
// Budget summary (ITN-14, ITN-09, ITN-18). Amounts are in each currency's
// smallest unit. Every `totals` list has one line per currency used, exactly
// as entered; every `converted` block is the same total in the display
// currency (ITN-18).
// -----------------------------------------------------------------------------

/** ITN-14: the four categories plus intercity transport (ITN-16) as its own line. */
export class CategoryTotalsView {
  @ApiProperty({ example: 4500 })
  food!: number;

  @ApiProperty({ example: 20000 })
  accommodation!: number;

  @ApiProperty({ example: 1000 })
  inCityTransport!: number;

  @ApiProperty({
    example: 3000,
    description:
      'Budget entries in the activities category plus activity costs (ITN-10)',
  })
  activities!: number;

  @ApiProperty({ example: 30000, description: 'Transport costs (ITN-16)' })
  intercityTransport!: number;
}

export class CurrencyTotalsView {
  @ApiProperty({ example: 'USD' })
  currency!: string;

  @ApiProperty({ type: CategoryTotalsView })
  byCategory!: CategoryTotalsView;

  @ApiProperty({
    example: 58500,
    description: 'The sum of the five category lines',
  })
  total!: number;
}

export class CurrencyTotalView {
  @ApiProperty({ example: 'USD' })
  currency!: string;

  @ApiProperty({ example: 58500 })
  total!: number;
}

/**
 * ITN-21 (team decision): the public view of an itinerary still answers when
 * a conversion is needed and no exchange rates are available; it then leaves
 * the converted totals out. The owner's budget summary answers 503 instead.
 */
const NULL_IN_PUBLIC_VIEW =
  'Null only in the public view of an itinerary, when a conversion is needed and no exchange rates are available.';

/** ITN-18: a total in the display currency, in that currency's smallest unit. */
export class ConvertedTotalsView {
  @ApiProperty({ type: CategoryTotalsView })
  byCategory!: CategoryTotalsView;

  @ApiProperty({
    example: 61240,
    description: 'The sum of the five category lines',
  })
  total!: number;
}

export class ConvertedGroupTotalView {
  @ApiProperty({ example: 61240 })
  total!: number;
}

/**
 * ITN-18: the itinerary's totals in the display currency. Each day's category
 * amount is converted and rounded first and the totals are sums of those, so
 * the day totals, the group subtotals and this total always agree exactly.
 */
export class ConvertedSummaryView extends ConvertedTotalsView {
  @ApiProperty({
    example: 'EUR',
    description:
      'The display currency: ?currency=, else the user’s preferred currency, else USD',
  })
  currency!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-11-10',
    description:
      'The day (Africa/Cairo) the exchange rates used were fetched. An earlier date means the API was unavailable and cached rates were used. Null when nothing needed converting.',
  })
  rateDate!: string | null;
}

export class BudgetSummaryDayView {
  @ApiProperty()
  dayId!: string;

  @ApiProperty({ example: 1 })
  dayNumber!: number;

  @ApiProperty({ example: '2026-12-20' })
  date!: string;

  @ApiProperty({ example: 'cairo' })
  cityId!: string;

  @ApiProperty({ type: [BudgetEntryView] })
  budgetEntries!: BudgetEntryView[];

  @ApiProperty({ type: [TransportCostView] })
  transportCosts!: TransportCostView[];

  @ApiProperty({
    type: [BookingLinkView],
    description:
      'ITN-27: bookings linked to this day, read again now. Those with counted true are in the totals: a hotel stay under accommodation, a flight trip under intercityTransport. Always empty in the public view.',
  })
  bookings!: BookingLinkView[];

  @ApiProperty({
    type: [CurrencyTotalsView],
    description: "The day's totals: one line per currency used on this day",
  })
  totals!: CurrencyTotalsView[];

  @ApiProperty({
    type: ConvertedTotalsView,
    nullable: true,
    description: `ITN-18: the day's total in the display currency. ${NULL_IN_PUBLIC_VIEW}`,
  })
  converted!: ConvertedTotalsView | null;
}

/** ITN-09: a city group with its day count and budget subtotal. */
export class BudgetSummaryGroupView {
  @ApiProperty({ example: 1 })
  groupNumber!: number;

  @ApiProperty({ example: 'cairo' })
  cityId!: string;

  @ApiProperty({ example: 1 })
  firstDayNumber!: number;

  @ApiProperty({ example: 3 })
  lastDayNumber!: number;

  @ApiProperty({ example: 3 })
  dayCount!: number;

  @ApiProperty({
    type: [CurrencyTotalView],
    description: "The group's budget subtotal: one line per currency used",
  })
  totals!: CurrencyTotalView[];

  @ApiProperty({
    type: ConvertedGroupTotalView,
    nullable: true,
    description: `ITN-18: the group's subtotal in the display currency. ${NULL_IN_PUBLIC_VIEW}`,
  })
  converted!: ConvertedGroupTotalView | null;
}

export class BudgetSummaryView {
  @ApiProperty()
  itineraryId!: string;

  @ApiProperty({ type: [BudgetSummaryDayView] })
  days!: BudgetSummaryDayView[];

  @ApiProperty({ type: [BudgetSummaryGroupView] })
  groups!: BudgetSummaryGroupView[];

  @ApiProperty({
    type: [CurrencyTotalsView],
    description: "The itinerary's totals: one line per currency used",
  })
  totals!: CurrencyTotalsView[];

  @ApiProperty({
    type: ConvertedSummaryView,
    nullable: true,
    description: `ITN-18: the itinerary's totals in the display currency, with the rate date. ${NULL_IN_PUBLIC_VIEW}`,
  })
  converted!: ConvertedSummaryView | null;
}
