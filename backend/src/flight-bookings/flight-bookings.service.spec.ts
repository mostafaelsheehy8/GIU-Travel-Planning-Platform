import { ConflictException } from '@nestjs/common';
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

  function roundTrip() {
    const outbound = { ...booking('Confirmed'), roundTripGroupId: 'group-1' };
    const inbound = {
      ...booking('Confirmed'),
      _id: new Types.ObjectId(),
      totalAmount: 20_000,
      roundTripGroupId: 'group-1',
    };
    return { outbound, inbound };
  }

  it('refunds a cancelled round trip once, against the leg holding the payment', async () => {
    const { outbound, inbound } = roundTrip();
    const { instance, model, refunds, notifier } = service(outbound);
    model.find.mockResolvedValue([outbound, inbound]);
    // The user paid with the inbound leg's id, so the outbound leg has no payment.
    refunds.issueRefund
      .mockRejectedValueOnce(
        new ConflictException('This booking has no successful payment'),
      )
      .mockResolvedValueOnce(null);

    await instance.cancelConfirmed(bookingId.toString(), userId.toString());

    // 75% tier of each leg: 7,500 + 15,000.
    expect(refunds.issueRefund).toHaveBeenCalledTimes(2);
    expect(refunds.issueRefund).toHaveBeenNthCalledWith(1, {
      bookingType: 'flight',
      bookingId: outbound._id.toString(),
      amount: 22_500,
      reason: 'USER_CANCELLATION',
    });
    expect(refunds.issueRefund).toHaveBeenNthCalledWith(2, {
      bookingType: 'flight',
      bookingId: inbound._id.toString(),
      amount: 22_500,
      reason: 'USER_CANCELLATION',
    });
    expect(notifier.notify).toHaveBeenCalledTimes(2);
  });

  it('refunds both legs of a round trip in full once when the airline cancels', async () => {
    const { outbound, inbound } = roundTrip();
    const { instance, model, refunds, notifier } = service(outbound);
    model.find
      .mockResolvedValueOnce([outbound])
      .mockResolvedValueOnce([outbound, inbound]);

    const result = await instance.cancelAllForFlight(flightId.toString());

    expect(result).toEqual({ cancelledCount: 2 });
    expect(refunds.issueRefund).toHaveBeenCalledTimes(1);
    expect(refunds.issueRefund).toHaveBeenCalledWith({
      bookingType: 'flight',
      bookingId: outbound._id.toString(),
      amount: 30_000,
      reason: 'PROVIDER_CANCELLATION',
    });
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
});
