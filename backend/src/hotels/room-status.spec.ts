import { ReservationOverlap } from './hotels.ports';
import { roomNightStatuses } from './room-status';

const reservation = (
  checkIn: string,
  checkOut: string,
  fields: Partial<ReservationOverlap> = {},
): ReservationOverlap => ({
  roomId: 'r1',
  reservationId: 'res-1',
  reference: 'HTL-AAA',
  status: 'Confirmed',
  checkIn,
  checkOut,
  ...fields,
});

const statuses = (views: { date: string; status: string }[]) =>
  views.map((v) => `${v.date.slice(8)} ${v.status}`);

describe('roomNightStatuses (HTL-08)', () => {
  const room = {
    availability: [{ startDate: '2026-12-02', endDate: '2026-12-08' }],
    blocks: [{ id: 'b1', startDate: '2026-12-05', endDate: '2026-12-06' }],
  };

  it('gives one status per night in [from, to)', () => {
    const views = roomNightStatuses(room, [], '2026-12-01', '2026-12-09');

    expect(statuses(views)).toEqual([
      '01 Not bookable',
      '02 Available',
      '03 Available',
      '04 Available',
      '05 Blocked',
      '06 Available',
      '07 Available',
      '08 Not bookable',
    ]);
  });

  it('shows Booked with the reference, over Available', () => {
    const views = roomNightStatuses(
      room,
      [reservation('2026-12-03', '2026-12-05')],
      '2026-12-02',
      '2026-12-06',
    );

    expect(views).toEqual([
      { date: '2026-12-02', status: 'Available' },
      {
        date: '2026-12-03',
        status: 'Booked',
        reference: 'HTL-AAA',
        reservationStatus: 'Confirmed',
      },
      {
        date: '2026-12-04',
        status: 'Booked',
        reference: 'HTL-AAA',
        reservationStatus: 'Confirmed',
      },
      { date: '2026-12-05', status: 'Blocked', blockId: 'b1' },
    ]);
  });

  it('shows a hold as Booked with no reference and Pending Payment', () => {
    const [night] = roomNightStatuses(
      room,
      [
        reservation('2026-12-03', '2026-12-04', {
          reference: null,
          status: 'Pending Payment',
        }),
      ],
      '2026-12-03',
      '2026-12-04',
    );

    expect(night).toEqual({
      date: '2026-12-03',
      status: 'Booked',
      reference: null,
      reservationStatus: 'Pending Payment',
    });
  });

  it('shows a Completed (past) stay as Booked with its reference', () => {
    const views = roomNightStatuses(
      room,
      [
        reservation('2026-12-03', '2026-12-05', {
          reference: 'HTL-PAST',
          status: 'Completed',
        }),
      ],
      '2026-12-03',
      '2026-12-06',
    );

    expect(views).toEqual([
      {
        date: '2026-12-03',
        status: 'Booked',
        reference: 'HTL-PAST',
        reservationStatus: 'Completed',
      },
      {
        date: '2026-12-04',
        status: 'Booked',
        reference: 'HTL-PAST',
        reservationStatus: 'Completed',
      },
      { date: '2026-12-05', status: 'Blocked', blockId: 'b1' },
    ]);
  });

  it('puts Booked over Blocked, and Confirmed over a hold on the same night', () => {
    const views = roomNightStatuses(
      room,
      [
        reservation('2026-12-05', '2026-12-06', {
          reference: 'HTL-CONF',
        }),
        reservation('2026-12-05', '2026-12-06', {
          reference: null,
          status: 'Pending Payment',
        }),
      ],
      '2026-12-05',
      '2026-12-06',
    );

    expect(views[0]).toMatchObject({
      status: 'Booked',
      reference: 'HTL-CONF',
      reservationStatus: 'Confirmed',
    });
  });

  it('shows a reservation outside the bookable ranges as Booked', () => {
    const [night] = roomNightStatuses(
      room,
      [reservation('2026-12-20', '2026-12-21')],
      '2026-12-20',
      '2026-12-21',
    );
    expect(night.status).toBe('Booked');
  });

  it('clips ranges and reservations to the requested window', () => {
    const views = roomNightStatuses(
      room,
      [reservation('2026-11-25', '2026-12-04')],
      '2026-12-03',
      '2026-12-05',
    );
    expect(statuses(views)).toEqual(['03 Booked', '04 Available']);
  });

  it('shows every night as Not bookable for a room with no ranges', () => {
    const views = roomNightStatuses(
      { availability: [], blocks: [] },
      [],
      '2026-12-01',
      '2026-12-03',
    );
    expect(statuses(views)).toEqual(['01 Not bookable', '02 Not bookable']);
  });
});
