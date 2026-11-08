import { ValidationErrorDetail } from '../../common/error-response.dto';

export const MAX_CHILD_AGE = 17;

/** One room as requested, joined with the room's stored maximum occupancy. */
export interface RoomGuests {
  roomId: string;
  maxOccupancy: number;
  adults: number;
  childAges: number[];
}

/**
 * HTL-16 guest rules for one reservation. Workbook rules:
 * - at least one adult per reservation;
 * - children are aged 0-17;
 * - no room's guests may exceed its maximum occupancy.
 * Member 5's approved decisions (not in the workbook):
 * - children count toward occupancy (adults + children <= maxOccupancy);
 * - every room has at least one guest, and a room may hold only children;
 * - a room cannot be selected twice.
 * Field names follow the request body, such as rooms.1.childAges.
 */
export function roomGuestErrors(rooms: RoomGuests[]): ValidationErrorDetail[] {
  const errors: ValidationErrorDetail[] = [];
  const seen = new Set<string>();

  if (rooms.length === 0) {
    errors.push({ field: 'rooms', messages: ['Select at least one room'] });
    return errors;
  }

  rooms.forEach((room, index) => {
    const field = `rooms.${index}`;

    if (seen.has(room.roomId)) {
      errors.push({
        field: `${field}.roomId`,
        messages: ['The same room cannot be selected twice'],
      });
    }
    seen.add(room.roomId);

    if (!Number.isInteger(room.adults) || room.adults < 0) {
      errors.push({
        field: `${field}.adults`,
        messages: ['adults must be a whole number of 0 or more'],
      });
    }

    const badAge = room.childAges.some(
      (age) => !Number.isInteger(age) || age < 0 || age > MAX_CHILD_AGE,
    );
    if (badAge) {
      errors.push({
        field: `${field}.childAges`,
        messages: [
          `Each child's age must be a whole number from 0 to ${MAX_CHILD_AGE}`,
        ],
      });
    }

    const guests = room.adults + room.childAges.length;
    if (guests < 1) {
      errors.push({ field, messages: ['Each room needs at least one guest'] });
    } else if (guests > room.maxOccupancy) {
      errors.push({
        field,
        messages: [
          `This room holds at most ${room.maxOccupancy} guests (adults and children)`,
        ],
      });
    }
  });

  const totalAdults = rooms.reduce((sum, room) => sum + room.adults, 0);
  if (totalAdults < 1) {
    errors.push({
      field: 'rooms',
      messages: ['A reservation needs at least one adult'],
    });
  }
  return errors;
}
