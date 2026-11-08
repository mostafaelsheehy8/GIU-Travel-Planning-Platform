import {
  loadReferenceData,
  ReferenceTables,
  toReferenceData,
} from './reference-data.loader';

const valid = (): ReferenceTables => ({
  countries: [
    { code: 'EG', name: 'Egypt', currency: 'EGP' },
    { code: 'FR', name: 'France', currency: 'EUR' },
    { code: 'DE', name: 'Germany', currency: 'EUR' },
  ],
  cities: [
    { city_id: 'cairo', name: 'Cairo', country_code: 'EG' },
    { city_id: 'paris', name: 'Paris', country_code: 'FR' },
  ],
  airports: [
    {
      iata_code: 'CAI',
      name: 'Cairo International Airport',
      city_id: 'cairo',
      country_code: 'EG',
      time_zone: 'Africa/Cairo',
    },
  ],
  attractions: [{ attraction_id: 'att-1', name: 'Giza', city_id: 'cairo' }],
});

describe('Reference data loader (GEN-12)', () => {
  it('loads the official datasets kept in the repository', () => {
    const data = loadReferenceData();
    expect(data.countries).toHaveLength(8);
    expect(data.cities).toHaveLength(8);
    expect(data.airports).toHaveLength(8);
    expect(data.attractions).toHaveLength(8);
    expect(data.currencies).toEqual([
      'AED',
      'EGP',
      'EUR',
      'GBP',
      'JPY',
      'SAR',
      'USD',
    ]);
    expect(data.airports).toContainEqual({
      iataCode: 'CAI',
      name: 'Cairo International Airport',
      cityId: 'cairo',
      countryCode: 'EG',
      timeZone: 'Africa/Cairo',
    });
  });

  it('keeps official identifiers exactly and lists each currency once', () => {
    const data = toReferenceData(valid());
    expect(data.cities.map((c) => c.cityId)).toEqual(['cairo', 'paris']);
    expect(data.currencies).toEqual(['EGP', 'EUR']);
  });

  it('rejects a missing value', () => {
    const tables = valid();
    tables.cities[0].name = '';
    expect(() => toReferenceData(tables)).toThrow(
      'Cities.csv row 2: name is missing',
    );
  });

  it('rejects a duplicate identifier', () => {
    const tables = valid();
    tables.countries.push({ code: 'EG', name: 'Egypt', currency: 'EGP' });
    expect(() => toReferenceData(tables)).toThrow(
      'Countries.csv row 5: duplicate identifier EG',
    );
  });

  it('rejects references to records that do not exist', () => {
    const tables = valid();
    tables.cities.push({ city_id: 'rome', name: 'Rome', country_code: 'IT' });
    tables.airports[0].city_id = 'alexandria';
    tables.attractions[0].city_id = 'luxor';
    expect(() => toReferenceData(tables)).toThrow(
      /unknown country_code IT[\s\S]*unknown city_id alexandria[\s\S]*unknown city_id luxor/,
    );
  });

  it("rejects an airport whose country is not its city's country", () => {
    const tables = valid();
    tables.airports[0].country_code = 'FR';
    expect(() => toReferenceData(tables)).toThrow(
      'country_code FR does not match city cairo (EG)',
    );
  });

  it('rejects a time zone that is not a valid IANA zone', () => {
    const tables = valid();
    tables.airports[0].time_zone = 'UTC+2';
    expect(() => toReferenceData(tables)).toThrow('unknown time zone UTC+2');
  });

  it('reports a missing file by name', () => {
    expect(() => loadReferenceData('/no/such/folder')).toThrow(
      /^Countries\.csv: /,
    );
  });
});
