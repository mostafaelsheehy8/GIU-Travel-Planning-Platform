import { AdminBookingRow } from '../integration/integration.ports';

function csvCell(value: unknown): string {
  const text = value instanceof Date ? value.toISOString() : String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

export function bookingsToCsv(rows: AdminBookingRow[]): string {
  const headers = [
    'id',
    'reference',
    'type',
    'userId',
    'userName',
    'providerId',
    'providerName',
    'start',
    'end',
    'amount',
    'currency',
    'status',
  ];
  const lines = rows.map((row) =>
    [
      row.id,
      row.reference,
      row.type,
      row.user.id,
      row.user.name,
      row.provider.id,
      row.provider.name,
      row.dates.start,
      row.dates.end,
      row.amount.value,
      row.amount.currency,
      row.status,
    ]
      .map(csvCell)
      .join(','),
  );
  return [headers.map(csvCell).join(','), ...lines].join('\r\n') + '\r\n';
}
