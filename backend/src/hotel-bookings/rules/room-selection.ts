/** A room that is free for every night of the searched stay. */
export interface FreeRoom {
  maxOccupancy: number;
  pricePerNight: number;
}

/**
 * HTL-11: a hotel qualifies when it has at least `roomsWanted` free rooms whose
 * combined maximum occupancy covers the guests. Checking the largest rooms is
 * enough: if the biggest `roomsWanted` rooms cannot hold the guests, no other
 * choice of that many rooms can.
 */
export function qualifies(
  freeRooms: FreeRoom[],
  roomsWanted: number,
  guests: number,
): boolean {
  if (freeRooms.length < roomsWanted) return false;
  const capacity = freeRooms
    .map((room) => room.maxOccupancy)
    .sort((a, b) => b - a)
    .slice(0, roomsWanted)
    .reduce((sum, occupancy) => sum + occupancy, 0);
  return capacity >= guests;
}

/**
 * HTL-12: the hotel's price for filtering and sorting is the price per night of
 * its cheapest qualifying room. Member 5's decision: every room free for the
 * searched dates qualifies, whatever its size. Null when no room is free.
 */
export function cheapestFreeRoomPrice(freeRooms: FreeRoom[]): number | null {
  if (freeRooms.length === 0) return null;
  return Math.min(...freeRooms.map((room) => room.pricePerNight));
}
