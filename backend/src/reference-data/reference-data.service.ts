import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model } from 'mongoose';
import { Page, pageOffset, PAGE_SIZE, toPage } from '../common/pagination';
import { ReferenceData } from './reference-data.loader';
import {
  Airport,
  Attraction,
  City,
  Country,
  Currency,
} from './schemas/reference.schemas';

/** An airport with its city and country names, as FLT-02 lists them. */
export interface AirportView {
  iataCode: string;
  name: string;
  timeZone: string;
  city: { id: string; name: string };
  country: { code: string; name: string };
}

/** A city from Cities.csv, by its official city_id. */
export interface CityView {
  cityId: string;
  name: string;
  countryCode: string;
}

/** A country from Countries.csv, by its official code. */
export interface CountryView {
  code: string;
  name: string;
  currency: string;
}

/** A supported currency (ISO 4217 code), from Countries.csv. */
export interface CurrencyView {
  code: string;
}

export interface SeedSummary {
  collection: string;
  total: number;
  added: number;
  updated: number;
}

/**
 * Read access to the GEN-12 reference data for other modules, and the seed.
 * Member 2 uses findByIata and listAirports (agreed 2026-11-07); Member 4
 * uses findCity for hotel cities (HTL-01); Member 5 uses findCity and
 * findCountry for hotel search (HTL-11); Member 7 uses findCity,
 * findCountry, findAirportsByCity, listCities and listCountries (ITN-01,
 * ITN-05, ITN-21, ITN-26).
 */
@Injectable()
export class ReferenceDataService {
  constructor(
    @InjectModel(Country.name) private readonly countries: Model<Country>,
    @InjectModel(Currency.name) private readonly currencies: Model<Currency>,
    @InjectModel(City.name) private readonly cities: Model<City>,
    @InjectModel(Airport.name) private readonly airports: Model<Airport>,
    @InjectModel(Attraction.name)
    private readonly attractions: Model<Attraction>,
  ) {}

  /** The airport with this IATA code (as written in Airports.csv, e.g. "CAI"), or null. */
  async findByIata(code: string): Promise<AirportView | null> {
    const airport = await this.airports.findOne({ iataCode: code }).lean();
    if (!airport) return null;
    const [view] = await this.toViews([airport]);
    return view;
  }

  /**
   * One page of airports, sorted by IATA code. `q` matches the IATA code, the
   * airport name or the city name, ignoring case.
   */
  async listAirports(query: {
    q?: string;
    page: number;
  }): Promise<Page<AirportView>> {
    const filter = await this.airportFilter(query.q?.trim());
    const [rows, total] = await Promise.all([
      this.airports
        .find(filter)
        .sort({ iataCode: 1 })
        .skip(pageOffset(query.page))
        .limit(PAGE_SIZE)
        .lean(),
      this.airports.countDocuments(filter),
    ]);
    return toPage(await this.toViews(rows), total, query.page);
  }

  /**
   * The city with this official city_id, written exactly as in Cities.csv
   * (e.g. "cairo"), or null if it is not in the list.
   */
  async findCity(cityId: string): Promise<CityView | null> {
    if (typeof cityId !== 'string') return null;
    const city = await this.cities.findOne({ cityId }).lean();
    if (!city) return null;
    return {
      cityId: city.cityId,
      name: city.name,
      countryCode: city.countryCode,
    };
  }

  /**
   * The country with this official code, as in Countries.csv (e.g. "EG"),
   * or null if it is not in the list.
   */
  async findCountry(code: string): Promise<CountryView | null> {
    if (typeof code !== 'string') return null;
    const country = await this.countries.findOne({ code }).lean();
    if (!country) return null;
    return {
      code: country.code,
      name: country.name,
      currency: country.currency,
    };
  }

  /** Every airport in a city (official city_id), sorted by IATA code. */
  async findAirportsByCity(cityId: string): Promise<AirportView[]> {
    if (typeof cityId !== 'string') return [];
    const airports = await this.airports
      .find({ cityId })
      .sort({ iataCode: 1 })
      .lean();
    return this.toViews(airports);
  }

