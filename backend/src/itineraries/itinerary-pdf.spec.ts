import { BookingLinkView } from './booking-link.views';
import { BudgetSummaryView, CategoryTotalsView } from './budget.views';
import {
  buildItineraryPdf,
  formatDate,
  formatMoney,
  ItineraryPdfInput,
  pdfFileName,
} from './itinerary-pdf';
import { ItineraryDayView, ItineraryDetail } from './itinerary.views';
import { PlaceNames } from './place-names';
import { ItineraryVisibility } from './schemas/itinerary.schema';

const NAMES = new PlaceNames(
  [
    { code: 'EG', name: 'Egypt' },
    { code: 'AE', name: 'United Arab Emirates' },
  ],
  [
    { cityId: 'cairo', name: 'Cairo', countryCode: 'EG' },
    { cityId: 'dubai', name: 'Dubai', countryCode: 'AE' },
  ],
);

const categories = (
  values: Partial<CategoryTotalsView> = {},
): CategoryTotalsView => ({
  food: 0,
  accommodation: 0,
  inCityTransport: 0,
  activities: 0,
  intercityTransport: 0,
  ...values,
});

function day(
  dayNumber: number,
  date: string,
  cityId: string,
  extra: Partial<ItineraryDayView> = {},
): ItineraryDayView {
  return {
    id: `d${dayNumber}`,
    dayNumber,
    date,
    cityId,
    activities: [],
    budgetEntries: [],
    transportCosts: [],
    ...extra,
  };
}

function detail(extra: Partial<ItineraryDetail> = {}): ItineraryDetail {
  return {
    id: 'it1',
    title: 'Five days in Egypt',
    countryCodes: ['EG', 'AE'],
    startDate: '2026-12-20',
    endDate: '2026-12-22',
    dayCount: 3,
    visibility: ItineraryVisibility.PRIVATE,
    isHidden: false,
    clonedFrom: null,
    days: [],
    groups: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  };
}

const emptyBudget = (): BudgetSummaryView => ({
  itineraryId: 'it1',
  days: [],
  groups: [],
  totals: [],
  converted: {
    currency: 'USD',
    rateDate: null,
    byCategory: categories(),
    total: 0,
  },
});

const build = (input: Partial<ItineraryPdfInput>) =>
  buildItineraryPdf({
    detail: detail(),
    budget: emptyBudget(),
    names: NAMES,
    today: '2026-11-20',
    ...input,
  });

