import { ActivityView } from './activity.views';
import {
  BudgetEntryView,
  BudgetSummaryView,
  byDayInOrderAdded,
  CategoryTotalsView,
  ConvertedTotalsView,
  CurrencyTotalsView,
  TransportCostView,
} from './budget.views';
import { BookingLinkView } from './booking-link.views';
import { CityGroup, NumberedDay } from './itinerary-days';
import { LinkedBookingType } from './schemas/booking-link.schema';
import { BudgetCategory } from './schemas/budget-entry.schema';

type SummaryCategory = keyof CategoryTotalsView;

/** One amount that counts towards the totals of a day. */
export interface BudgetLine {
  dayId: string;
  category: SummaryCategory;
  amount: number;
  currency: string;
}

const ENTRY_CATEGORY: Record<BudgetCategory, SummaryCategory> = {
  food: 'food',
  accommodation: 'accommodation',
  in_city_transport: 'inCityTransport',
  activities: 'activities',
};

const emptyCategories = (): CategoryTotalsView => ({
  food: 0,
  accommodation: 0,
  inCityTransport: 0,
  activities: 0,
  intercityTransport: 0,
});

/**
 * Sums the lines per currency, with one result per currency in code order.
 * Amounts are integers in each currency's smallest unit, so sums are exact,
 * and amounts in different currencies are never added together.
 */
export function totalsByCurrency(lines: BudgetLine[]): CurrencyTotalsView[] {
  const byCurrency = new Map<string, CurrencyTotalsView>();
  for (const line of lines) {
    let totals = byCurrency.get(line.currency);
    if (!totals) {
      totals = {
        currency: line.currency,
        byCategory: emptyCategories(),
        total: 0,
      };
      byCurrency.set(line.currency, totals);
    }
    totals.byCategory[line.category] += line.amount;
    totals.total += line.amount;
  }
  return [...byCurrency.values()].sort((a, b) =>
    a.currency < b.currency ? -1 : 1,
  );
}

export interface BudgetSummaryInput {
  itineraryId: string;
  days: NumberedDay[];
  groups: CityGroup[];
  activities: ActivityView[];
  budgetEntries: BudgetEntryView[];
  transportCosts: TransportCostView[];
  /** ITN-27: linked bookings; only for the owner (never in the public view). */
  bookings?: BookingLinkView[];
}

/** ITN-27 (team decision): where a linked booking is counted. */
const BOOKING_CATEGORY: Record<LinkedBookingType, SummaryCategory> = {
  hotel: 'accommodation',
  flight: 'intercityTransport',
};

/**
 * ITN-14: everything that counts towards the totals: the budget entries, the
 * activity costs (counted under Activities) and the transport costs (their
 * own intercity line). ITN-27: linked bookings that count (Confirmed or
 * Completed) are added at what was paid, a hotel stay under Accommodation and
 * a flight trip under Intercity transport. Anything whose day is not one of
 * the itinerary's days is left out.
 */
export function collectBudgetLines(input: BudgetSummaryInput): BudgetLine[] {
  const dayIds = new Set(input.days.map((day) => day.id));
  return [
    ...(input.bookings ?? []).flatMap((booking) =>
      booking.counted && booking.amount
        ? [
            {
              dayId: booking.dayId,
              category: BOOKING_CATEGORY[booking.type],
              amount: booking.amount.amount,
              currency: booking.amount.currency,
            },
          ]
        : [],
    ),
    ...input.budgetEntries.map((entry) => ({
      dayId: entry.dayId,
      category: ENTRY_CATEGORY[entry.category],
      amount: entry.amount,
      currency: entry.currency,
    })),
    ...input.activities.flatMap((activity) =>
      activity.cost
        ? [
            {
              dayId: activity.dayId,
              category: 'activities' as const,
              amount: activity.cost.amount,
              currency: activity.cost.currency,
            },
          ]
        : [],
    ),
    ...input.transportCosts.map((cost) => ({
      dayId: cost.dayId,
      category: 'intercityTransport' as const,
      amount: cost.amount,
      currency: cost.currency,
    })),
  ].filter((line) => dayIds.has(line.dayId));
}

