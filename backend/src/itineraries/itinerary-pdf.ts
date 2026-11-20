import { BookingLinkView } from './booking-link.views';
import {
  BudgetSummaryView,
  CategoryTotalsView,
  CurrencyTotalsView,
} from './budget.views';
import { minorUnitDigits } from './fx/money-conversion';
import { ItineraryDetail } from './itinerary.views';
import { PlaceNames } from './place-names';
import { ItineraryVisibility } from './schemas/itinerary.schema';
import { TransportMode } from './schemas/transport-cost.schema';

/**
 * ITN-28: what the itinerary PDF says, worked out from the itinerary detail
 * and its budget summary. It holds only text, so it can be tested without
 * drawing a PDF; itinerary-pdf.renderer.ts lays it out.
 *
 * Team decisions: activity images are not included, and when exchange rates
 * are unavailable the PDF is still produced with the totals as entered.
 */
export interface ItineraryPdfContent {
  /** Built from the title; "itinerary.pdf" when the title has no Latin letters or digits. */
  fileName: string;
  title: string;
  /** Countries, dates, length, visibility and, for a clone, its credit. */
  facts: PdfLine[];
  days: PdfDay[];
  /** One line per city group (ITN-09) with its subtotal. */
  groups: PdfLine[];
  budget: PdfBudget;
  footer: string;
}

/** A label with its value, drawn as one row. */
export interface PdfLine {
  label: string;
  value: string;
}

export interface PdfDay {
  /** "Day 1 · Sun 20 Dec 2026 · Cairo" */
  heading: string;
  notes: string | null;
  activities: PdfActivity[];
  /** Budget entries (ITN-14), then transport costs (ITN-16). */
  costs: PdfLine[];
  /** The day's total, or null when the day has no costs. */
  total: string | null;
}

export interface PdfActivity {
  time: string | null;
  name: string;
  description: string;
  cost: string | null;
}

export interface PdfBudget {
  /** One table per currency, as entered. Empty when there are no costs. */
  asEntered: PdfMoneyTable[];
  /** The same totals in the display currency (ITN-18), or null. */
  converted: PdfMoneyTable | null;
  /** Says which rates were used, or why there is no converted table. */
  note: string;
}

export interface PdfMoneyTable {
  heading: string;
  rows: PdfLine[];
  total: string;
}

export interface ItineraryPdfInput {
  detail: ItineraryDetail;
  budget: BudgetSummaryView;
  names: PlaceNames;
  /** Today in the platform time zone, YYYY-MM-DD. */
  today: string;
}

const CATEGORY_LABELS: Record<keyof CategoryTotalsView, string> = {
  food: 'Food',
  accommodation: 'Accommodation',
  inCityTransport: 'In-city transport',
  activities: 'Activities',
  intercityTransport: 'Intercity transport',
};

const ENTRY_LABELS: Record<string, string> = {
  food: 'Food',
  accommodation: 'Accommodation',
  in_city_transport: 'In-city transport',
  activities: 'Activities',
};

