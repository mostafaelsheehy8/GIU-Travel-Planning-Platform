import { todayInPlatformZone } from './time';

describe('todayInPlatformZone', () => {
  it('uses the Cairo date when it differs from the UTC date', () => {
    expect(todayInPlatformZone(new Date('2026-11-07T22:30:00Z'))).toBe(
      '2026-11-08',
    );
  });

  it('keeps the same date earlier in the day', () => {
    expect(todayInPlatformZone(new Date('2026-11-07T12:00:00Z'))).toBe(
      '2026-11-07',
    );
  });

  it('pads the month and day', () => {
    expect(todayInPlatformZone(new Date('2026-03-05T12:00:00Z'))).toBe(
      '2026-03-05',
    );
  });
});
