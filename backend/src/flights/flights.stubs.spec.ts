import { NotImplementedException } from '@nestjs/common';
import {
  bookingsStub,
  notifierStub,
  referenceDataStub,
  uploadsStub,
} from './flights.stubs';

describe('flights stubs (agreed values until the owners merge)', () => {
  describe("Member 3's bookings stub", () => {
    it('reports no bookings and no Confirmed passengers', async () => {
      await expect(bookingsStub.hasAnyBooking('f1')).resolves.toBe(false);
      await expect(
        bookingsStub.getConfirmedPassengerUserIds('f1'),
      ).resolves.toEqual([]);
    });

    it('cancels nothing', async () => {
      await expect(bookingsStub.cancelAllForFlight('f1')).resolves.toEqual({
        cancelledCount: 0,
      });
    });

    it.each([
      [{ adults: 1 }, 1],
      [{ adults: 2, children: 3 }, 5],
      [{ adults: 2, children: 1, infants: 2 }, 3],
    ])('seatsNeeded(%j) is adults + children = %i', (passengers, seats) => {
      expect(bookingsStub.seatsNeeded(passengers)).toBe(seats);
    });
  });

  describe("Member 6's stubs", () => {
    it.each([
      ['findByIata', () => referenceDataStub.findByIata('CAI')],
      ['listAirports', () => referenceDataStub.listAirports({ page: 1 })],
      [
        'uploads.save',
        () =>
          uploadsStub.save(
            {
              originalname: 'a.png',
              mimetype: 'image/png',
              size: 1,
              buffer: Buffer.alloc(1),
            },
            { ownerType: 'airline', ownerId: 'a1', max: 1 },
          ),
      ],
    ])('%s fails with 501 instead of guessing', (_name, call) => {
      expect(call).toThrow(NotImplementedException);
    });

    it('notify only logs and resolves', async () => {
      await expect(
        notifierStub.notify(['u1'], 'FLIGHT_SCHEDULE_CHANGED', {}),
      ).resolves.toBeUndefined();
    });
  });
});
