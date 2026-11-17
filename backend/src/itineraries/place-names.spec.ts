import { escapeRegExp, PlaceNames } from './place-names';

const names = new PlaceNames(
  [
    { code: 'EG', name: 'Egypt' },
    { code: 'AE', name: 'United Arab Emirates' },
    { code: 'GB', name: 'United Kingdom' },
  ],
  [
    { cityId: 'cairo', name: 'Cairo', countryCode: 'EG' },
    { cityId: 'dubai', name: 'Dubai', countryCode: 'AE' },
    { cityId: 'new_york', name: 'New York', countryCode: 'US' },
  ],
);

describe('PlaceNames (ITN-21)', () => {
  describe('countriesOf', () => {
    it('gives each code its name, in the order given', () => {
      expect(names.countriesOf(['AE', 'EG'])).toEqual([
        { code: 'AE', name: 'United Arab Emirates' },
        { code: 'EG', name: 'Egypt' },
      ]);
    });

    it('keeps an unknown code as its own name', () => {
      expect(names.countriesOf(['XX'])).toEqual([{ code: 'XX', name: 'XX' }]);
    });
  });

  describe('citiesOfDays', () => {
    it('lists each city once, in the order first visited', () => {
      const days = ['cairo', 'cairo', 'dubai', 'cairo'].map((cityId) => ({
        cityId,
      }));
      expect(names.citiesOfDays(days)).toEqual([
        { cityId: 'cairo', name: 'Cairo' },
        { cityId: 'dubai', name: 'Dubai' },
      ]);
    });

    it('is empty for no days, and keeps an unknown id as its own name', () => {
      expect(names.citiesOfDays([])).toEqual([]);
      expect(names.citiesOfDays([{ cityId: 'atlantis' }])).toEqual([
        { cityId: 'atlantis', name: 'atlantis' },
      ]);
    });
  });

  describe('matching a keyword', () => {
    it('finds names that contain it anywhere, ignoring case', () => {
      expect(names.countryCodesMatching('united')).toEqual(['AE', 'GB']);
      expect(names.countryCodesMatching('GYP')).toEqual(['EG']);
      expect(names.cityIdsMatching('cai')).toEqual(['cairo']);
      expect(names.cityIdsMatching('york')).toEqual(['new_york']);
    });

    it('matches the name, not the code or the id', () => {
      // "GB" is not in "United Kingdom", and "new_york" is not in "New York".
      expect(names.countryCodesMatching('GB')).toEqual([]);
      expect(names.cityIdsMatching('new_york')).toEqual([]);
      // "EG" is found, but only because "Egypt" itself contains "eg".
      expect(names.countryCodesMatching('EG')).toEqual(['EG']);
    });

    it('finds nothing for an empty keyword or one that matches no name', () => {
      expect(names.countryCodesMatching('   ')).toEqual([]);
      expect(names.cityIdsMatching('atlantis')).toEqual([]);
    });
  });

  describe('escapeRegExp', () => {
    it('makes special characters match as plain text', () => {
      const pattern = new RegExp(escapeRegExp('5* (Egypt)?'), 'i');
      expect(pattern.test('My 5* (egypt)? trip')).toBe(true);
      expect(pattern.test('My 5 Egypt trip')).toBe(false);
    });
  });
});
