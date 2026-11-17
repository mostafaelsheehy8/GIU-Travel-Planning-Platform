import { normalizeTags, normalizeTagsInput } from './tags.util';

describe('normalizeTags', () => {
  it('trims and lower-cases', () => {
    expect(normalizeTags(['  Cairo ', 'FOOD'])).toEqual(['cairo', 'food']);
  });

  it('drops empty tags', () => {
    expect(normalizeTags(['a', '', '   ', 'b'])).toEqual(['a', 'b']);
  });

  it('removes duplicates, keeping the first position', () => {
    expect(normalizeTags(['Cairo', 'food', ' cairo ', 'CAIRO'])).toEqual([
      'cairo',
      'food',
    ]);
  });

  it('does not limit the count; the DTO validators do that', () => {
    const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    expect(normalizeTags(seven)).toEqual(seven);
  });

  it('returns an empty list for no tags', () => {
    expect(normalizeTags([])).toEqual([]);
  });
});

describe('normalizeTagsInput', () => {
  it('normalises an array of strings', () => {
    expect(normalizeTagsInput([' A ', 'a'])).toEqual(['a']);
  });

  it('leaves non-arrays for the validators to reject', () => {
    expect(normalizeTagsInput('food')).toBe('food');
    expect(normalizeTagsInput(undefined)).toBeUndefined();
    expect(normalizeTagsInput(null)).toBeNull();
  });

  it('leaves arrays with non-string items untouched', () => {
    const input = ['a', 5];
    expect(normalizeTagsInput(input)).toBe(input);
  });
});
