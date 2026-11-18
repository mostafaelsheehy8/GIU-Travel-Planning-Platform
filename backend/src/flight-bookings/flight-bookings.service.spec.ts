import { Types } from 'mongoose';
import { FlightBookingsService } from './flight-bookings.service';

describe('FlightBookingsService cancellation', () => {
  const userId = new Types.ObjectId();
  const bookingId = new Types.ObjectId();
  const flightId = new Types.ObjectId();
  const cabinId = new Types.ObjectId();

  function booking(status: 'Confirmed' | 'Pending Payment') {
    return {
      _id: bookingId,
      id: bookingId.toString(),
      userId,
      providerId: new Types.ObjectId().toString(),
      status,
      totalAmount: 10_000,
      currency: 'USD',
      datesStart: new Date('2026-12-20T10:00:00.000Z'),
      holdExpiresAt: new Date('2026-12-01T10:00:00.000Z'),
      roundTripGroupId: null as string | null,
      segments: [
        {
          flightId,
          cabinId,
          seatsHeld: status === 'Pending Payment' ? 2 : 0,
          seatsBooked: status === 'Confirmed' ? 2 : 0,
        },
      ],
    };
  }

  function service(current: ReturnType<typeof booking>) {
    const model = {
      findOne: jest.fn().mockResolvedValue(current),
      findById: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(current),
      }),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      find: jest.fn(),
    };
    const inventory = {
      releaseHold: jest.fn().mockResolvedValue(undefined),
      releaseBooked: jest.fn().mockResolvedValue(undefined),
    };
    const refunds = { issueRefund: jest.fn().mockResolvedValue(null) };
    const notifier = { notify: jest.fn().mockResolvedValue(undefined) };
    const airlines = {
      findById: jest.fn().mockResolvedValue({
        name: 'Test Airline',
        cancellationTiers: [{ daysBeforeDeparture: 0, refundPercent: 75 }],
      }),
    };
    const instance = new FlightBookingsService(
      model as never,
      {} as never,
      airlines as never,
      {} as never,
      inventory as never,
      {} as never,
      notifier as never,
      refunds as never,
    );
    return { instance, model, inventory, refunds, notifier };
  }

  it('cancels a confirmed booking, releases booked seats, refunds, and notifies', async () => {
    const current = booking('Confirmed');
    const { instance, model, inventory, refunds, notifier } = service(current);

    await instance.cancelConfirmed(
      bookingId.toString(),
      userId.toString(),
      7_500,
    );

    expect(model.updateOne).toHaveBeenCalledWith(
      { _id: bookingId, status: 'Confirmed' },
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'Cancelled' }),
      }),
    );
    expect(inventory.releaseBooked).toHaveBeenCalledWith(
      flightId.toString(),
      cabinId.toString(),
      2,
    );
    expect(refunds.issueRefund).toHaveBeenCalledWith({
      bookingType: 'flight',
      bookingId: bookingId.toString(),
      amount: 7_500,
      reason: 'USER_CANCELLATION',
    });

    expect(notifier.notify).toHaveBeenCalledTimes(1);
  });

  it('cancels a pending booking by releasing its hold without issuing a refund', async () => {
    const current = booking('Pending Payment');
    const { instance, inventory, refunds } = service(current);

    await instance.cancelConfirmed(bookingId.toString(), userId.toString());

    expect(inventory.releaseHold).toHaveBeenCalledWith(
      flightId.toString(),
      cabinId.toString(),
      2,
    );
    expect(inventory.releaseBooked).not.toHaveBeenCalled();
    expect(refunds.issueRefund).not.toHaveBeenCalled();
  });

  it('does not notify or refund when the conditional cancellation loses a race', async () => {
    const current = booking('Confirmed');
    const { instance, model, inventory, refunds, notifier } = service(current);
    model.updateOne.mockResolvedValue({ modifiedCount: 0 });

    await instance.cancelConfirmed(
      bookingId.toString(),
      userId.toString(),
      5_000,
    );

    expect(inventory.releaseBooked).not.toHaveBeenCalled();
    expect(refunds.issueRefund).not.toHaveBeenCalled();
    expect(notifier.notify).not.toHaveBeenCalled();
  });

  it('cancels confirmed and pending bookings for a flight only once', async () => {
    const confirmed = booking('Confirmed');
    const pending = {
      ...booking('Pending Payment'),
      _id: new Types.ObjectId(),
    };
    const { instance, model, inventory, refunds, notifier } =
      service(confirmed);
    model.find.mockResolvedValue([confirmed, pending]);

    const cancelled = await instance.cancelAllForFlight(flightId.toString());

    expect(cancelled).toEqual({ cancelledCount: 2 });
    expect(model.updateOne).toHaveBeenCalledTimes(2);
    expect(inventory.releaseBooked).toHaveBeenCalledTimes(1);
    expect(inventory.releaseHold).toHaveBeenCalledTimes(1);
    expect(refunds.issueRefund).toHaveBeenCalledTimes(1);
    expect(notifier.notify).toHaveBeenCalledTimes(2);
  });

  it('uses the grouped booking documents as one payable', async () => {
    const first = booking('Pending Payment');
    const second = {
      ...booking('Pending Payment'),
      _id: new Types.ObjectId(),
      providerId: new Types.ObjectId().toString(),
      totalAmount: 12_000,
      holdExpiresAt: new Date('2026-12-01T10:00:00.000Z'),
      roundTripGroupId: 'group-1',
    };
    first.roundTripGroupId = 'group-1';
    const model = {
      findById: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(first),
      }),
      find: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([first, second]),
      }),
    };
    const instance = new FlightBookingsService(
      model as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(instance.getPayable(first._id.toString())).resolves.toEqual(
      expect.objectContaining({
        totalAmount: 22_000,
        holdExpiresAt: first.holdExpiresAt,
        providerIds: [first.providerId, second.providerId],
      }),
    );
  });
});

