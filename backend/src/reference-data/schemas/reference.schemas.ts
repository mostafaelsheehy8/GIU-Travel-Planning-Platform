import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/*
 * GEN-12 reference data, seeded from the official datasets. Each record keeps
 * its official identifier (country code, city_id, IATA code, attraction_id) as
 * a unique field, and other records refer to it by that identifier, not by
 * Mongo _id. Agreed with Members 1 and 2 on 2026-11-07.
 */

/** Countries.csv: code, name, currency. */
@Schema({ collection: 'countries', versionKey: false })
export class Country {
  @Prop({ required: true, unique: true })
  code!: string;

  @Prop({ required: true })
  name!: string;

  @Prop({ required: true })
  currency!: string;
}
export const CountrySchema = SchemaFactory.createForClass(Country);

/** The distinct currencies in Countries.csv: the supported-currency list. */
@Schema({ collection: 'currencies', versionKey: false })
export class Currency {
  @Prop({ required: true, unique: true })
  code!: string;
}
export const CurrencySchema = SchemaFactory.createForClass(Currency);

/** Cities.csv: city_id, name, country_code. */
@Schema({ collection: 'cities', versionKey: false })
export class City {
  @Prop({ required: true, unique: true })
  cityId!: string;

  @Prop({ required: true })
  name!: string;

  @Prop({ required: true, index: true })
  countryCode!: string;
}
export const CitySchema = SchemaFactory.createForClass(City);

/** Airports.csv: iata_code, name, city_id, country_code, time_zone (FLT-02). */
@Schema({ collection: 'airports', versionKey: false })
export class Airport {
  @Prop({ required: true, unique: true })
  iataCode!: string;

  @Prop({ required: true })
  name!: string;

  @Prop({ required: true, index: true })
  cityId!: string;

  @Prop({ required: true })
  countryCode!: string;

  /** IANA time zone, used to show flight times in local time (GEN-06). */
  @Prop({ required: true })
  timeZone!: string;
}
export const AirportSchema = SchemaFactory.createForClass(Airport);

/** Attractions.csv: attraction_id, name, city_id (specification section 5.1). */
@Schema({ collection: 'attractions', versionKey: false })
export class Attraction {
  @Prop({ required: true, unique: true })
  attractionId!: string;

  @Prop({ required: true })
  name!: string;

  @Prop({ required: true, index: true })
  cityId!: string;
}
export const AttractionSchema = SchemaFactory.createForClass(Attraction);

export type CountryDocument = HydratedDocument<Country>;
export type CityDocument = HydratedDocument<City>;
export type AirportDocument = HydratedDocument<Airport>;
