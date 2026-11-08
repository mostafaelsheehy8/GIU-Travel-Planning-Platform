import { historyGroup } from './grouping';

const today = '2026-12-10';
const now = new Date('2026-12-10T10:00:00Z');
const later = new Date('2026-12-10T10:05:00Z');
const earlier = new Date('2026-12-10T09:55:00Z');

describe('historyGroup (HTL-20)', () => {
  it('puts a future Confirmed stay in Upcoming', () => {
    expect(
      historyGroup({ status: 'Confirmed', checkOut: '2026-12-20' }, today, now),
    ).toBe('upcoming');
  });

  it('keeps a stay in progress in Upcoming, including on the check-out day', () => {
    expect(
      historyGroup({ status: 'Confirmed', checkOut: '2026-12-12' }, today, now),
    ).toBe('upcoming');
    expect(
      historyGroup({ status: 'Confirmed', checkOut: today }, today, now),
    ).toBe('upcoming');
  });

  it('moves a Confirmed stay to Past the day after check-out', () => {
    expect(
      historyGroup({ status: 'Confirmed', checkOut: '2026-12-09' }, today, now),
    ).toBe('past');
  });

  it('puts Completed in Past and Cancelled in Cancelled', () => {
    expect(
      historyGroup({ status: 'Completed', checkOut: '2026-12-01' }, today, now),
    ).toBe('past');
    expect(
      historyGroup({ status: 'Cancelled', checkOut: '2026-12-20' }, today, now),
    ).toBe('cancelled');
  });

  it('shows Pending Payment in Upcoming only while the hold is active', () => {
    const pending = {
      status: 'Pending Payment' as const,
      checkOut: '2026-12-20',
    };
    expect(historyGroup({ ...pending, holdExpiresAt: later }, today, now)).toBe(
      'upcoming',
    );
    expect(
      historyGroup({ ...pending, holdExpiresAt: earlier }, today, now),
    ).toBeNull();
    expect(
      historyGroup({ ...pending, holdExpiresAt: now }, today, now),
    ).toBeNull();
  });

  it('hides Pending Payment that has no hold expiry', () => {
    expect(
      historyGroup(
        { status: 'Pending Payment', checkOut: '2026-12-20' },
        today,
        now,
      ),
    ).toBeNull();
    expect(
      historyGroup(
        {
          status: 'Pending Payment',
          checkOut: '2026-12-20',
          holdExpiresAt: null,
        },
        today,
        now,
      ),
    ).toBeNull();
  });

  it('hides Expired', () => {
    expect(
      historyGroup({ status: 'Expired', checkOut: '2026-12-20' }, today, now),
    ).toBeNull();
  });
});
