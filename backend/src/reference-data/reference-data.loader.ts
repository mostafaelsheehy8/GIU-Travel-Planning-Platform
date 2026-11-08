import { readFileSync } from 'fs';
import { join } from 'path';
import { parseCsv } from './csv';
import {
  Airport,
  Attraction,
  City,
  Country,
} from './schemas/reference.schemas';

export interface ReferenceData {
  countries: Country[];
  currencies: string[];
  cities: City[];
  airports: Airport[];
  attractions: Attraction[];
}

export type ReferenceTables = Record<
  'countries' | 'cities' | 'airports' | 'attractions',
  Record<string, string>[]
>;

/** The official datasets kept in the repository (GEN-12, specification 5.1). */
export const DEFAULT_DATA_DIR = join(__dirname, 'data');

const FILES = {
  countries: 'Countries.csv',
  cities: 'Cities.csv',
  airports: 'Airports.csv',
  attractions: 'Attractions.csv',
} as const;

const COLUMNS = {
  countries: ['code', 'name', 'currency'],
  cities: ['city_id', 'name', 'country_code'],
  airports: ['iata_code', 'name', 'city_id', 'country_code', 'time_zone'],
  attractions: ['attraction_id', 'name', 'city_id'],
} as const;

/** Reads and checks the four CSV files. Throws, listing every problem found. */
export function loadReferenceData(dir = DEFAULT_DATA_DIR): ReferenceData {
  const tables = {} as ReferenceTables;
  for (const [key, file] of Object.entries(FILES)) {
    const name = key as keyof ReferenceTables;
    try {
      tables[name] = parseCsv(readFileSync(join(dir, file), 'utf8'));
    } catch (error) {
      throw new Error(`${file}: ${(error as Error).message}`);
    }
  }
  return toReferenceData(tables);
}

/**
 * Maps the CSV rows to records and checks that the datasets agree with each
 * other. Nothing is seeded if any check fails, so the database never holds half
 * a dataset or a reference to a record that does not exist.
 */
export function toReferenceData(tables: ReferenceTables): ReferenceData {
  const problems: string[] = [];
  const problem = (file: string, row: number, message: string) =>
    problems.push(`${file} row ${row}: ${message}`);

  for (const [key, columns] of Object.entries(COLUMNS)) {
    const name = key as keyof ReferenceTables;
    tables[name].forEach((row, i) => {
      for (const column of columns) {
        if (!row[column]) problem(FILES[name], i + 2, `${column} is missing`);
      }
    });
  }
  if (problems.length > 0) throw new Error(report(problems));

  const countries = tables.countries.map((r) => ({
    code: r.code,
    name: r.name,
    currency: r.currency,
  }));
  const cities = tables.cities.map((r) => ({
    cityId: r.city_id,
    name: r.name,
    countryCode: r.country_code,
  }));
  const airports = tables.airports.map((r) => ({
    iataCode: r.iata_code,
    name: r.name,
    cityId: r.city_id,
    countryCode: r.country_code,
    timeZone: r.time_zone,
  }));
  const attractions = tables.attractions.map((r) => ({
    attractionId: r.attraction_id,
    name: r.name,
    cityId: r.city_id,
  }));

  checkUnique(FILES.countries, countries, (c) => c.code, problem);
  checkUnique(FILES.cities, cities, (c) => c.cityId, problem);
  checkUnique(FILES.airports, airports, (a) => a.iataCode, problem);
  checkUnique(FILES.attractions, attractions, (a) => a.attractionId, problem);

  const countryCodes = new Set(countries.map((c) => c.code));
  const cityCountry = new Map(cities.map((c) => [c.cityId, c.countryCode]));

  cities.forEach((city, i) => {
    if (!countryCodes.has(city.countryCode)) {
      problem(FILES.cities, i + 2, `unknown country_code ${city.countryCode}`);
    }
  });
  airports.forEach((airport, i) => {
    const row = i + 2;
    const country = cityCountry.get(airport.cityId);
    if (country === undefined) {
      problem(FILES.airports, row, `unknown city_id ${airport.cityId}`);
    } else if (country !== airport.countryCode) {
      problem(
        FILES.airports,
        row,
        `country_code ${airport.countryCode} does not match city ${airport.cityId} (${country})`,
      );
    }
    if (!isTimeZone(airport.timeZone)) {
      problem(FILES.airports, row, `unknown time zone ${airport.timeZone}`);
    }
  });
  attractions.forEach((attraction, i) => {
    if (!cityCountry.has(attraction.cityId)) {
      problem(FILES.attractions, i + 2, `unknown city_id ${attraction.cityId}`);
    }
  });

  if (problems.length > 0) throw new Error(report(problems));

  const currencies = [...new Set(countries.map((c) => c.currency))].sort();
  return { countries, currencies, cities, airports, attractions };
}

function checkUnique<T>(
  file: string,
  records: T[],
  id: (record: T) => string,
  problem: (file: string, row: number, message: string) => void,
): void {
  const seen = new Set<string>();
  records.forEach((record, i) => {
    const value = id(record);
    if (seen.has(value)) problem(file, i + 2, `duplicate identifier ${value}`);
    seen.add(value);
  });
}

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function report(problems: string[]): string {
  return `Reference data is invalid; nothing was seeded:\n- ${problems.join('\n- ')}`;
}
