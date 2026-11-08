import { ConflictException } from '@nestjs/common';
import { SeatInventoryService } from './seat-inventory.service';

describe('SeatInventoryService', () => {
  it('holds seats with one conditional atomic update', async () => {
    const updateOne = jest.fn().mockResolvedValue({ modifiedCount: 1 });
    const service = new SeatInventoryService({ updateOne } as never);

    await service.hold('507f1f77bcf86cd799439011', '507f1f77bcf86cd799439012', 2);

    expect(updateOne).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'Scheduled',
        cabins: {
          $elemMatch: {
            _id: expect.anything(),
            seatsAvailable: { $gte: 2 },
          },
        },
      }),
      {
        $inc: {
          'cabins.$.seatsHeld': 2,
          'cabins.$.seatsAvailable': -2,
        },
      },
    );
  });

  it('rejects a hold when the conditional update changes no document', async () => {
    const service = new SeatInventoryService({
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 0 }),
    } as never);

    await expect(
      service.hold(
        '507f1f77bcf86cd799439011',
        '507f1f77bcf86cd799439012',
        2,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('moves held seats to booked seats atomically', async () => {
    const updateOne = jest.fn().mockResolvedValue({ modifiedCount: 1 });
    const service = new SeatInventoryService({ updateOne } as never);

    await service.confirm(
      '507f1f77bcf86cd799439011',
      '507f1f77bcf86cd799439012',
      2,
    );

    expect(updateOne.mock.calls[0][1]).toEqual({
      $inc: {
        'cabins.$.seatsHeld': -2,
        'cabins.$.seatsBooked': 2,
      },
    });
  });
});
