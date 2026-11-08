import { RoomGuests, roomGuestErrors } from './occupancy';

const room = (overrides: Partial<RoomGuests> = {}): RoomGuests => ({
  roomId: 'r1',
  maxOccupancy: 3,
  adults: 1,
  childAges: [],
  ...overrides,
});

describe('roomGuestErrors (HTL-16)', () => {
  it('accepts a valid multi-room reservation', () => {
    expect(
      roomGuestErrors([
        room({ roomId: 'r1', adults: 2, childAges: [5] }),
        room({ roomId: 'r2', adults: 0, childAges: [12, 17] }),
      ]),
    ).toEqual([]);
  });

  it('accepts a room filled exactly to its maximum occupancy', () => {
    expect(roomGuestErrors([room({ adults: 2, childAges: [0] })])).toEqual([]);
  });

  it('rejects a room over its maximum occupancy, counting children', () => {
    expect(roomGuestErrors([room({ adults: 2, childAges: [3, 4] })])).toEqual([
      {
        field: 'rooms.0',
        messages: ['This room holds at most 3 guests (adults and children)'],
      },
    ]);
  });

  it('rejects a reservation with no adults', () => {
    expect(roomGuestErrors([room({ adults: 0, childAges: [10] })])).toEqual([
      { field: 'rooms', messages: ['A reservation needs at least one adult'] },
    ]);
  });

  it('rejects a room with no guests', () => {
    expect(
      roomGuestErrors([
        room({ roomId: 'r1', adults: 1 }),
        room({ roomId: 'r2', adults: 0, childAges: [] }),
      ]),
    ).toEqual([
      { field: 'rooms.1', messages: ['Each room needs at least one guest'] },
    ]);
  });

  it.each([18, -1, 4.5])('rejects a child aged %p', (age) => {
    expect(roomGuestErrors([room({ childAges: [age] })])).toEqual([
      {
        field: 'rooms.0.childAges',
        messages: ["Each child's age must be a whole number from 0 to 17"],
      },
    ]);
  });

  it('rejects the same room selected twice', () => {
    expect(
      roomGuestErrors([room({ roomId: 'r1' }), room({ roomId: 'r1' })]),
    ).toEqual([
      {
        field: 'rooms.1.roomId',
        messages: ['The same room cannot be selected twice'],
      },
    ]);
  });

  it('rejects an empty room list', () => {
    expect(roomGuestErrors([])).toEqual([
      { field: 'rooms', messages: ['Select at least one room'] },
    ]);
  });
});