  /**
   * Every city in Cities.csv, sorted by name; with `countryCode`, only that
   * country's cities (an unknown code gives an empty list).
   */
  async listCities(countryCode?: string): Promise<CityView[]> {
    const filter = countryCode ? { countryCode } : {};
    const cities = await this.cities.find(filter).sort({ name: 1 }).lean();
    return cities.map((city) => ({
      cityId: city.cityId,
      name: city.name,
      countryCode: city.countryCode,
    }));
  }

  /** Every country in Countries.csv, sorted by name. */
  async listCountries(): Promise<CountryView[]> {
    const countries = await this.countries.find().sort({ name: 1 }).lean();
    return countries.map((country) => ({
      code: country.code,
      name: country.name,
      currency: country.currency,
    }));
  }

  /** GEN-12: the supported currencies (distinct in Countries.csv), sorted by code. */
  async listCurrencies(): Promise<CurrencyView[]> {
    const currencies = await this.currencies.find().sort({ code: 1 }).lean();
    return currencies.map((currency) => ({ code: currency.code }));
  }

  /** ACC-09, ITN-18: whether a currency code is in the supported list. */
  async isSupportedCurrency(code: string): Promise<boolean> {
    return (await this.currencies.exists({ code })) !== null;
  }

  /**
   * GEN-12: writes the reference data, matched on each official identifier.
   * Running it again adds nothing new and only updates changed names.
   */
  async seed(data: ReferenceData): Promise<SeedSummary[]> {
    return [
      await upsert(this.countries, 'countries', 'code', data.countries),
      await upsert(
        this.currencies,
        'currencies',
        'code',
        data.currencies.map((code) => ({ code })),
      ),
      await upsert(this.cities, 'cities', 'cityId', data.cities),
      await upsert(this.airports, 'airports', 'iataCode', data.airports),
      await upsert(
        this.attractions,
        'attractions',
        'attractionId',
        data.attractions,
      ),
    ];
  }

  private async airportFilter(q?: string): Promise<FilterQuery<Airport>> {
    if (!q) return {};
    const pattern = new RegExp(escapeRegExp(q), 'i');
    const cityIds = await this.cities
      .find({ name: pattern }, { cityId: 1 })
      .lean()
      .then((cities) => cities.map((city) => city.cityId));
    return {
      $or: [
        { iataCode: pattern },
        { name: pattern },
        { cityId: { $in: cityIds } },
      ],
    };
  }

  private async toViews(airports: Airport[]): Promise<AirportView[]> {
    const [cities, countries] = await Promise.all([
      this.cities
        .find({ cityId: { $in: airports.map((a) => a.cityId) } })
        .lean(),
      this.countries
        .find({ code: { $in: airports.map((a) => a.countryCode) } })
        .lean(),
    ]);
    const cityName = new Map(cities.map((c) => [c.cityId, c.name]));
    const countryName = new Map(countries.map((c) => [c.code, c.name]));
    return airports.map((airport) => ({
      iataCode: airport.iataCode,
      name: airport.name,
      timeZone: airport.timeZone,
      city: { id: airport.cityId, name: cityName.get(airport.cityId) ?? '' },
      country: {
        code: airport.countryCode,
        name: countryName.get(airport.countryCode) ?? '',
      },
    }));
  }
}

async function upsert<T extends object>(
  model: Model<T>,
  collection: string,
  key: keyof T & string,
  records: T[],
): Promise<SeedSummary> {
  if (records.length === 0) {
    return { collection, total: 0, added: 0, updated: 0 };
  }
  const operations = records.map((record) => ({
    updateOne: {
      filter: { [key]: record[key] },
      update: { $set: record },
      upsert: true,
    },
  })) as unknown as Parameters<Model<T>['bulkWrite']>[0];
  const result = await model.bulkWrite(operations);
  return {
    collection,
    total: records.length,
    added: result.upsertedCount,
    updated: result.modifiedCount,
  };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
