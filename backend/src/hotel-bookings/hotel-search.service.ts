import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { ValidationErrorDetail } from '../common/error-response.dto';
import { PAGE_SIZE, pageOffset, toPage } from '../common/pagination';
import { todayInPlatformZone } from '../common/time';
import { PLATFORM_CURRENCY } from '../common/currency';
import {
  HotelSearchPageDto,
  HotelSearchQuery,
  HotelSearchResultDto,
  SearchHotelsDto,
} from './dto/search-hotels.dto';
import {
  CatalogRoom,
  CatalogSearchHotel,
  HOTEL_CATALOG,
  HotelCatalog,
} from './hotel-catalog.port';
import { HotelReviewsService } from './hotel-reviews.service';
import { PLACE_DIRECTORY, PlaceDirectory } from './place-directory';
import { RoomLocksService } from './room-locks.service';
import { coversStay } from './rules/coverage';
import { listNights, stayDateErrors } from './rules/dates';
import { cheapestFreeRoomPrice, qualifies } from './rules/room-selection';

/** City and country names already known, by id and by code. */
interface KnownNames {
  cities: Map<string, string | null>;
  countries: Map<string, string | null>;
}

function validationFailed(details: ValidationErrorDetail[]) {
  return new BadRequestException({
    statusCode: 400,
    message: 'Validation failed',
    error: 'Bad Request',
    details,
  });
}

/**
 * HTL-11, HTL-12: hotel search. Exported for Member 4's
 * `GET /api/hotels/search` and Member 7's ITN-25.
 *
 * A hotel is listed when it is active, in the city or country, and has at
 * least `rooms` rooms free for the whole stay whose largest maximum
 * occupancies together hold `guests`. A room is free when every night is
 * bookable and not blocked, and no night is taken by a Confirmed
 * reservation, an unexpired hold, a block or a maintenance lock.
 */
@Injectable()
export class HotelSearchService {
  constructor(
    @Inject(HOTEL_CATALOG) private readonly catalog: HotelCatalog,
    @Inject(PLACE_DIRECTORY) private readonly places: PlaceDirectory,
    private readonly locks: RoomLocksService,
    private readonly reviews: HotelReviewsService,
  ) {}

  /**
   * Accepts the HTTP DTO or a plain object (Member 7's ITN-25 calls this
   * directly). The defaults and checks are applied here, so both behave the
   * same: rooms 1, sortBy 'price', order 'asc', page 1.
   */
  async search(
    input: HotelSearchQuery,
    now: Date = new Date(),
  ): Promise<HotelSearchPageDto> {
    const query: SearchHotelsDto = {
      ...input,
      rooms: input.rooms ?? 1,
      sortBy: input.sortBy ?? 'price',
      order: input.order ?? 'asc',
      page: input.page ?? 1,
    };
    this.checkQuery(query, now);
    const names = await this.findArea(query);

    const hotels = await this.catalog.findSearchableHotels(
      query.cityId !== undefined
        ? { cityId: query.cityId }
        : { countryCode: query.countryCode },
    );
    const free = await this.freeRoomsByHotel(
      hotels.map((hotel) => hotel.id),
      listNights(query.checkIn, query.checkOut),
      now,
    );
    const ratings = await this.reviews.ratingSummaries(
      hotels.map((hotel) => hotel.id),
    );

    const results = await this.toResults(
      hotels.filter((hotel) =>
        qualifies(free.get(hotel.id) ?? [], query.rooms, query.guests),
      ),
      free,
      ratings,
      names,
    );
    const filtered = results.filter((result) => this.passes(result, query));
    filtered.sort((a, b) => this.compare(a, b, query));

    const page = query.page;
    return toPage(
      filtered.slice(pageOffset(page), pageOffset(page) + PAGE_SIZE),
      filtered.length,
      page,
    );
  }