describe('FlightBookingsService admin date filtering', () => {
  it('filters round trips by outbound date and returns one row with both legs', async () => {
    const userId = new Types.ObjectId();
    const providerId = new Types.ObjectId().toString();
    const groupOutsideRange = 'outside-range';
    const groupInsideRange = 'inside-range';
    const bookingDocument = (
      groupId: string,
      outboundDate: string,
    ): Record<string, unknown> =>
      ({
        _id: new Types.ObjectId(),
        roundTripGroupId: groupId,
        reference: `REF-${groupId}`,
        userId,
        providerId,
        status: 'Confirmed',
        totalAmount: 100,
        currency: 'USD',
        datesStart: new Date(`${outboundDate}T10:00:00.000Z`),
        datesEnd: new Date(`${outboundDate}T12:00:00.000Z`),
      }) as Record<string, unknown>;
    const outsideOutbound = bookingDocument(groupOutsideRange, '2026-12-01');
    const outsideReturn = {
      ...bookingDocument(groupOutsideRange, '2026-12-10'),
      datesStart: new Date('2026-12-10T10:00:00.000Z'),
      datesEnd: new Date('2026-12-10T12:00:00.000Z'),
    };
    const insideOutbound = bookingDocument(groupInsideRange, '2026-12-05');
    const insideReturn = {
      ...bookingDocument(groupInsideRange, '2026-12-10'),
      datesStart: new Date('2026-12-10T10:00:00.000Z'),
      datesEnd: new Date('2026-12-10T12:00:00.000Z'),
    };
    const model = {
      find: jest.fn().mockReturnValue({
        sort: jest
          .fn()
          .mockResolvedValue([
            outsideReturn,
            insideReturn,
            insideOutbound,
            outsideOutbound,
          ]),
      }),
    };
    const service = new FlightBookingsService(
      model as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const result = await service.listAdmin({
      page: 1,
      pageSize: 10,
      from: new Date('2026-12-04T00:00:00.000Z'),
      to: new Date('2026-12-11T00:00:00.000Z'),
    });

    expect(result.total).toBe(1);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      reference: `REF-${groupInsideRange}`,
      amount: { value: 200, currency: 'USD' },
      dates: {
        start: new Date('2026-12-05T10:00:00.000Z'),
        end: new Date('2026-12-10T12:00:00.000Z'),
      },
    });
  });

  describe('FlightBookingsService airline booking views (FLT-29)', () => {
    const flightId = new Types.ObjectId();
    const cabinId = new Types.ObjectId();
    const airlineId = new Types.ObjectId();
    const actor = {
      id: new Types.ObjectId().toString(),
      role: 'AIRLINE_MODERATOR',
      assignedProvider: { type: 'airline', id: airlineId.toString() },
    } as never;

    function createService() {
      const bookings = {
        find: jest.fn().mockResolvedValue([
          {
            reference: 'ABC123',
            status: 'Confirmed',
            passengers: [
              { fullName: 'Doe, Jane' },
              { fullName: 'John "JJ" Doe' },
            ],
            segments: [{ flightId, cabinId, seatsBooked: 2 }],
          },
          {
            reference: null,
            status: 'Cancelled',
            passengers: [{ fullName: 'Alex Smith' }],
            segments: [{ flightId, cabinId, seatsBooked: 1 }],
          },
        ]),
      };
      const flights = {
        findDetails: jest.fn().mockResolvedValue({
          airline: { id: airlineId.toString() },
          cabins: [
            { id: cabinId.toString(), class: 'Economy', seatsAvailable: 7 },
          ],
        }),
      };
      const instance = new FlightBookingsService(
        bookings as never,
        flights as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        undefined,
      );
      return { instance };
    }

    it('lists confirmed and cancelled bookings with cabin and remaining seats', async () => {
      const { instance } = createService();

      await expect(
        instance.listForAirline(actor, flightId.toString()),
      ).resolves.toEqual({
        bookings: [
          {
            reference: 'ABC123',
            passengerNames: ['Doe, Jane', 'John "JJ" Doe'],
            cabin: 'Economy',
            seats: 2,
            status: 'Confirmed',
          },
          {
            reference: null,
            passengerNames: ['Alex Smith'],
            cabin: 'Economy',
            seats: 1,
            status: 'Cancelled',
          },
        ],
        seatsRemainingByCabin: { Economy: 7 },
      });
    });

    it('exports a CSV passenger list with escaped values', async () => {
      const { instance } = createService();

      await expect(
        instance.exportPassengersForAirline(actor, flightId.toString()),
      ).resolves.toBe(
        'reference,passengerName,cabin,status\r\n' +
          'ABC123,"Doe, Jane",Economy,Confirmed\r\n' +
          'ABC123,"John ""JJ"" Doe",Economy,Confirmed\r\n' +
          ',Alex Smith,Economy,Cancelled',
      );
    });
  });
});
