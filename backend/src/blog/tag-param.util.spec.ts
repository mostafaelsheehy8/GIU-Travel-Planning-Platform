import { normalizeTagParam } from './tag-param.util';

describe('normalizeTagParam', () => {
  it('trims and lower-cases', () => {
    expect(normalizeTagParam('  Cairo ')).toBe('cairo');
  });

  it('gives undefined for blank input', () => {
    expect(normalizeTagParam('')).toBeUndefined();
    expect(normalizeTagParam('   ')).toBeUndefined();
  });
});
