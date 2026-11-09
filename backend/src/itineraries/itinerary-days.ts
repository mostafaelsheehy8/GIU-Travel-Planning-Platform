import { addDays, dateOfDay } from './itinerary-dates';

/** A stored day: only its city and notes (see ItineraryDay in the schema). */
export interface StoredDay {
  _id: unknown;
  cityId: string;
  notes?: string;
}

/** ITN-05: a day with the number and date that follow from its position. */
export interface NumberedDay {
  id: string;
  dayNumber: number;
  date: string;
  cityId: string;
  notes?: string;
}

/**
 * ITN-09: consecutive days in the same city. Groups are numbered in order;
 * ITN-25 uses the number to pick a group (team decision).
 */
export interface CityGroup {
  groupNumber: number;
  cityId: string;
  firstDayNumber: number;
  lastDayNumber: number;
  startDate: string;
  endDate: string;
  dayCount: number;
  dayIds: string[];
}

/**
 * ITN-05, ITN-07, ITN-08: day n is the n-th day in the list, dated
 * startDate + (n - 1). Nothing is stored, so after any add, delete or move
 * the numbers and dates are simply computed again.
 */
export function numberDays(
  startDate: string,
  days: StoredDay[],
): NumberedDay[] {
  return days.map((day, index) => ({
    id: String(day._id),
    dayNumber: index + 1,
    date: dateOfDay(startDate, index + 1),
    cityId: day.cityId,
    ...(day.notes !== undefined && { notes: day.notes }),
  }));
}

/** ITN-09: splits the days into runs of consecutive days in the same city. */
export function groupByCity(days: NumberedDay[]): CityGroup[] {
  const groups: CityGroup[] = [];
  for (const day of days) {
    const current = groups[groups.length - 1];
    if (current && current.cityId === day.cityId) {
      current.lastDayNumber = day.dayNumber;
      current.endDate = day.date;
      current.dayCount += 1;
      current.dayIds.push(day.id);
    } else {
      groups.push({
        groupNumber: groups.length + 1,
        cityId: day.cityId,
        firstDayNumber: day.dayNumber,
        lastDayNumber: day.dayNumber,
        startDate: day.date,
        endDate: day.date,
        dayCount: 1,
        dayIds: [day.id],
      });
    }
  }
  return groups;
}

/** ITN-25: a group's hotel stay runs from its first day to the day after its last. */
export function checkOutDate(group: CityGroup): string {
  return addDays(group.endDate, 1);
}

/**
 * ITN-08: a new list with the item at `from` moved to `to` (0-based); the
 * items in between shift by one. The input list is not changed.
 */
export function moveItem<T>(items: T[], from: number, to: number): T[] {
  const result = [...items];
  const [moved] = result.splice(from, 1);
  result.splice(to, 0, moved);
  return result;
}
