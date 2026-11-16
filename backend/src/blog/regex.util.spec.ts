import { escapeRegex } from './regex.util';

describe('escapeRegex', () => {
  it('leaves ordinary text unchanged', () => {
    expect(escapeRegex('cairo food 2026')).toBe('cairo food 2026');
  });

  it('escapes every regular expression character', () => {
    expect(escapeRegex('.*+?^${}()|[]\\')).toBe(
      '\\.\\*\\+\\?\\^\\$\\{\\}\\(\\)\\|\\[\\]\\\\',
    );
  });

  it('makes the text match itself literally', () => {
    const pattern = new RegExp(escapeRegex('C++ (guide)'), 'i');
    expect(pattern.test('My c++ (GUIDE) to Cairo')).toBe(true);
    expect(pattern.test('Cxx guide')).toBe(false);
  });

  it('does not let ".*" match everything', () => {
    expect(new RegExp(escapeRegex('.*')).test('anything')).toBe(false);
  });
});
