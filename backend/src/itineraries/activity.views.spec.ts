import {
  activitiesByDay,
  StoredActivity,
  toActivityView,
} from './activity.views';

const stored = (fields: Partial<StoredActivity> & { _id: string }) =>
  ({
    itineraryId: 'itin',
    dayId: 'day1',
    name: 'Name',
    description: 'Description',
    ...fields,
  }) as StoredActivity;

describe('activity views (ITN-10)', () => {
  describe('toActivityView', () => {
    it('shows a missing time and cost as null', () => {
      expect(toActivityView(stored({ _id: 'a1' }))).toEqual({
        id: 'a1',
        itineraryId: 'itin',
        dayId: 'day1',
        name: 'Name',
        description: 'Description',
        time: null,
        cost: null,
      });
    });

    it('keeps the time and only the amount and currency of the cost', () => {
      const view = toActivityView(
        stored({
          _id: 'a1',
          time: '09:30',
          cost: { amount: 1500, currency: 'USD' },
        }),
      );
      expect(view.time).toBe('09:30');
      expect(view.cost).toEqual({ amount: 1500, currency: 'USD' });
    });
  });

  describe('activitiesByDay', () => {
    it('groups by day, earliest time first, with untimed activities last', () => {
      const byDay = activitiesByDay([
        stored({ _id: 'a1', name: 'No time, added first' }),
        stored({ _id: 'a2', name: 'Afternoon', time: '14:00' }),
        stored({ _id: 'a3', name: 'Morning', time: '09:30' }),
        stored({ _id: 'a4', name: 'Other day', dayId: 'day2', time: '08:00' }),
        stored({ _id: 'a5', name: 'No time, added second' }),
      ]);

      expect(byDay.get('day1')?.map((a) => a.name)).toEqual([
        'Morning',
        'Afternoon',
        'No time, added first',
        'No time, added second',
      ]);
      expect(byDay.get('day2')?.map((a) => a.name)).toEqual(['Other day']);
    });

    it('keeps the order added for activities at the same time', () => {
      const byDay = activitiesByDay([
        stored({ _id: 'a2', name: 'Second', time: '10:00' }),
        stored({ _id: 'a1', name: 'First', time: '10:00' }),
      ]);
      expect(byDay.get('day1')?.map((a) => a.name)).toEqual([
        'First',
        'Second',
      ]);
    });

    it('has no entry for a day with no activities', () => {
      expect(activitiesByDay([]).get('day1')).toBeUndefined();
    });
  });
});
