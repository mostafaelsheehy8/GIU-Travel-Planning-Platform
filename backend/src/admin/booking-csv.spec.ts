import { bookingsToCsv } from './booking-csv';

describe('bookingsToCsv', () => {
  it('escapes values and emits the admin booking columns', () => {
    const csv = bookingsToCsv([
      {
        id: 'b1',
        reference: null,
        type: 'flight',
        user: { id: 'u1', name: 'A "User"' },
        provider: { id: 'p1', name: 'Airline' },
        dates: {
          start: new Date('2026-12-01T10:00:00.000Z'),
          end: new Date('2026-12-01T12:00:00.000Z'),
        },
        amount: { value: 1000, currency: 'USD' },
        status: 'Confirmed',
      },
    ]);

    expect(csv).toContain('"userName"');
    expect(csv).toContain('"A ""User"""');
    expect(csv).toContain('"2026-12-01T10:00:00.000Z"');
    expect(csv.endsWith('\r\n')).toBe(true);
  });
});
