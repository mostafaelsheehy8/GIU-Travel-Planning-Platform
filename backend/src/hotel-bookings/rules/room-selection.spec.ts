import { cheapestFreeRoomPrice, FreeRoom, qualifies } from './room-selection';

const rooms = (...occupancies: number[]): FreeRoom[] =>
  occupancies.map((maxOccupancy, i) => ({
    maxOccupancy,
    pricePerNight: 1000 * (i + 1),
  }));

describe('qualifies (HTL-11)', () => {
  it('fits the guests in the largest rooms', () => {
    expect(qualifies(rooms(2, 2, 4), 2, 6)).toBe(true);
  });

  it('fails when even the largest rooms are too small', () => {
    expect(qualifies(rooms(2, 2, 4), 2, 7)).toBe(false);
  });

  it('fails when there are fewer free rooms than requested', () => {
    expect(qualifies(rooms(4), 2, 2)).toBe(false);
  });

  it('works with the default of one room', () => {
    expect(qualifies(rooms(1, 3), 1, 3)).toBe(true);
    expect(qualifies(rooms(1, 2), 1, 3)).toBe(false);
  });

  it('fails with no free rooms', () => {
    expect(qualifies([], 1, 1)).toBe(false);
  });
});

describe('cheapestFreeRoomPrice (HTL-12)', () => {
  it('is the lowest price among all free rooms, whatever their size', () => {
    expect(
      cheapestFreeRoomPrice([
        { maxOccupancy: 4, pricePerNight: 15000 },
        { maxOccupancy: 1, pricePerNight: 5000 },
        { maxOccupancy: 2, pricePerNight: 8000 },
      ]),
    ).toBe(5000);
  });

  it('is null when no room is free', () => {
    expect(cheapestFreeRoomPrice([])).toBeNull();
  });
});
