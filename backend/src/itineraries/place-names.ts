import { CityRef, CountryRef } from './itineraries.ports';

/** A country as shown to readers: its official code and its name. */
export interface CountryName {
  code: string;
  name: string;
}

/** A city as shown to readers: its official id and its name. */
export interface CityName {
  cityId: string;
  name: string;
}

/**
 * ITN-21: the names of the reference countries and cities. Itineraries store
 * only the official codes and ids (GEN-12); this gives readers the names, and
 * finds the codes and ids whose name contains a search keyword.
 */
export class PlaceNames {
  private readonly countries: Map<string, string>;
  private readonly cities: Map<string, string>;

  constructor(countries: CountryRef[], cities: CityRef[]) {
    this.countries = new Map(countries.map((c) => [c.code, c.name]));
    this.cities = new Map(cities.map((c) => [c.cityId, c.name]));
  }

  /** The countries in the order given. An unknown code keeps its code as name. */
  countriesOf(codes: string[]): CountryName[] {
    return codes.map((code) => ({
      code,
      name: this.countries.get(code) ?? code,
    }));
  }

  /**
   * The different cities of the days, each once, in the order first visited.
   * An unknown id keeps its id as name.
   */
  citiesOfDays(days: { cityId: string }[]): CityName[] {
    const ids = [...new Set(days.map((day) => day.cityId))];
    return ids.map((cityId) => ({
      cityId,
      name: this.cities.get(cityId) ?? cityId,
    }));
  }

  /** Codes of the countries whose name contains the keyword, ignoring case. */
  countryCodesMatching(keyword: string): string[] {
    return matching(this.countries, keyword);
  }

  /** Ids of the cities whose name contains the keyword, ignoring case. */
  cityIdsMatching(keyword: string): string[] {
    return matching(this.cities, keyword);
  }
}

function matching(names: Map<string, string>, keyword: string): string[] {
  const needle = keyword.trim().toLowerCase();
  if (needle === '') return [];
  return [...names]
    .filter(([, name]) => name.toLowerCase().includes(needle))
    .map(([key]) => key);
}

/** Escapes a keyword so it is matched as plain text inside a regular expression. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
