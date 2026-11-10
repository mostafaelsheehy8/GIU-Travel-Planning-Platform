import { NotImplementedException } from '@nestjs/common';
import {
  ModeratableSource,
  itineraryModerationNotConnected,
  reviewModerationNotConnected,
  toModerationTarget,
} from './moderation.ports';

describe('the default review and itinerary targets', () => {
  it.each([
    ['reviews', reviewModerationNotConnected],
    ['itineraries', itineraryModerationNotConnected],
  ])('fail with 501 for %s', (_name, target) => {
    expect(() => target.isReportable('id')).toThrow(NotImplementedException);
    expect(() => target.hide('id', 'admin')).toThrow(NotImplementedException);
    expect(() => target.delete('id')).toThrow(NotImplementedException);
  });
});

describe('toModerationTarget', () => {
  function source(overrides: Partial<ModeratableSource> = {}) {
    return {
      exists: jest.fn(async () => true),
      hide: jest.fn(async () => 'changed' as const),
      delete: jest.fn(async () => true),
      ...overrides,
    } satisfies ModeratableSource;
  }

  it('uses isPublic to decide what can be reported when it exists', async () => {
    const withPublic = source({ isPublic: jest.fn(async () => false) });
    const target = toModerationTarget(withPublic);
    expect(await target.isReportable('i1')).toBe(false);
    expect(withPublic.isPublic).toHaveBeenCalledWith('i1');
    expect(withPublic.exists).not.toHaveBeenCalled();
  });

  it('falls back to exists when there is no isPublic', async () => {
    const plain = source();
    expect(await toModerationTarget(plain).isReportable('r1')).toBe(true);
    expect(plain.exists).toHaveBeenCalledWith('r1');
  });

  it('passes hide and delete through without the actor', async () => {
    const plain = source();
    const target = toModerationTarget(plain);
    expect(await target.hide('r1', 'admin1')).toBe('changed');
    expect(plain.hide).toHaveBeenCalledWith('r1');
    expect(await target.delete('r1')).toBe(true);
    expect(plain.delete).toHaveBeenCalledWith('r1');
  });
});
