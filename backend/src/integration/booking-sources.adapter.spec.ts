import { NotImplementedException } from '@nestjs/common';
import {
  CombinedAdminBookings,
  CombinedBookingActivity,
} from './booking-sources.adapter';
import {
  AdminBookingRow,
  AdminBookingsQuery,
  AdminBookingsSource,
  BookingType,
} from './integration.ports';

const activity = (answer: boolean | Error) => ({
  hasUpcomingConfirmedBookings: jest.fn(async () => {
    if (answer instanceof Error) throw answer;
    return answer;
  }),
});

function row(type: BookingType, id: string, start: string): AdminBookingRow {
  return {
    id,
    reference: null,
    type,
    user: { id: 'u1', name: '' },
    provider: { id: 'p1', name: '' },
    dates: { start: new Date(start) },
    amount: { value: 100, currency: 'USD' },
    status: 'Confirmed',
  };
}

/** A source that sorts and pages its rows the way the contract asks. */
function source(rows: AdminBookingRow[]) {
  return {
    list: jest.fn(async (query: AdminBookingsQuery) => {
      const sorted = [...rows].sort(
        (a, b) =>
          b.dates.start.getTime() - a.dates.start.getTime() ||
          a.id.localeCompare(b.id),
      );
      const offset = (query.page - 1) * query.pageSize;
      return {
        rows: sorted.slice(offset, offset + query.pageSize),
        total: rows.length,
      };
    }),
  };
}

const query = (overrides: Partial<AdminBookingsQuery> = {}) => ({
  page: 1,
  pageSize: 10,
  ...overrides,
});

describe('CombinedBookingActivity (ACC-12)', () => {
  it('is false only when every source says no', async () => {
    const combined = new CombinedBookingActivity([
      activity(false),
      activity(false),
    ]);
    await expect(combined.hasUpcomingConfirmedBookings('u1')).resolves.toBe(
      false,
    );
  });

  it('is true when any source has an upcoming Confirmed booking', async () => {
    const flights = activity(false);
    const hotels = activity(true);
    const combined = new CombinedBookingActivity([flights, hotels]);

    await expect(combined.hasUpcomingConfirmedBookings('u1')).resolves.toBe(
      true,
    );
    expect(flights.hasUpcomingConfirmedBookings).toHaveBeenCalledWith('u1');
    expect(hotels.hasUpcomingConfirmedBookings).toHaveBeenCalledWith('u1');
  });

  it('still blocks when one source says yes and another is unavailable', async () => {
    const combined = new CombinedBookingActivity([
      activity(true),
      activity(new NotImplementedException()),
    ]);
    await expect(combined.hasUpcomingConfirmedBookings('u1')).resolves.toBe(
      true,
    );
  });

  it('fails instead of answering no when a source is unavailable', async () => {
    const combined = new CombinedBookingActivity([
      activity(false),
      activity(new NotImplementedException()),
    ]);
    await expect(combined.hasUpcomingConfirmedBookings('u1')).rejects.toThrow(
      NotImplementedException,
    );
  });

  it('handles a source that throws before returning a promise', async () => {
    const throwsAtOnce = {
      hasUpcomingConfirmedBookings: (): Promise<boolean> => {
        throw new NotImplementedException();
      },
    };
    await expect(
      new CombinedBookingActivity([
        activity(true),
        throwsAtOnce,
      ]).hasUpcomingConfirmedBookings('u1'),
    ).resolves.toBe(true);
    await expect(
      new CombinedBookingActivity([
        activity(false),
        throwsAtOnce,
      ]).hasUpcomingConfirmedBookings('u1'),
    ).rejects.toThrow(NotImplementedException);
  });
});

