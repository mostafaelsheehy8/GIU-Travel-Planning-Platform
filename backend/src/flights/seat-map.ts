import { CabinClass } from './flight.enums';

/**
 * FLT-28 seat labels (team decision, FLIGHTS-DESIGN.md §10.3). The layout is
 * never stored: it is derived from the cabin class and totalSeats, so flights
 * created before seat selection need no migration.
 * - Economy and Premium Economy have 6 seats per row (A-F), Business and
 *   First 4 (A-D).
 * - Rows start at 1 in each cabin, so adding a cabin (FLT-04) never changes
 *   another cabin's labels.
 * - Seat i (0-based) is row floor(i / k) + 1, letter i % k. The last row can
 *   be partial. Raising totalSeats adds labels at the end and lowering it
 *   removes them from the end, so an existing label never changes meaning.
 */
export const SEAT_LETTERS: Readonly<Record<CabinClass, readonly string[]>> = {
  [CabinClass.ECONOMY]: ['A', 'B', 'C', 'D', 'E', 'F'],
  [CabinClass.PREMIUM_ECONOMY]: ['A', 'B', 'C', 'D', 'E', 'F'],
  [CabinClass.BUSINESS]: ['A', 'B', 'C', 'D'],
  [CabinClass.FIRST]: ['A', 'B', 'C', 'D'],
};

/** A row number without leading zeros, then one uppercase letter. */
export const SEAT_LABEL_PATTERN = /^[1-9][0-9]*[A-F]$/;

/** A taken seat: held by a Pending Payment booking, or booked once paid. */
export type SeatState = 'held' | 'booked';
/** What the public seat map shows for each seat. */
export type SeatStatus = 'free' | SeatState;

export interface SeatMapSeat {
  seat: string;
  status: SeatStatus;
}

export interface SeatMapRow {
  row: number;
  seats: SeatMapSeat[];
}

/** The label of the seat at a 0-based position in the cabin. */
export function seatLabel(cabinClass: CabinClass, index: number): string {
  const letters = SEAT_LETTERS[cabinClass];
  const row = Math.floor(index / letters.length) + 1;
  return `${row}${letters[index % letters.length]}`;
}

/** Every label of the cabin, in seat order. */
export function seatLabels(
  cabinClass: CabinClass,
  totalSeats: number,
): string[] {
  return Array.from({ length: totalSeats }, (_, index) =>
    seatLabel(cabinClass, index),
  );
}

/**
 * The 0-based position of a label in the cabin's layout, or -1 when the label
 * is malformed, uses a letter this class does not have, or is past totalSeats.
 */
export function seatIndex(
  cabinClass: CabinClass,
  totalSeats: number,
  label: string,
): number {
  if (typeof label !== 'string' || !SEAT_LABEL_PATTERN.test(label)) return -1;
  const letters = SEAT_LETTERS[cabinClass];
  const letter = letters.indexOf(label.slice(-1));
  const row = Number(label.slice(0, -1));
  if (letter === -1 || !Number.isSafeInteger(row)) return -1;

  const index = (row - 1) * letters.length + letter;
  return index < totalSeats ? index : -1;
}

/**
 * FLT-05: the labels that disappear when totalSeats goes from `from` down to
 * `to`. Empty when the count does not go down.
 */
export function removedLabels(
  cabinClass: CabinClass,
  from: number,
  to: number,
): string[] {
  const labels: string[] = [];
  for (let index = Math.max(to, 0); index < from; index++) {
    labels.push(seatLabel(cabinClass, index));
  }
  return labels;
}

/**
 * FLT-28: the public seat map of one cabin, row by row. A seat with no
 * assignment is free. Assignments whose label is not in the layout are
 * ignored (none can be stored: reserveSeats checks every label).
 */
export function buildSeatRows(
  cabinClass: CabinClass,
  totalSeats: number,
  assignments: readonly { seat: string; state: SeatState }[],
): SeatMapRow[] {
  const taken = new Map(assignments.map((item) => [item.seat, item.state]));
  const perRow = SEAT_LETTERS[cabinClass].length;
  const rows: SeatMapRow[] = [];

  seatLabels(cabinClass, totalSeats).forEach((seat, index) => {
    if (index % perRow === 0) {
      rows.push({ row: index / perRow + 1, seats: [] });
    }
    rows[rows.length - 1].seats.push({
      seat,
      status: taken.get(seat) ?? 'free',
    });
  });
  return rows;
}
