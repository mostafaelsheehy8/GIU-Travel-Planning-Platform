import { ActivityView } from './activity.views';
import { BookingLinkView } from './booking-link.views';
import {
  buildBudgetSummary,
  collectBudgetLines,
  needsConversion,
  SummaryConversion,
  totalsByCurrency,
} from './budget-summary';
import {
  BudgetEntryView,
  ConvertedSummaryView,
  ConvertedTotalsView,
  TransportCostView,
} from './budget.views';
import { convertMinorUnits } from './fx/money-conversion';
import { groupByCity, numberDays } from './itinerary-days';
import { BudgetCategory } from './schemas/budget-entry.schema';

const ITINERARY = 'itin';
const RATE_DATE = '2026-11-10';
/** Units per 1 USD: 1 USD = 50 EGP = 0.8 EUR = 150 JPY. */
const RATES = { USD: 1, EGP: 50, EUR: 0.8, JPY: 150 };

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
  images: [],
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

/** Converts to `currency` with the fixed test rates. */
const conversionTo = (currency: string): SummaryConversion => ({
  currency,
  rateDate: RATE_DATE,
  convert: (amount, from) => convertMinorUnits(amount, from, currency, RATES),
});

type Input = Parameters<typeof buildBudgetSummary>[0];
const inputWith = (input: Partial<Input> = {}): Input => ({
  itineraryId: ITINERARY,
  days,
  groups,
  activities: [],
  budgetEntries: [],
  transportCosts: [],
  ...input,
});
/**
 * A summary built with a conversion: every `converted` block is present.
 * They are null only when no conversion is given (see the last test of the
 * conversion group).
 */
type Summary = ReturnType<typeof buildBudgetSummary>;
type ConvertedSummary = Omit<Summary, 'days' | 'groups' | 'converted'> & {
  days: (Summary['days'][number] & { converted: ConvertedTotalsView })[];
  groups: (Summary['groups'][number] & { converted: { total: number } })[];
  converted: ConvertedSummaryView;
};
const summarize = (input: Partial<Input> = {}, currency = 'USD') =>
  buildBudgetSummary(
    inputWith(input),
    conversionTo(currency),
  ) as ConvertedSummary;

const NO_CATEGORIES = {
  food: 0,
  accommodation: 0,
  inCityTransport: 0,
  activities: 0,
  intercityTransport: 0,
};

/** The mixed-currency budget used by several tests. */
const MIXED: Partial<Input> = {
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
};

/** ITN-27: a linked booking as BookingLinksService returns it. */
const booking = (
  dayId: string,
  type: 'hotel' | 'flight',
  amount: number,
  counted = true,
): BookingLinkView => ({
  id: id(),
  type,
  dayId,
  dayNumber: days.find((day) => day.id === dayId)!.dayNumber,
  date: days.find((day) => day.id === dayId)!.date,
  status: counted ? 'Confirmed' : 'Cancelled',
  counted,
  reference: 'REF',
  amount: { amount, currency: 'USD' },
  hotel: null,
  flight: null,
});

