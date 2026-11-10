import { ActivityView } from './activity.views';
import { buildBudgetSummary, totalsByCurrency } from './budget-summary';
import { BudgetEntryView, TransportCostView } from './budget.views';
import { groupByCity, numberDays } from './itinerary-days';
import { BudgetCategory } from './schemas/budget-entry.schema';

const ITINERARY = 'itin';

let nextId = 0;
const id = () => `id${String(++nextId).padStart(3, '0')}`;

const entry = (
  dayId: string,
  category: BudgetCategory,
  amount: number,
  currency = 'USD',
): BudgetEntryView => ({
  id: id(),
  itineraryId: ITINERARY,
  dayId,
  category,
  amount,
  currency,
});

const activity = (
  dayId: string,
  cost: ActivityView['cost'] = null,
): ActivityView => ({
  id: id(),
  itineraryId: ITINERARY,
  dayId,
  name: 'Activity',
  description: 'Description',
  time: null,
  cost,
});

const transport = (
  dayId: string,
  amount: number,
  currency = 'USD',
): TransportCostView => ({
  id: id(),
  itineraryId: ITINERARY,
  dayId,
  mode: 'flight',
  fromCityId: 'cairo',
  toCityId: 'dubai',
  amount,
  currency,
});

/** Three days: two in Cairo (one group), then one in Dubai. */
const days = numberDays('2026-12-30', [
  { _id: 'd1', cityId: 'cairo' },
  { _id: 'd2', cityId: 'cairo' },
  { _id: 'd3', cityId: 'dubai' },
]);
const groups = groupByCity(days);

const summarize = (
  input: Partial<Parameters<typeof buildBudgetSummary>[0]> = {},
) =>
  buildBudgetSummary({
    itineraryId: ITINERARY,
    days,
    groups,
    activities: [],
    budgetEntries: [],
    transportCosts: [],
    ...input,
  });

const NO_CATEGORIES = {
  food: 0,
  accommodation: 0,
  inCityTransport: 0,
  activities: 0,
  intercityTransport: 0,
};