  /** 400s that need more than the DTO's field rules. */
  private checkQuery(query: SearchHotelsDto, now: Date): void {
    const errors: ValidationErrorDetail[] = [];
    // The DTO checks these over HTTP; repeated for direct callers.
    for (const field of ['guests', 'rooms', 'page'] as const) {
      const value = query[field];
      if (!Number.isInteger(value) || value < 1) {
        errors.push({
          field,
          messages: [`${field} must be a whole number of at least 1`],
        });
      }
    }
    const hasCity = query.cityId !== undefined;
    const hasCountry = query.countryCode !== undefined;
    if (hasCity === hasCountry) {
      errors.push({
        field: 'cityId',
        messages: ['Give either cityId or countryCode, not both'],
      });
    }
    errors.push(
      ...stayDateErrors(
        query.checkIn,
        query.checkOut,
        todayInPlatformZone(now),
      ),
    );
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      errors.push({
        field: 'maxPrice',
        messages: ['maxPrice cannot be below minPrice'],
      });
    }
    if (errors.length > 0) throw validationFailed(errors);
  }

  /**
   * The city or country searched, with its name. An unknown one is a 400
   * (Member 5's decision, like Member 2's unknown airports).
   */
  private async findArea(query: SearchHotelsDto): Promise<KnownNames> {
    const names: KnownNames = { cities: new Map(), countries: new Map() };
    if (query.cityId !== undefined) {
      const city = await this.places.findCity(query.cityId);
      if (!city) {
        throw validationFailed([
          { field: 'cityId', messages: ['cityId is not a known city'] },
        ]);
      }
      names.cities.set(city.cityId, city.name);
      return names;
    }
    const country = await this.places.findCountry(query.countryCode!);
    if (!country) {
      throw validationFailed([
        {
          field: 'countryCode',
          messages: ['countryCode is not a known country'],
        },
      ]);
    }
    names.countries.set(country.code, country.name);
    return names;
  }

  /** Each hotel's rooms free for every night, in two queries in total. */
  private async freeRoomsByHotel(
    hotelIds: string[],
    nights: string[],
    now: Date,
  ): Promise<Map<string, CatalogRoom[]>> {
    if (hotelIds.length === 0) return new Map();
    const bookable = (await this.catalog.findRoomsForHotels(hotelIds)).filter(
      (room) => coversStay(room, nights),
    );
    const taken = await this.locks.findTakenRoomIds(
      bookable.map((room) => new Types.ObjectId(room.id)),
      nights,
      now,
    );
    const byHotel = new Map<string, CatalogRoom[]>();
    for (const room of bookable) {
      if (taken.has(room.id)) continue;
      byHotel.set(room.hotelId, [...(byHotel.get(room.hotelId) ?? []), room]);
    }
    return byHotel;
  }

  /**
   * City and country names: the searched one is already known; the others
   * (other cities in a country search) are looked up once per distinct id.
   * An id missing from the reference data falls back to the id itself.
   */
  private async toResults(
    hotels: CatalogSearchHotel[],
    free: Map<string, CatalogRoom[]>,
    ratings: Map<string, { averageRating: number | null; ratingCount: number }>,
    names: KnownNames,
  ): Promise<HotelSearchResultDto[]> {
    const cityNames = names.cities;
    const countryNames = names.countries;
    for (const hotel of hotels) {
      if (!cityNames.has(hotel.cityId)) {
        cityNames.set(
          hotel.cityId,
          (await this.places.findCity(hotel.cityId))?.name ?? null,
        );
      }
      if (!countryNames.has(hotel.countryCode)) {
        countryNames.set(
          hotel.countryCode,
          (await this.places.findCountry(hotel.countryCode))?.name ?? null,
        );
      }
    }

    return hotels.map((hotel) => {
      const rating = ratings.get(hotel.id);
      return {
        id: hotel.id,
        name: hotel.name,
        starClass: hotel.starClass,
        city: {
          id: hotel.cityId,
          name: cityNames.get(hotel.cityId) ?? hotel.cityId,
        },
        country: {
          code: hotel.countryCode,
          name: countryNames.get(hotel.countryCode) ?? hotel.countryCode,
        },
        averageRating: rating?.averageRating ?? null,
        ratingCount: rating?.ratingCount ?? 0,
        // Every listed hotel has at least one free room (qualifies above).
        cheapestPricePerNight: cheapestFreeRoomPrice(free.get(hotel.id)!)!,
        currency: PLATFORM_CURRENCY,
      };
    });
  }

  /**
   * HTL-12: inclusive price range on the cheapest free room; a minimum rating
   * leaves unrated hotels out.
   */
  private passes(result: HotelSearchResultDto, query: SearchHotelsDto) {
    const price = result.cheapestPricePerNight;
    if (query.minPrice !== undefined && price < query.minPrice) return false;
    if (query.maxPrice !== undefined && price > query.maxPrice) return false;
    if (query.minRating !== undefined) {
      if (result.averageRating === null) return false;
      if (result.averageRating < query.minRating) return false;
    }
    return true;
  }

  /**
   * HTL-12: by price or rating, in `order`. Unrated hotels are always last
   * when sorting by rating (Member 5's decision). Ties: name, then id.
   */
  private compare(
    a: HotelSearchResultDto,
    b: HotelSearchResultDto,
    query: SearchHotelsDto,
  ): number {
    const direction = query.order === 'desc' ? -1 : 1;
    let byValue: number;
    if (query.sortBy === 'rating') {
      if (a.averageRating === null || b.averageRating === null) {
        byValue =
          a.averageRating === b.averageRating
            ? 0
            : a.averageRating === null
              ? 1
              : -1;
        if (byValue !== 0) return byValue;
      } else {
        byValue = (a.averageRating - b.averageRating) * direction;
      }
    } else {
      byValue = (a.cheapestPricePerNight - b.cheapestPricePerNight) * direction;
    }
    return byValue || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  }
}