describe('CombinedAdminBookings (ACC-17)', () => {
  const failing: AdminBookingsSource = {
    list: () => Promise.reject(new NotImplementedException()),
  };

  it('merges both sources newest first, then by id, with the full total', async () => {
    const flights = source([
      row('flight', 'f1', '2026-12-01'),
      row('flight', 'f2', '2026-12-05'),
    ]);
    const hotels = source([
      row('hotel', 'h1', '2026-12-03'),
      row('hotel', 'a0', '2026-12-05'),
    ]);
    const combined = new CombinedAdminBookings({
      flight: flights,
      hotel: hotels,
    });

    const result = await combined.list(query());

    expect(result.rows.map((r) => r.id)).toEqual(['a0', 'f2', 'h1', 'f1']);
    expect(result.total).toBe(4);
  });

  it('asks each source for page 1 with N x pageSize rows and cuts out page N', async () => {
    const flights = source(
      Array.from({ length: 15 }, (_, i) =>
        row(
          'flight',
          `f${String(i).padStart(2, '0')}`,
          `2026-01-${String(i + 1).padStart(2, '0')}`,
        ),
      ),
    );
    const hotels = source(
      Array.from({ length: 15 }, (_, i) =>
        row(
          'hotel',
          `h${String(i).padStart(2, '0')}`,
          `2026-02-${String(i + 1).padStart(2, '0')}`,
        ),
      ),
    );
    const combined = new CombinedAdminBookings({
      flight: flights,
      hotel: hotels,
    });

    const page2 = await combined.list(query({ page: 2 }));

    expect(flights.list).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'flight', page: 1, pageSize: 20 }),
    );
    expect(hotels.list).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'hotel', page: 1, pageSize: 20 }),
    );
    // Hotels are all in February, so page 1 is hotels h14..h05 and page 2
    // is h04..h00 followed by the newest flights f14..f10.
    expect(page2.rows.map((r) => r.id)).toEqual([
      'h04',
      'h03',
      'h02',
      'h01',
      'h00',
      'f14',
      'f13',
      'f12',
      'f11',
      'f10',
    ]);
    expect(page2.total).toBe(30);

    const page3 = await combined.list(query({ page: 3 }));
    expect(page3.rows.map((r) => r.id)).toEqual([
      'f09',
      'f08',
      'f07',
      'f06',
      'f05',
      'f04',
      'f03',
      'f02',
      'f01',
      'f00',
    ]);
  });

  it('passes the filters through and asks only the source for the chosen type', async () => {
    const flights = source([row('flight', 'f1', '2026-12-01')]);
    const combined = new CombinedAdminBookings({
      flight: flights,
      hotel: failing,
    });
    const from = new Date('2026-01-01');
    const to = new Date('2026-12-31');

    const result = await combined.list(
      query({ type: 'flight', status: 'Confirmed', from, to }),
    );

    expect(result).toMatchObject({ total: 1, rows: [{ id: 'f1' }] });
    expect(flights.list).toHaveBeenCalledWith({
      type: 'flight',
      status: 'Confirmed',
      from,
      to,
      page: 1,
      pageSize: 10,
    });
  });

  it('returns an empty page past the end', async () => {
    const combined = new CombinedAdminBookings({
      flight: source([row('flight', 'f1', '2026-12-01')]),
      hotel: source([]),
    });
    await expect(combined.list(query({ page: 5 }))).resolves.toEqual({
      rows: [],
      total: 1,
    });
  });

  it('fails when a source it needs is unavailable', async () => {
    const combined = new CombinedAdminBookings({
      flight: source([]),
      hotel: failing,
    });
    await expect(combined.list(query())).rejects.toThrow(
      NotImplementedException,
    );
  });
});

describe('CombinedBookingActivity.hasLiveHolds (ACC-12)', () => {
  const holds = (answer: boolean) => ({
    hasUpcomingConfirmedBookings: jest.fn(async () => false),
    hasLiveHolds: jest.fn(async () => answer),
  });

  it('is true when any source has a live hold', async () => {
    const combined = new CombinedBookingActivity([holds(false), holds(true)]);
    await expect(combined.hasLiveHolds('u1')).resolves.toBe(true);
  });

  it('is false when no source has one, or a source does not report holds', async () => {
    const combined = new CombinedBookingActivity([
      holds(false),
      activity(false),
    ]);
    await expect(combined.hasLiveHolds('u1')).resolves.toBe(false);
  });
});
