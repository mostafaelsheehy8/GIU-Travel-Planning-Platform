import { RESERVATION_REFERENCE_PATTERN } from '../schemas/hotel-reservation.schema';
import { newReservationReference } from './reference';

describe('newReservationReference (HTL-17)', () => {
  it('is HTL- followed by 6 capital letters or digits', () => {
    for (let i = 0; i < 200; i += 1) {
      expect(newReservationReference()).toMatch(RESERVATION_REFERENCE_PATTERN);
    }
  });

  it('can use every letter and digit', () => {
    expect(newReservationReference(() => 0)).toBe('HTL-AAAAAA');
    expect(newReservationReference(() => 35)).toBe('HTL-999999');
  });

  it('gives different references', () => {
    const references = new Set(
      Array.from({ length: 1000 }, () => newReservationReference()),
    );
    // 36^6 (about 2 billion) possible codes: 1000 draws almost never repeat.
    expect(references.size).toBeGreaterThan(995);
  });
});