describe('budget summary (ITN-14, ITN-09, ITN-18)', () => {
  describe('linked bookings (ITN-27)', () => {
    it('counts a hotel stay under accommodation and a flight trip under intercity transport', () => {
      const summary = summarize({
        bookings: [
          booking('d1', 'hotel', 36000),
          booking('d3', 'flight', 50000),
        ],
      });

      expect(summary.days[0].totals).toEqual([
        {
          currency: 'USD',
          byCategory: { ...NO_CATEGORIES, accommodation: 36000 },
          total: 36000,
        },
      ]);
      expect(summary.days[2].totals[0].byCategory.intercityTransport).toBe(
        50000,
      );
      expect(summary.converted.total).toBe(86000);
    });

    it('lists each booking on its day, counted or not, and leaves the others out of the totals', () => {
      const cancelled = booking('d2', 'hotel', 99999, false);
      const summary = summarize({
        bookings: [booking('d1', 'hotel', 100), cancelled],
      });

      expect(summary.days[1].bookings).toEqual([cancelled]);
      expect(summary.days[1].totals).toEqual([]);
      expect(summary.converted.total).toBe(100);
    });

    it('adds up with the other costs of the day', () => {
      const summary = summarize({
        budgetEntries: [entry('d1', 'accommodation', 1000)],
        bookings: [booking('d1', 'hotel', 2000)],
      });

      expect(summary.days[0].totals[0].byCategory.accommodation).toBe(3000);
    });

    it('lists no bookings when none are given (the public view)', () => {
      const summary = summarize(MIXED);

      expect(summary.days.every((day) => day.bookings.length === 0)).toBe(true);
    });
  });

  describe('totals as entered, one line per currency (ITN-14, ITN-09)', () => {
    it('totals by category, by day and by group', () => {
      const summary = summarize(MIXED);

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

      expect(summary.groups.map((group) => group.totals)).toEqual([
        [
          { currency: 'EGP', total: 300 },
          { currency: 'USD', total: 14000 },
        ],
        [
          { currency: 'EGP', total: 200 },
          { currency: 'USD', total: 31000 },
        ],
      ]);

      expect(summary.totals).toEqual([
        {
          currency: 'EGP',
          byCategory: {
            ...NO_CATEGORIES,
            inCityTransport: 300,
            activities: 200,
          },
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

    it('describes each group with its day count (ITN-09)', () => {
      const summary = summarize();
      expect(
        summary.groups.map((g) => [
          g.groupNumber,
          g.cityId,
          g.firstDayNumber,
          g.lastDayNumber,
          g.dayCount,
        ]),
      ).toEqual([
        [1, 'cairo', 1, 2, 2],
        [2, 'dubai', 3, 3, 1],
      ]);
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
      expect(summary.converted.total).toBe(0);
    });
  });

  describe('totals in the display currency (ITN-18)', () => {
    it('converts every total and reports the currency and the rate date', () => {
      // 3.00 EGP = 0.06 USD and 2.00 EGP = 0.04 USD.
      const summary = summarize(MIXED, 'USD');

      expect(summary.days.map((day) => day.converted)).toEqual([
        {
          byCategory: {
            ...NO_CATEGORIES,
            food: 2500,
            accommodation: 10000,
            activities: 1500,
          },
          total: 14000,
        },
        { byCategory: { ...NO_CATEGORIES, inCityTransport: 6 }, total: 6 },
        {
          byCategory: {
            ...NO_CATEGORIES,
            activities: 1004,
            intercityTransport: 30000,
          },
          total: 31004,
        },
      ]);
      expect(summary.groups.map((group) => group.converted)).toEqual([
        { total: 14006 },
        { total: 31004 },
      ]);
      expect(summary.converted).toEqual({
        currency: 'USD',
        rateDate: RATE_DATE,
        byCategory: {
          food: 2500,
          accommodation: 10000,
          inCityTransport: 6,
          activities: 2504,
          intercityTransport: 30000,
        },
        total: 45010,
      });
    });

    it('converts to a currency none of the amounts are in', () => {
      // 25.00 USD = 20.00 EUR;  100.00 EGP = 2.00 USD = 1.60 EUR.
      const summary = summarize(
        {
          budgetEntries: [
            entry('d1', 'food', 2500, 'USD'),
            entry('d2', 'food', 10000, 'EGP'),
          ],
        },
        'EUR',
      );

      expect(summary.days.map((day) => day.converted.total)).toEqual([
        2000, 160, 0,
      ]);
      expect(summary.converted).toMatchObject({
        currency: 'EUR',
        total: 2160,
      });
      // The amounts as entered are still there.
      expect(summary.totals.map((t) => [t.currency, t.total])).toEqual([
        ['EGP', 10000],
        ['USD', 2500],
      ]);
    });

    it('converts to a currency with no smaller unit', () => {
      // 15.00 USD = 2250 JPY.
      const summary = summarize(
        { budgetEntries: [entry('d1', 'food', 1500, 'USD')] },
        'JPY',
      );
      expect(summary.converted.total).toBe(2250);
    });

    it('adds a day’s amounts up before converting, so small entries are not lost', () => {
      // 0.60 EGP + 0.65 EGP = 1.25 EGP = 2.5 cents -> 3.
      // Converted one by one they would be 1 + 1 = 2.
      const summary = summarize({
        budgetEntries: [
          entry('d1', 'food', 60, 'EGP'),
          entry('d1', 'food', 65, 'EGP'),
        ],
      });
      expect(summary.days[0].converted.byCategory.food).toBe(3);
    });

    it('makes the days, the groups and the categories add up to the same total (team decision)', () => {
      // Each day: 1.25 EGP -> 3 cents. Converted as one sum, 3.75 EGP would be 8.
      const summary = summarize({
        budgetEntries: [
          entry('d1', 'food', 125, 'EGP'),
          entry('d2', 'accommodation', 125, 'EGP'),
          entry('d3', 'food', 125, 'EGP'),
        ],
      });
      const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

      expect(summary.converted.total).toBe(9);
      expect(sum(summary.days.map((d) => d.converted.total))).toBe(9);
      expect(sum(summary.groups.map((g) => g.converted.total))).toBe(9);
      expect(sum(Object.values(summary.converted.byCategory))).toBe(9);
      expect(summary.converted.byCategory).toMatchObject({
        food: 6,
        accommodation: 3,
      });
    });

    it('does not convert amounts already in the display currency', () => {
      const convert = jest.fn();

      const summary = buildBudgetSummary(
        inputWith({
          budgetEntries: [entry('d1', 'food', 1234, 'EGP')],
          transportCosts: [transport('d3', 5000, 'EGP')],
        }),
        { currency: 'EGP', rateDate: null, convert },
      );

      expect(convert).not.toHaveBeenCalled();
      expect(summary.converted).toEqual({
        currency: 'EGP',
        rateDate: null,
        byCategory: {
          ...NO_CATEGORIES,
          food: 1234,
          intercityTransport: 5000,
        },
        total: 6234,
      });
    });

    it('shows zero totals when there is no budget', () => {
      const summary = summarize();

      expect(summary.totals).toEqual([]);
      expect(summary.days.every((day) => day.converted.total === 0)).toBe(true);
      expect(summary.groups.map((group) => group.converted)).toEqual([
        { total: 0 },
        { total: 0 },
      ]);
      expect(summary.converted).toMatchObject({
        byCategory: NO_CATEGORIES,
        total: 0,
      });
    });

    it('has no days or groups, and zero totals, for an itinerary with no days', () => {
      const summary = buildBudgetSummary(inputWith({ days: [], groups: [] }), {
        currency: 'USD',
        rateDate: null,
        convert: jest.fn(),
      });

      expect(summary).toEqual({
        itineraryId: ITINERARY,
        days: [],
        groups: [],
        totals: [],
        converted: {
          currency: 'USD',
          rateDate: null,
          byCategory: NO_CATEGORIES,
          total: 0,
        },
      });
    });

    it('leaves every converted total out when no conversion is possible, and keeps the totals as entered (ITN-21)', () => {
      // The public view of an itinerary, when no exchange rates are available.
      const summary = buildBudgetSummary(inputWith(MIXED), null);

      expect(summary.converted).toBeNull();
      expect(summary.days.map((day) => day.converted)).toEqual([
        null,
        null,
        null,
      ]);
      expect(summary.groups.map((group) => group.converted)).toEqual([
        null,
        null,
      ]);
      expect(summary.totals.map((t) => [t.currency, t.total])).toEqual([
        ['EGP', 500],
        ['USD', 45000],
      ]);
      expect(summary.days[0].totals[0].total).toBe(14000);
      expect(summary.days[0].budgetEntries).toHaveLength(3);
    });
  });

  describe('needsConversion', () => {
    const lines = (input: Partial<Input>) =>
      collectBudgetLines(inputWith(input));

    it('is false with no amounts, or when all are in the display currency', () => {
      expect(needsConversion(lines({}), 'USD')).toBe(false);
      expect(
        needsConversion(
          lines({ budgetEntries: [entry('d1', 'food', 100, 'USD')] }),
          'USD',
        ),
      ).toBe(false);
    });

    it('is true when a budget entry, an activity cost or a transport cost is in another currency', () => {
      expect(
        needsConversion(
          lines({ budgetEntries: [entry('d1', 'food', 100, 'EGP')] }),
          'USD',
        ),
      ).toBe(true);
      expect(
        needsConversion(
          lines({
            activities: [activity('d1', { amount: 1, currency: 'EGP' })],
          }),
          'USD',
        ),
      ).toBe(true);
      expect(
        needsConversion(
          lines({ transportCosts: [transport('d1', 1, 'EGP')] }),
          'USD',
        ),
      ).toBe(true);
    });

    it('ignores amounts whose day is not in the itinerary', () => {
      expect(
        needsConversion(
          lines({ budgetEntries: [entry('gone', 'food', 100, 'EGP')] }),
          'USD',
        ),
      ).toBe(false);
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
