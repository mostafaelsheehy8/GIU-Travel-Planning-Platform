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
