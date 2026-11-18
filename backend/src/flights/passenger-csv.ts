/**
 * FLT-29: the passenger list of a flight as CSV (RFC 4180: comma separated,
 * CRLF line ends, a field with a comma, quote or line break is quoted and its
 * quotes doubled).
 */

export const PASSENGER_CSV_HEADER = [
  'reference',
  'fullName',
  'passengerType',
  'cabin',
  'bookingStatus',
] as const;

export interface PassengerCsvRow {
  reference: string;
  fullName: string;
  passengerType: string;
  cabin: string;
  bookingStatus: string;
}

/**
 * A spreadsheet runs a cell that starts with =, +, -, @, tab or carriage
 * return as a formula. Names are typed by users, so such a cell gets a
 * leading apostrophe and is shown as plain text.
 */
function neutralizeFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function csvField(value: string): string {
  const safe = neutralizeFormula(value);
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toPassengerCsv(rows: PassengerCsvRow[]): string {
  const lines = [PASSENGER_CSV_HEADER.join(',')];
  for (const row of rows) {
    lines.push(PASSENGER_CSV_HEADER.map((key) => csvField(row[key])).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}