const MODE_LABELS: Record<TransportMode, string> = {
  flight: 'Flight',
  train: 'Train',
  bus: 'Bus',
  car: 'Car',
  ferry: 'Ferry',
  other: 'Transport',
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function buildItineraryPdf(
  input: ItineraryPdfInput,
): ItineraryPdfContent {
  const { detail, budget, names, today } = input;
  const cityName = (cityId: string) => names.citiesOfDays([{ cityId }])[0].name;
  const budgetDays = new Map(budget.days.map((day) => [day.dayId, day]));
  const allBookings = budget.days.flatMap((day) => day.bookings);

  return {
    fileName: pdfFileName(detail.title),
    title: detail.title,
    facts: facts(detail, names),
    days: detail.days.map((day) => {
      const totals = budgetDays.get(day.id);
      return {
        heading: `Day ${day.dayNumber} · ${formatDate(day.date)} · ${cityName(day.cityId)}`,
        notes: day.notes ?? null,
        activities: day.activities.map((activity) => ({
          time: activity.time,
          name: activity.name,
          description: activity.description,
          cost: activity.cost
            ? formatMoney(activity.cost.amount, activity.cost.currency)
            : null,
        })),
        costs: [
          ...day.budgetEntries.map((entry) => ({
            label: ENTRY_LABELS[entry.category] ?? entry.category,
            value: formatMoney(entry.amount, entry.currency),
          })),
          ...day.transportCosts.map((cost) => ({
            label: `${MODE_LABELS[cost.mode]} from ${cityName(cost.fromCityId)} to ${cityName(cost.toCityId)}`,
            value: formatMoney(cost.amount, cost.currency),
          })),
          ...(totals?.bookings ?? []).map(bookingLine),
          // ITN-27: a note on the day of a round trip's return flight; the
          // trip is counted once, on the day it is linked to.
          ...allBookings
            .filter((link) => link.flight?.returnDayNumber === day.dayNumber)
            .map((link) => ({
              label:
                `Return flight ${link.flight!.flightNumbers.at(-1) ?? ''}`.trim(),
              value: `Counted on day ${link.dayNumber}`,
            })),
        ],
        total: totals
          ? withConverted(
              joinTotals(totals.totals),
              totals.converted?.total,
              budget.converted?.currency,
            )
          : null,
      };
    }),
    groups: budget.groups.map((group) => {
      const days =
        group.firstDayNumber === group.lastDayNumber
          ? `Day ${group.firstDayNumber}`
          : `Days ${group.firstDayNumber}–${group.lastDayNumber}`;
      const length = group.dayCount === 1 ? '1 day' : `${group.dayCount} days`;
      const subtotal = withConverted(
        joinTotals(group.totals),
        group.converted?.total,
        budget.converted?.currency,
      );
      return {
        label: `${days} · ${cityName(group.cityId)}`,
        value: subtotal ? `${length} · ${subtotal}` : length,
      };
    }),
    budget: budgetSection(budget),
    footer: `Exported on ${formatDate(today)} from GIU Travel`,
  };
}

/**
 * ITN-27: one linked booking as a cost line. One that no longer counts says
 * why instead of an amount being added.
 */
function bookingLine(link: BookingLinkView): PdfLine {
  const reference = link.reference ? ` (${link.reference})` : '';
  const label = link.hotel
    ? `Hotel: ${link.hotel.hotelName}${reference}`
    : link.flight
      ? `Flight ${link.flight.flightNumbers.join(', ')}${reference}`
      : `Booked ${link.type} (no longer available)`;
  if (!link.amount) return { label, value: 'Not counted' };
  const amount = formatMoney(link.amount.amount, link.amount.currency);
  return {
    label,
    value: link.counted ? amount : `${amount}, ${link.status}, not counted`,
  };
}

function facts(detail: ItineraryDetail, names: PlaceNames): PdfLine[] {
  const lines: PdfLine[] = [
    {
      label: 'Countries',
      value: names
        .countriesOf(detail.countryCodes)
        .map((country) => country.name)
        .join(', '),
    },
    {
      label: 'Dates',
      value: detail.endDate
        ? `${formatDate(detail.startDate)} to ${formatDate(detail.endDate)}`
        : `Starts ${formatDate(detail.startDate)}`,
    },
    {
      label: 'Length',
      value: detail.dayCount === 1 ? '1 day' : `${detail.dayCount} days`,
    },
    {
      label: 'Visibility',
      value:
        (detail.visibility === ItineraryVisibility.PUBLIC
          ? 'Public'
          : 'Private') + (detail.isHidden ? ' (hidden by an admin)' : ''),
    },
  ];
  if (detail.clonedFrom) {
    lines.push({
      label: 'Cloned from',
      value: `An itinerary by ${detail.clonedFrom.author.name}`,
    });
  }
  return lines;
}

function budgetSection(budget: BudgetSummaryView): PdfBudget {
  const asEntered = budget.totals.map((totals) => ({
    heading: `In ${totals.currency}`,
    rows: categoryRows(totals.byCategory, totals.currency),
    total: formatMoney(totals.total, totals.currency),
  }));
  const converted = budget.converted;

  if (asEntered.length === 0) {
    return { asEntered, converted: null, note: 'No costs have been added.' };
  }
  if (!converted) {
    return {
      asEntered,
      converted: null,
      note: 'Exchange rates are unavailable, so the totals are shown only in the currencies they were entered in.',
    };
  }
  return {
    asEntered,
    converted: {
      heading: `Everything in ${converted.currency}`,
      rows: categoryRows(converted.byCategory, converted.currency),
      total: formatMoney(converted.total, converted.currency),
    },
    note: converted.rateDate
      ? `Converted with the exchange rates of ${formatDate(converted.rateDate)}.`
      : `Every cost is already in ${converted.currency}, so nothing was converted.`,
  };
}

function categoryRows(
  byCategory: CategoryTotalsView,
  currency: string,
): PdfLine[] {
  return (Object.keys(CATEGORY_LABELS) as (keyof CategoryTotalsView)[]).map(
    (key) => ({
      label: CATEGORY_LABELS[key],
      value: formatMoney(byCategory[key], currency),
    }),
  );
}

/** "1,500.00 EGP + 20.00 USD", or null when there is nothing. */
function joinTotals(
  totals: Pick<CurrencyTotalsView, 'currency' | 'total'>[],
): string | null {
  if (totals.length === 0) return null;
  return totals
    .map(({ total, currency }) => formatMoney(total, currency))
    .join(' + ');
}

/**
 * Adds the converted total when the amounts are in more than one currency or
 * in another currency than the display one: "1,500.00 EGP (about 30.00 USD)".
 * The PDF font has no "≈" sign, so the word is used.
 */
function withConverted(
  asEntered: string | null,
  convertedTotal: number | undefined,
  displayCurrency: string | undefined,
): string | null {
  if (asEntered === null) return null;
  if (convertedTotal === undefined || displayCurrency === undefined) {
    return asEntered;
  }
  const converted = formatMoney(convertedTotal, displayCurrency);
  return converted === asEntered
    ? asEntered
    : `${asEntered} (about ${converted})`;
}

/** An integer amount in minor units, as "1,500.00 EGP" (JPY: "1,500 JPY"). */
export function formatMoney(amount: number, currency: string): string {
  const digits = minorUnitDigits(currency);
  const major = amount / 10 ** digits;
  const text = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(major);
  return `${text} ${currency}`;
}

/** YYYY-MM-DD as "Sun 20 Dec 2026". */
export function formatDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAYS[weekday]} ${day} ${MONTHS[month - 1]} ${year}`;
}

/**
 * "Five days in Egypt!" becomes "five-days-in-egypt.pdf". Only ASCII letters
 * and digits are kept, so the name is safe in a Content-Disposition header.
 */
export function pdfFileName(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return `${slug || 'itinerary'}.pdf`;
}