/** ITN-18: how amounts are turned into the display currency. */
export interface SummaryConversion {
  /** The display currency. */
  currency: string;
  /** The day the rates used were fetched, or null if no rates were needed. */
  rateDate: string | null;
  /**
   * Converts an amount in the smallest unit of `from` into the smallest unit
   * of the display currency. Only called for other currencies.
   */
  convert(amount: number, from: string): number;
}

/** True if any line is in a currency other than the display currency. */
export function needsConversion(
  lines: BudgetLine[],
  currency: string,
): boolean {
  return lines.some((line) => line.currency !== currency);
}

/**
 * ITN-18: the lines in the display currency. Amounts are first added up per
 * day, category and original currency (exact), and each of those sums is
 * converted and rounded once. Every converted total is then a plain sum of
 * these, so the days, the groups, the categories and the grand total always
 * agree to the last unit (team decision).
 */
function convertLines(
  lines: BudgetLine[],
  conversion: SummaryConversion,
): BudgetLine[] {
  const cells = new Map<string, BudgetLine>();
  for (const line of lines) {
    const key = `${line.dayId}|${line.category}|${line.currency}`;
    const cell = cells.get(key);
    if (cell) cell.amount += line.amount;
    else cells.set(key, { ...line });
  }
  return [...cells.values()].map((cell) => ({
    ...cell,
    amount:
      cell.currency === conversion.currency
        ? cell.amount
        : conversion.convert(cell.amount, cell.currency),
    currency: conversion.currency,
  }));
}

/** The totals of lines that are all in one currency. */
function singleCurrencyTotals(lines: BudgetLine[]): ConvertedTotalsView {
  const [totals] = totalsByCurrency(lines);
  return totals
    ? { byCategory: totals.byCategory, total: totals.total }
    : { byCategory: emptyCategories(), total: 0 };
}

/**
 * ITN-14: totals by category and by day. ITN-09: each city group's subtotal.
 * ITN-18: the same totals in the display currency, with the rate date.
 *
 * `conversion` is null only for the public view of an itinerary when a
 * conversion is needed and no exchange rates are available (ITN-21, team
 * decision): every `converted` block is then null, and the totals as entered
 * are still returned.
 */
export function buildBudgetSummary(
  input: BudgetSummaryInput,
  conversion: SummaryConversion | null,
): BudgetSummaryView {
  const lines = collectBudgetLines(input);
  const converted = conversion ? convertLines(lines, conversion) : null;
  const ofDays = (from: BudgetLine[], ids: string[]) =>
    from.filter((line) => ids.includes(line.dayId));
  const entries = byDayInOrderAdded(input.budgetEntries);
  const transport = byDayInOrderAdded(input.transportCosts);

  return {
    itineraryId: input.itineraryId,
    days: input.days.map((day) => ({
      dayId: day.id,
      dayNumber: day.dayNumber,
      date: day.date,
      cityId: day.cityId,
      budgetEntries: entries.get(day.id) ?? [],
      transportCosts: transport.get(day.id) ?? [],
      bookings: (input.bookings ?? []).filter(
        (booking) => booking.dayId === day.id,
      ),
      totals: totalsByCurrency(ofDays(lines, [day.id])),
      converted: converted && singleCurrencyTotals(ofDays(converted, [day.id])),
    })),
    groups: input.groups.map((group) => ({
      groupNumber: group.groupNumber,
      cityId: group.cityId,
      firstDayNumber: group.firstDayNumber,
      lastDayNumber: group.lastDayNumber,
      dayCount: group.dayCount,
      totals: totalsByCurrency(ofDays(lines, group.dayIds)).map(
        ({ currency, total }) => ({ currency, total }),
      ),
      converted: converted && {
        total: singleCurrencyTotals(ofDays(converted, group.dayIds)).total,
      },
    })),
    totals: totalsByCurrency(lines),
    converted: conversion &&
      converted && {
        currency: conversion.currency,
        rateDate: conversion.rateDate,
        ...singleCurrencyTotals(converted),
      },
  };
}
