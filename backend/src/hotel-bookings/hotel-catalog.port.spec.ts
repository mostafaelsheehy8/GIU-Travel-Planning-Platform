import { NotImplementedException } from '@nestjs/common';
import { notIntegratedHotelCatalog } from './hotel-catalog.port';

describe('notIntegratedHotelCatalog', () => {
  it.each(['findById', 'findRooms', 'getPolicy'] as const)(
    '%s fails with 501 until Member 4 is integrated, never guessing an answer',
    async (method) => {
      await expect(
        (async () => notIntegratedHotelCatalog[method]('any-hotel'))(),
      ).rejects.toBeInstanceOf(NotImplementedException);
    },
  );
});