describe('budget summary (ITN-14, ITN-09)', () => {
  it('totals by category, by day and by group, with one line per currency', () => {
    const summary = summarize({
      budgetEntries: [
        entry('d1', 'food', 2000),
        entry('d1', 'food', 500), // a second entry in the same category
        entry('d1', 'accommodation', 10000),
        entry('d2', 'in_city_transport', 300, 'EGP'),
        entry('d3', 'activities', 1000),
      ],
      activities: [
        activity('d1', { amount: 1500, currency: 'USD' }),
        activity('d2'), // no cost: counts for nothing
        activity('d3', { amount: 200, currency: 'EGP' }),
      ],
      transportCosts: [transport('d3', 30000)],
    });

    expect(summary.days.map((day) => day.totals)).toEqual([
      [
        {
          currency: 'USD',
          byCategory: {
            ...NO_CATEGORIES,
            food: 2500,
            accommodation: 10000,
            activities: 1500,
          },
          total: 14000,
        },
      ],
      [
        {
          currency: 'EGP',
          byCategory: { ...NO_CATEGORIES, inCityTransport: 300 },
          total: 300,
        },
      ],
      [
        {
          currency: 'EGP',
          byCategory: { ...NO_CATEGORIES, activities: 200 },
          total: 200,
        },
        {
          currency: 'USD',
          byCategory: {
            ...NO_CATEGORIES,
            activities: 1000,
            intercityTransport: 30000,
          },
          total: 31000,
        },
      ],
    ]);

    expect(summary.groups).toEqual([
      {
        groupNumber: 1,
        cityId: 'cairo',
        firstDayNumber: 1,
        lastDayNumber: 2,
        dayCount: 2,
        totals: [
          { currency: 'EGP', total: 300 },
          { currency: 'USD', total: 14000 },
        ],
      },
      {
        groupNumber: 2,
        cityId: 'dubai',
        firstDayNumber: 3,
        lastDayNumber: 3,
        dayCount: 1,
        totals: [
          { currency: 'EGP', total: 200 },
          { currency: 'USD', total: 31000 },
        ],
      },
    ]);

    expect(summary.totals).toEqual([
      {
        currency: 'EGP',
        byCategory: { ...NO_CATEGORIES, inCityTransport: 300, activities: 200 },
        total: 500,
      },
      {
        currency: 'USD',
        byCategory: {
          food: 2500,
          accommodation: 10000,
          inCityTransport: 0,
          activities: 2500, // 1000 budget entry + 1500 activity cost
          intercityTransport: 30000,
        },
        total: 45000,
      },
    ]);
  });

  it('adds the day totals up to the itinerary total in each currency', () => {
    const summary = summarize({
      budgetEntries: [
        entry('d1', 'food', 1234),
        entry('d2', 'food', 4321),
        entry('d3', 'accommodation', 999),
      ],
      transportCosts: [transport('d2', 5000)],
    });

    const dayTotal = summary.days
      .flatMap((day) => day.totals)
      .reduce((sum, line) => sum + line.total, 0);
    const groupTotal = summary.groups
      .flatMap((group) => group.totals)
      .reduce((sum, line) => sum + line.total, 0);

    expect(summary.totals[0].total).toBe(11554);
    expect(dayTotal).toBe(11554);
    expect(groupTotal).toBe(11554);
  });

  it('lists each day with its entries and transport costs in the order added', () => {
    const first = entry('d1', 'food', 100);
    const second = entry('d1', 'accommodation', 200);
    const flight = transport('d3', 300);

    const summary = summarize({
      budgetEntries: [second, first],
      transportCosts: [flight],
    });

    expect(summary.days[0]).toMatchObject({
      dayId: 'd1',
      dayNumber: 1,
      date: '2026-12-30',
      cityId: 'cairo',
      budgetEntries: [first, second],
      transportCosts: [],
    });
    expect(summary.days[2].transportCosts).toEqual([flight]);
  });

  it('shows every day and group with empty totals when there is no budget', () => {
    const summary = summarize();

    expect(summary.itineraryId).toBe(ITINERARY);
    expect(summary.days).toHaveLength(3);
    expect(summary.days.every((day) => day.totals.length === 0)).toBe(true);
    expect(summary.groups.map((group) => group.totals)).toEqual([[], []]);
    expect(summary.totals).toEqual([]);
  });

  it('keeps a currency line for a zero amount', () => {
    const summary = summarize({
      budgetEntries: [entry('d1', 'food', 0, 'JPY')],
    });
    expect(summary.totals).toEqual([
      { currency: 'JPY', byCategory: NO_CATEGORIES, total: 0 },
    ]);
  });

  it('leaves out anything whose day is not in the itinerary', () => {
    const summary = summarize({
      budgetEntries: [entry('gone', 'food', 999)],
      activities: [activity('gone', { amount: 999, currency: 'USD' })],
      transportCosts: [transport('gone', 999)],
    });
    expect(summary.totals).toEqual([]);
  });

  it('has no days, groups or totals for an itinerary with no days', () => {
    const summary = summarize({ days: [], groups: [] });
    expect(summary).toEqual({
      itineraryId: ITINERARY,
      days: [],
      groups: [],
      totals: [],
    });
  });

  describe('totalsByCurrency', () => {
    it('never adds amounts in different currencies together', () => {
      const totals = totalsByCurrency([
        { dayId: 'd1', category: 'food', amount: 100, currency: 'USD' },
        { dayId: 'd1', category: 'food', amount: 100, currency: 'EUR' },
      ]);
      expect(totals.map((line) => [line.currency, line.total])).toEqual([
        ['EUR', 100],
        ['USD', 100],
      ]);
    });
  });
});
