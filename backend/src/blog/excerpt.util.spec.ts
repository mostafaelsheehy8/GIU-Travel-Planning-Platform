import { makeExcerpt } from './excerpt.util';

describe('makeExcerpt', () => {
  it('returns short text unchanged', () => {
    expect(makeExcerpt('A short post')).toBe('A short post');
  });

  it('collapses whitespace and newlines', () => {
    expect(makeExcerpt('  one\n\ntwo   three ')).toBe('one two three');
  });

  it('keeps text of exactly the maximum length', () => {
    const text = 'x'.repeat(150);
    expect(makeExcerpt(text)).toBe(text);
  });

  it('cuts longer text to at most 150 characters ending with an ellipsis', () => {
    const result = makeExcerpt('x'.repeat(151));
    expect(Array.from(result)).toHaveLength(150);
    expect(result.endsWith('…')).toBe(true);
  });

  it('does not leave a space before the ellipsis', () => {
    expect(makeExcerpt('aaa bbb', 5)).toBe('aaa…');
  });

  it('counts emoji as one character and never splits them', () => {
    const result = makeExcerpt('😀'.repeat(200));
    const chars = Array.from(result);
    expect(chars).toHaveLength(150);
    expect(chars.slice(0, -1).every((c) => c === '😀')).toBe(true);
  });

  it('handles Arabic text', () => {
    const result = makeExcerpt('مرحبا '.repeat(60), 20);
    expect(Array.from(result).length).toBeLessThanOrEqual(20);
    expect(result.endsWith('…')).toBe(true);
  });

  it('returns an empty string when the limit is zero', () => {
    expect(makeExcerpt('abc', 0)).toBe('');
  });
});
