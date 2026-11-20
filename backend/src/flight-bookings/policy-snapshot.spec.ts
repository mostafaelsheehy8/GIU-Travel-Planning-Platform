import { Types } from 'mongoose';
import { FlightBookingsService } from './flight-bookings.service';

describe('Flight booking policy snapshots', () => {
  it('returns the policy captured on the booking', async () => {
    const booking = {
      policySnapshots: [
        {
          providerId: 'airline-1',
          providerName: 'Snapshot Air',
          cancellationTiers: [{ daysBefore: 7, refundPercent: 50 }],
          baggage: {
            freeBags: 1,
            maxWeightKg: 23,
            extraBagPrice: 200,
            maxExtraBags: 2,
          },
        },
      ],
    };
    const model = {
      findById: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(booking),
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
      {} as never,
    );

    await expect(
      service.getPolicies(new Types.ObjectId().toString()),
    ).resolves.toEqual(booking.policySnapshots);
  });
});
