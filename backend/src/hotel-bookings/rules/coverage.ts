/**
 * A room's bookable range (HTL-04) or blocked range (HTL-06), as Member 4
 * stores it. Agreed in HOTELS-DESIGN.md section 3: ranges are half-open over
 * nights, [startDate, endDate), the same rule as a stay [checkIn, checkOut).
 */
export interface NightRange {
  startDate: string;
  endDate: string;
}

function inRange(night: string, range: NightRange): boolean {
  return range.startDate <= night && night < range.endDate;
}

/**
 * HTL-04, HTL-18: the nights not covered by any bookable range. Adjacent
 * ranges together cover a stay that crosses from one to the other, and a room
 * with no bookable range is not bookable (agreed with Member 4).
 */
export function nightsOutside(
  ranges: readonly NightRange[],
  nights: readonly string[],
): string[] {
  return nights.filter((night) => !ranges.some((r) => inRange(night, r)));
}

/**
 * HTL-11, HTL-15: every night is inside a bookable range and outside every
 * blocked range. Taken nights (reservations, holds, block locks) are checked
 * separately against the room-night locks.
 */
export function coversStay(
  room: { availability: readonly NightRange[]; blocks: readonly NightRange[] },
  nights: readonly string[],
): boolean {
  return (
    nightsOutside(room.availability, nights).length === 0 &&
    nightsInside(room.blocks, nights).length === 0
  );
}

/** HTL-06, HTL-18: the nights that fall inside a blocked range. */
export function nightsInside(
  ranges: readonly NightRange[],
  nights: readonly string[],
): string[] {
  return nights.filter((night) => ranges.some((r) => inRange(night, r)));
}
