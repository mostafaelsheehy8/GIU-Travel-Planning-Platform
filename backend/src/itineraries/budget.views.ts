import { ApiProperty } from '@nestjs/swagger';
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
// Budget summary (ITN-14, ITN-09). Amounts are in each currency's smallest
// unit, and every totals list has one line per currency used. Totals converted
// to the user's currency are added with ITN-18.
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
    type: [CurrencyTotalsView],
    description: "The day's totals: one line per currency used on this day",
  })
  totals!: CurrencyTotalsView[];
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
}
