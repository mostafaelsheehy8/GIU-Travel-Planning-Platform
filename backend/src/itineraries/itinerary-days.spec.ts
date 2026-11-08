import {
  checkOutDate,
  groupByCity,
  moveItem,
  numberDays,
  StoredDay,
} from './itinerary-days';

const days = (...cityIds: string[]): StoredDay[] =>
  cityIds.map((cityId, index) => ({ _id: `d${index + 1}`, cityId }));

describe('itinerary days', () => {
  describe('numberDays (ITN-05)', () => {
    it('numbers days from 1 and dates them from the start date', () => {
      const numbered = numberDays('2026-12-30', [
        { _id: 'a', cityId: 'cairo', notes: 'Pyramids' },
        { _id: 'b', cityId: 'cairo' },
        { _id: 'c', cityId: 'dubai' },
      ]);

      expect(numbered).toEqual([
        {
          id: 'a',
          dayNumber: 1,
          date: '2026-12-30',
          cityId: 'cairo',
          notes: 'Pyramids',
        },
        { id: 'b', dayNumber: 2, date: '2026-12-31', cityId: 'cairo' },
        { id: 'c', dayNumber: 3, date: '2027-01-01', cityId: 'dubai' },
      ]);
    });

    it('returns no days for an empty itinerary', () => {
      expect(numberDays('2026-12-30', [])).toEqual([]);
    });
  });

  describe('groupByCity (ITN-09)', () => {
    it('groups consecutive days in the same city only', () => {
      const groups = groupByCity(
        numberDays('2026-12-20', days('cairo', 'cairo', 'dubai', 'cairo')),
      );

      expect(groups).toEqual([
        {
          groupNumber: 1,
          cityId: 'cairo',
          firstDayNumber: 1,
          lastDayNumber: 2,
          startDate: '2026-12-20',
          endDate: '2026-12-21',
          dayCount: 2,
          dayIds: ['d1', 'd2'],
        },
        {
          groupNumber: 2,
          cityId: 'dubai',
          firstDayNumber: 3,
          lastDayNumber: 3,
          startDate: '2026-12-22',
          endDate: '2026-12-22',
          dayCount: 1,
          dayIds: ['d3'],
        },
        {
          groupNumber: 3,
          cityId: 'cairo',
          firstDayNumber: 4,
          lastDayNumber: 4,
          startDate: '2026-12-23',
          endDate: '2026-12-23',
          dayCount: 1,
          dayIds: ['d4'],
        },
      ]);
    });

    it('makes one group when every day is in the same city', () => {
      const groups = groupByCity(
        numberDays('2026-12-20', days('paris', 'paris', 'paris')),
      );
      expect(groups).toHaveLength(1);
      expect(groups[0]).toMatchObject({ dayCount: 3, endDate: '2026-12-22' });
    });

    it('returns no groups for no days', () => {
      expect(groupByCity([])).toEqual([]);
    });
  });

  describe('checkOutDate (ITN-25)', () => {
    it('is the day after the group’s last day, across a year end', () => {
      const [group] = groupByCity(
        numberDays('2026-12-30', days('cairo', 'cairo')),
      );
      expect(group.endDate).toBe('2026-12-31');
      expect(checkOutDate(group)).toBe('2027-01-01');
    });
  });

  describe('moveItem (ITN-08)', () => {
    it('moves an item forwards and backwards, shifting the ones between', () => {
      expect(moveItem(['a', 'b', 'c', 'd'], 0, 3)).toEqual([
        'b',
        'c',
        'd',
        'a',
      ]);
      expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual([
        'd',
        'a',
        'b',
        'c',
      ]);
      expect(moveItem(['a', 'b', 'c', 'd'], 1, 2)).toEqual([
        'a',
        'c',
        'b',
        'd',
      ]);
    });

    it('leaves the list as it is when the position does not change', () => {
      expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'b', 'c']);
    });

    it('does not change the input list', () => {
      const input = ['a', 'b', 'c'];
      moveItem(input, 0, 2);
      expect(input).toEqual(['a', 'b', 'c']);
    });

    it('regroups after a move (ITN-08 recalculates groupings)', () => {
      const moved = moveItem(days('cairo', 'dubai', 'cairo'), 1, 2);
      const groups = groupByCity(numberDays('2026-12-20', moved));
      expect(groups.map((g) => [g.cityId, g.dayCount])).toEqual([
        ['cairo', 2],
        ['dubai', 1],
      ]);
    });
  });
});
