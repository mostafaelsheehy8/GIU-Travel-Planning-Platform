import { ActivityView } from './activity.views';
import {
  BudgetEntryView,
  BudgetSummaryView,
  byDayInOrderAdded,
  CategoryTotalsView,
  CurrencyTotalsView,
  TransportCostView,
} from './budget.views';
import { CityGroup, NumberedDay } from './itinerary-days';
import { BudgetCategory } from './schemas/budget-entry.schema';

type SummaryCategory = keyof CategoryTotalsView;

/** One amount that counts towards the totals of a day. */
interface BudgetLine {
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
}

/**
 * ITN-14: totals by category and by day, from the budget entries, the
 * activity costs (counted under Activities) and the transport costs (their
 * own intercity line). ITN-09: each city group's subtotal. Anything whose day
 * is not one of the itinerary's days is left out.
 */
export function buildBudgetSummary(
  input: BudgetSummaryInput,
): BudgetSummaryView {
  const dayIds = new Set(input.days.map((day) => day.id));
  const lines: BudgetLine[] = [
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

  const linesOfDays = (ids: string[]) =>
    lines.filter((line) => ids.includes(line.dayId));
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
      totals: totalsByCurrency(linesOfDays([day.id])),
    })),
    groups: input.groups.map((group) => ({
      groupNumber: group.groupNumber,
      cityId: group.cityId,
      firstDayNumber: group.firstDayNumber,
      lastDayNumber: group.lastDayNumber,
      dayCount: group.dayCount,
      totals: totalsByCurrency(linesOfDays(group.dayIds)).map(
        ({ currency, total }) => ({ currency, total }),
      ),
    })),
    totals: totalsByCurrency(lines),
  };
}
