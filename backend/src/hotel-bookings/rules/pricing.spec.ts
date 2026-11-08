import { stayTotal } from './pricing';

describe('stayTotal (HTL-16)', () => {
  it('sums nights x each room price, in cents', () => {
    // 3 nights: room A $80.00, room B $125.50.
    expect(stayTotal([8000, 12550], 3)).toBe(3 * 8000 + 3 * 12550);
  });

  it('handles a single room and a single night', () => {
    expect(stayTotal([9999], 1)).toBe(9999);
  });

  it('rejects a price that is not a positive whole number of cents', () => {
    expect(() => stayTotal([80.5], 2)).toThrow();
    expect(() => stayTotal([0], 2)).toThrow();
  });

  it('rejects a stay with no nights', () => {
    expect(() => stayTotal([8000], 0)).toThrow();
  });
});
