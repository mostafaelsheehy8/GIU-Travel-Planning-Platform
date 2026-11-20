import {
  AdminBookingRow,
  AdminBookingsQuery,
  AdminBookingsSource,
  BookingActivity,
  BookingType,
} from './integration.ports';

const BOOKING_TYPES: BookingType[] = ['flight', 'hotel'];

/**
 * ACC-12: one answer from every booking source (Member 3 flights, Member 5
 * hotels). A single upcoming Confirmed booking anywhere blocks deactivation,
 * even if another source is unavailable. Otherwise an unavailable source fails
 * the check, because "no bookings" cannot be confirmed.
 */
export class CombinedBookingActivity implements BookingActivity {
  constructor(private readonly sources: BookingActivity[]) {}

  hasUpcomingConfirmedBookings(userId: string): Promise<boolean> {
    return this.any((source) => source.hasUpcomingConfirmedBookings(userId));
  }

  /** The same rule for a live Pending Payment hold (ACC-12). */
  hasLiveHolds(userId: string): Promise<boolean> {
    return this.any(
      async (source) => (await source.hasLiveHolds?.(userId)) ?? false,
    );
  }

  private async any(
    ask: (source: BookingActivity) => Promise<boolean>,
  ): Promise<boolean> {
    // A source may throw before returning a promise, so each call is wrapped.
    const answers = await Promise.allSettled(
      this.sources.map(async (source) => ask(source)),
    );
    if (answers.some((a) => a.status === 'fulfilled' && a.value)) return true;
    const failed = answers.find((a) => a.status === 'rejected');
    if (failed) throw failed.reason;
    return false;
  }
}

/** Newest start date first, then id, as agreed in API-CONTRACTS.md section 7. */
function byStartDescThenId(left: AdminBookingRow, right: AdminBookingRow) {
  const byDate =
    new Date(right.dates.start).getTime() -
    new Date(left.dates.start).getTime();
  if (byDate !== 0) return byDate;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

/**
 * ACC-17: merges the flight and hotel lists into one page. Each source sorts
 * its own rows, so the first page × pageSize rows of each source are enough to
 * build page N of the merged list (API-CONTRACTS.md section 7).
 */
export class CombinedAdminBookings implements AdminBookingsSource {
  constructor(
    private readonly sources: Record<BookingType, AdminBookingsSource>,
  ) {}

  async list(
    query: AdminBookingsQuery,
  ): Promise<{ rows: AdminBookingRow[]; total: number }> {
    const types = query.type ? [query.type] : BOOKING_TYPES;
    const results = await Promise.all(
      types.map((type) =>
        this.sources[type].list({
          ...query,
          type,
          page: 1,
          pageSize: query.page * query.pageSize,
        }),
      ),
    );
    const offset = (query.page - 1) * query.pageSize;
    const rows = results
      .flatMap((result) => result.rows)
      .sort(byStartDescThenId)
      .slice(offset, offset + query.pageSize);
    const total = results.reduce((sum, result) => sum + result.total, 0);
    return { rows, total };
  }
}
