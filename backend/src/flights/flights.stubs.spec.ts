import { bookingsStub } from './flights.stubs';

describe('flights stubs (agreed values until the owners merge)', () => {
  describe("Member 3's bookings stub", () => {
    it('reports no bookings and no Confirmed passengers', async () => {
      await expect(bookingsStub.hasAnyBooking('f1')).resolves.toBe(false);
      await expect(
        bookingsStub.getConfirmedPassengerUserIds('f1'),
      ).resolves.toEqual([]);
    });

    it('syncs no booking times', async () => {
      await expect(bookingsStub.syncFlightSchedule('f1')).resolves.toBe(0);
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
});