describe('itinerary PDF content (ITN-28)', () => {
  describe('the facts at the top', () => {
    it('shows the country names, the dates, the length and the visibility', () => {
      const content = build({});

      expect(content.title).toBe('Five days in Egypt');
      expect(content.facts).toEqual([
        { label: 'Countries', value: 'Egypt, United Arab Emirates' },
        { label: 'Dates', value: 'Sun 20 Dec 2026 to Tue 22 Dec 2026' },
        { label: 'Length', value: '3 days' },
        { label: 'Visibility', value: 'Private' },
      ]);
    });

    it('shows only the start date for an itinerary with no days', () => {
      const content = build({ detail: detail({ endDate: null, dayCount: 0 }) });

      expect(content.facts[1]).toEqual({
        label: 'Dates',
        value: 'Starts Sun 20 Dec 2026',
      });
      expect(content.facts[2]).toEqual({ label: 'Length', value: '0 days' });
      expect(content.days).toEqual([]);
    });

    it('says when a public itinerary is hidden, and credits the author of a clone', () => {
      const content = build({
        detail: detail({
          dayCount: 1,
          visibility: ItineraryVisibility.PUBLIC,
          isHidden: true,
          clonedFrom: {
            itineraryId: 'orig',
            author: { id: 'u2', name: 'Mona' },
          },
        }),
      });

      expect(content.facts.slice(2)).toEqual([
        { label: 'Length', value: '1 day' },
        { label: 'Visibility', value: 'Public (hidden by an admin)' },
        { label: 'Cloned from', value: 'An itinerary by Mona' },
      ]);
    });
  });

  describe('the days', () => {
    const days = [
      day(1, '2026-12-20', 'cairo', {
        notes: 'Arrive in the evening',
        activities: [
          {
            id: 'a1',
            itineraryId: 'it1',
            dayId: 'd1',
            name: 'Giza Pyramids',
            description: 'Guided tour',
            time: '09:30',
            cost: { amount: 150000, currency: 'EGP' },
            images: [],
          },
          {
            id: 'a2',
            itineraryId: 'it1',
            dayId: 'd1',
            name: 'Walk by the Nile',
            description: 'Free',
            time: null,
            cost: null,
            images: [],
          },
        ],
        budgetEntries: [
          {
            id: 'b1',
            itineraryId: 'it1',
            dayId: 'd1',
            category: 'food',
            amount: 30000,
            currency: 'EGP',
          },
        ],
        transportCosts: [
          {
            id: 't1',
            itineraryId: 'it1',
            dayId: 'd1',
            mode: 'flight',
            fromCityId: 'cairo',
            toCityId: 'dubai',
            amount: 25000,
            currency: 'USD',
          },
        ],
      }),
      day(2, '2026-12-21', 'dubai'),
    ];
    const budget: BudgetSummaryView = {
      ...emptyBudget(),
      days: [
        {
          dayId: 'd1',
          dayNumber: 1,
          date: '2026-12-20',
          cityId: 'cairo',
          budgetEntries: [],
          transportCosts: [],
          bookings: [],
          totals: [
            {
              currency: 'EGP',
              byCategory: categories({ food: 30000, activities: 150000 }),
              total: 180000,
            },
            {
              currency: 'USD',
              byCategory: categories({ intercityTransport: 25000 }),
              total: 25000,
            },
          ],
          converted: {
            byCategory: categories({
              food: 600,
              activities: 3000,
              intercityTransport: 25000,
            }),
            total: 28600,
          },
        },
        {
          dayId: 'd2',
          dayNumber: 2,
          date: '2026-12-21',
          cityId: 'dubai',
          budgetEntries: [],
          transportCosts: [],
          bookings: [],
          totals: [],
          converted: { byCategory: categories(), total: 0 },
        },
      ],
    };

    it('heads each day with its number, date and city', () => {
      const content = build({ detail: detail({ days }), budget });

      expect(content.days.map((d) => d.heading)).toEqual([
        'Day 1 · Sun 20 Dec 2026 · Cairo',
        'Day 2 · Mon 21 Dec 2026 · Dubai',
      ]);
      expect(content.days[0].notes).toBe('Arrive in the evening');
      expect(content.days[1].notes).toBeNull();
    });

    it('lists the activities with their time and cost', () => {
      const [first] = build({ detail: detail({ days }), budget }).days;

      expect(first.activities).toEqual([
        {
          time: '09:30',
          name: 'Giza Pyramids',
          description: 'Guided tour',
          cost: '1,500.00 EGP',
        },
        {
          time: null,
          name: 'Walk by the Nile',
          description: 'Free',
          cost: null,
        },
      ]);
    });

    it('lists budget entries, then transport costs with the city names', () => {
      const [first] = build({ detail: detail({ days }), budget }).days;

      expect(first.costs).toEqual([
        { label: 'Food', value: '300.00 EGP' },
        { label: 'Flight from Cairo to Dubai', value: '250.00 USD' },
      ]);
    });

    it('totals each day per currency, with the converted total', () => {
      const content = build({ detail: detail({ days }), budget });

      expect(content.days[0].total).toBe(
        '1,800.00 EGP + 250.00 USD (about 286.00 USD)',
      );
      expect(content.days[1].total).toBeNull();
    });

    it('leaves out the converted total when it says the same thing', () => {
      const usdOnly: BudgetSummaryView = {
        ...budget,
        days: [
          {
            ...budget.days[0],
            totals: [
              {
                currency: 'USD',
                byCategory: categories({ food: 1000 }),
                total: 1000,
              },
            ],
            converted: { byCategory: categories({ food: 1000 }), total: 1000 },
          },
        ],
      };

      const content = build({ detail: detail({ days }), budget: usdOnly });

      expect(content.days[0].total).toBe('10.00 USD');
    });

    it('shows only the totals as entered when there are no rates', () => {
      const noRates: BudgetSummaryView = {
        ...budget,
        days: budget.days.map((d) => ({ ...d, converted: null })),
        converted: null,
      };

      const content = build({ detail: detail({ days }), budget: noRates });

      expect(content.days[0].total).toBe('1,800.00 EGP + 250.00 USD');
    });
  });

  describe('linked bookings (ITN-27)', () => {
    const link = (extra: Partial<BookingLinkView>): BookingLinkView => ({
      id: 'l1',
      type: 'hotel',
      dayId: 'd1',
      dayNumber: 1,
      date: '2026-12-20',
      status: 'Confirmed',
      counted: true,
      reference: 'HTL-4F2A9C',
      amount: { amount: 36000, currency: 'USD' },
      hotel: {
        hotelId: 'h1',
        hotelName: 'Nile View',
        checkIn: '2026-12-20',
        checkOut: '2026-12-22',
      },
      flight: null,
      ...extra,
    });
    const trip = link({
      id: 'l2',
      type: 'flight',
      reference: 'FLT-77AB',
      amount: { amount: 50000, currency: 'USD' },
      hotel: null,
      flight: {
        flightNumbers: ['MS777', 'MS778'],
        departureDate: '2026-12-20',
        returnDate: '2026-12-21',
        returnDayNumber: 2,
      },
    });
    const withBookings = (bookings: BookingLinkView[]): BudgetSummaryView => ({
      ...emptyBudget(),
      days: [
        {
          dayId: 'd1',
          dayNumber: 1,
          date: '2026-12-20',
          cityId: 'cairo',
          budgetEntries: [],
          transportCosts: [],
          bookings,
          totals: [],
          converted: { byCategory: categories(), total: 0 },
        },
      ],
    });
    const days = [day(1, '2026-12-20', 'cairo'), day(2, '2026-12-21', 'cairo')];

    it('lists them under their day with what was paid', () => {
      const content = build({
        detail: detail({ days }),
        budget: withBookings([link({}), trip]),
      });

      expect(content.days[0].costs).toEqual([
        { label: 'Hotel: Nile View (HTL-4F2A9C)', value: '360.00 USD' },
        { label: 'Flight MS777, MS778 (FLT-77AB)', value: '500.00 USD' },
      ]);
    });

    it('notes the return flight on its day without counting it again', () => {
      const content = build({
        detail: detail({ days }),
        budget: withBookings([trip]),
      });

      expect(content.days[1].costs).toEqual([
        { label: 'Return flight MS778', value: 'Counted on day 1' },
      ]);
    });

    it('says when a booking no longer counts', () => {
      const content = build({
        detail: detail({ days }),
        budget: withBookings([
          link({ status: 'Cancelled', counted: false }),
          link({
            id: 'l3',
            status: 'Unavailable',
            counted: false,
            reference: null,
            amount: null,
            hotel: null,
          }),
        ]),
      });

      expect(content.days[0].costs).toEqual([
        {
          label: 'Hotel: Nile View (HTL-4F2A9C)',
          value: '360.00 USD, Cancelled, not counted',
        },
        { label: 'Booked hotel (no longer available)', value: 'Not counted' },
      ]);
    });
  });

  describe('the city groups (ITN-09)', () => {
    it('names the days and the city, with the length and subtotal', () => {
      const budget: BudgetSummaryView = {
        ...emptyBudget(),
        groups: [
          {
            groupNumber: 1,
            cityId: 'cairo',
            firstDayNumber: 1,
            lastDayNumber: 2,
            dayCount: 2,
            totals: [{ currency: 'EGP', total: 150000 }],
            converted: { total: 3000 },
          },
          {
            groupNumber: 2,
            cityId: 'dubai',
            firstDayNumber: 3,
            lastDayNumber: 3,
            dayCount: 1,
            totals: [],
            converted: { total: 0 },
          },
        ],
      };

      expect(build({ budget }).groups).toEqual([
        {
          label: 'Days 1–2 · Cairo',
          value: '2 days · 1,500.00 EGP (about 30.00 USD)',
        },
        { label: 'Day 3 · Dubai', value: '1 day' },
      ]);
    });
  });

  describe('the budget', () => {
    const withCosts = (
      converted: BudgetSummaryView['converted'],
    ): BudgetSummaryView => ({
      ...emptyBudget(),
      totals: [
        {
          currency: 'EGP',
          byCategory: categories({ food: 30000, activities: 150000 }),
          total: 180000,
        },
      ],
      converted,
    });

    it('says so when there are no costs', () => {
      expect(build({}).budget).toEqual({
        asEntered: [],
        converted: null,
        note: 'No costs have been added.',
      });
    });

    it('shows a table per currency and the converted table with the rate date', () => {
      const { budget } = build({
        budget: withCosts({
          currency: 'USD',
          rateDate: '2026-11-19',
          byCategory: categories({ food: 600, activities: 3000 }),
          total: 3600,
        }),
      });

      expect(budget.asEntered).toEqual([
        {
          heading: 'In EGP',
          rows: [
            { label: 'Food', value: '300.00 EGP' },
            { label: 'Accommodation', value: '0.00 EGP' },
            { label: 'In-city transport', value: '0.00 EGP' },
            { label: 'Activities', value: '1,500.00 EGP' },
            { label: 'Intercity transport', value: '0.00 EGP' },
          ],
          total: '1,800.00 EGP',
        },
      ]);
      expect(budget.converted).toMatchObject({
        heading: 'Everything in USD',
        total: '36.00 USD',
      });
      expect(budget.note).toBe(
        'Converted with the exchange rates of Thu 19 Nov 2026.',
      );
    });

    it('says nothing was converted when every cost is in the display currency', () => {
      const { budget } = build({
        budget: withCosts({
          currency: 'EGP',
          rateDate: null,
          byCategory: categories({ food: 30000, activities: 150000 }),
          total: 180000,
        }),
      });

      expect(budget.note).toBe(
        'Every cost is already in EGP, so nothing was converted.',
      );
    });

    it('still gives the totals as entered when the rates are unavailable (team decision)', () => {
      const { budget } = build({ budget: withCosts(null) });

      expect(budget.asEntered).toHaveLength(1);
      expect(budget.converted).toBeNull();
      expect(budget.note).toMatch(/Exchange rates are unavailable/);
    });
  });

  it('puts the export date in the footer', () => {
    expect(build({}).footer).toBe(
      'Exported on Fri 20 Nov 2026 from GIU Travel',
    );
  });

  describe('formatMoney', () => {
    it.each([
      [150000, 'EGP', '1,500.00 EGP'],
      [5, 'USD', '0.05 USD'],
      [0, 'EUR', '0.00 EUR'],
      [1500, 'JPY', '1,500 JPY'],
      [123456789, 'USD', '1,234,567.89 USD'],
    ])('%i %s is %s', (amount, currency, expected) => {
      expect(formatMoney(amount, currency)).toBe(expected);
    });
  });

  describe('formatDate', () => {
    it.each([
      ['2026-12-20', 'Sun 20 Dec 2026'],
      ['2027-01-01', 'Fri 1 Jan 2027'],
      ['2028-02-29', 'Tue 29 Feb 2028'],
    ])('%s is %s', (date, expected) => {
      expect(formatDate(date)).toBe(expected);
    });
  });

  describe('pdfFileName', () => {
    it.each([
      ['Five days in Egypt!', 'five-days-in-egypt.pdf'],
      ['  Café à Paris  ', 'cafe-a-paris.pdf'],
      ['رحلة إلى القاهرة', 'itinerary.pdf'],
      ['2027 trip', '2027-trip.pdf'],
      [`${'a'.repeat(59)} b c`, `${'a'.repeat(59)}.pdf`],
    ])('%s becomes %s', (title, expected) => {
      expect(pdfFileName(title)).toBe(expected);
    });
  });
});
