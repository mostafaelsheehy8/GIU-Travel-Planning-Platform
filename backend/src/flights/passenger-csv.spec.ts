import { PassengerCsvRow, toPassengerCsv } from './passenger-csv';

const row = (overrides: Partial<PassengerCsvRow> = {}): PassengerCsvRow => ({
  reference: 'FLT-0000000001',
  fullName: 'Sara Ali',
  passengerType: 'adult',
  cabin: 'Economy',
  bookingStatus: 'Confirmed',
  ...overrides,
});

describe('toPassengerCsv (FLT-29)', () => {
  it('writes the header and one CRLF line per passenger', () => {
    expect(toPassengerCsv([row(), row({ fullName: 'Omar Ali' })])).toBe(
      'reference,fullName,passengerType,cabin,bookingStatus\r\n' +
        'FLT-0000000001,Sara Ali,adult,Economy,Confirmed\r\n' +
        'FLT-0000000001,Omar Ali,adult,Economy,Confirmed\r\n',
    );
  });

  it('returns only the header when there are no passengers', () => {
    expect(toPassengerCsv([])).toBe(
      'reference,fullName,passengerType,cabin,bookingStatus\r\n',
    );
  });

  it('quotes a field with a comma, quote or line break and doubles its quotes', () => {
    const csv = toPassengerCsv([
      row({ fullName: 'Ali, Sara' }),
      row({ fullName: 'Sara "Sue" Ali' }),
      row({ fullName: 'Sara\nAli' }),
    ]);
    const lines = csv.split('\r\n');
    expect(lines[1]).toContain(',"Ali, Sara",');
    expect(lines[2]).toContain(',"Sara ""Sue"" Ali",');
    expect(csv).toContain(',"Sara\nAli",');
  });

  it.each(['=1+1', '+20', '-3', '@SUM(A1)'])(
    'shows a name starting with a formula character (%s) as text',
    (fullName) => {
      const line = toPassengerCsv([row({ fullName })]).split('\r\n')[1];
      expect(line.split(',')[1]).toBe(`'${fullName}`);
    },
  );
});
