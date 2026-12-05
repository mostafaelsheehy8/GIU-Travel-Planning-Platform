import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { Page, PAGE_SIZE, pageOffset, toPage } from '../common/pagination';
import { HotelsService } from '../hotels/hotels.service';
import { HotelDocument } from '../hotels/schemas/hotel.schema';
import { FavouriteDto, FavouriteHotelDto } from './dto/favourite.dto';
import {
  FAVOURITE_ITINERARIES,
  FavouriteItineraries,
} from './favourites.ports';
import { Favourite, FavouriteType } from './schemas/favourite.schema';

const DUPLICATE_KEY = 11000;

/**
 * BON-02: a registered user's saved hotels and public itineraries. Hotels
 * come from Member 4's HotelsService, itineraries from Member 7 through
 * FAVOURITE_ITINERARIES.
 */
@Injectable()
export class FavouritesService {
  constructor(
    @InjectModel(Favourite.name) private readonly favourites: Model<Favourite>,
    private readonly hotels: HotelsService,
    @Inject(FAVOURITE_ITINERARIES)
    private readonly itineraries: FavouriteItineraries,
  ) {}

  /**
   * Saves a hotel that is active (shown in search, HTL-11) or an itinerary
   * that is public (ITN-21); 404 otherwise, so a private itinerary is never
   * revealed. Saving it again changes nothing.
   */
  async save(
    user: AuthenticatedUser,
    type: FavouriteType,
    id: string,
  ): Promise<void> {
    await this.assertCanSave(type, id);
    const key = { userId: user.id, type, targetId: id };
    try {
      await this.favourites.updateOne(
        key,
        { $setOnInsert: key },
        { upsert: true },
      );
    } catch (error) {
      // The same save at the same time: the other one stored it.
      if ((error as { code?: number }).code !== DUPLICATE_KEY) throw error;
    }
  }

  /**
   * Whether the user saved this item, for the save button on a hotel or
   * itinerary page. Reveals nothing about the item itself: an unknown or
   * hidden item is simply not saved, or saved and no longer available.
   */
  async isSaved(
    user: AuthenticatedUser,
    type: FavouriteType,
    id: string,
  ): Promise<boolean> {
    const found = await this.favourites.exists({
      userId: user.id,
      type,
      targetId: id,
    });
    return found !== null;
  }

  /** Removing something that is not saved changes nothing. */
  async remove(
    user: AuthenticatedUser,
    type: FavouriteType,
    id: string,
  ): Promise<void> {
    await this.favourites.deleteOne({ userId: user.id, type, targetId: id });
  }

  /** The user's favourites, newest first, 10 per page. */
  async list(
    user: AuthenticatedUser,
    type: FavouriteType | undefined,
    page: number,
  ): Promise<Page<FavouriteDto>> {
    const filter: FilterQuery<Favourite> = {
      userId: user.id,
      ...(type !== undefined && { type }),
    };
    const [rows, total] = await Promise.all([
      this.favourites
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE)
        .lean(),
      this.favourites.countDocuments(filter),
    ]);

    const idsOf = (t: FavouriteType) =>
      rows.filter((row) => row.type === t).map((row) => String(row.targetId));
    const hotelIds = idsOf(FavouriteType.HOTELS);
    const itineraryIds = idsOf(FavouriteType.ITINERARIES);

    const [hotels, itineraries] = await Promise.all([
      Promise.all(hotelIds.map((id) => this.hotels.findById(id))),
      itineraryIds.length > 0
        ? this.itineraries.findPublicSummaries(itineraryIds)
        : [],
    ]);
    const activeHotels = new Map(
      hotels
        .filter((hotel): hotel is HotelDocument => hotel?.isActive === true)
        .map((hotel) => [hotel.id as string, toFavouriteHotel(hotel)]),
    );
    const publicItineraries = new Map(
      itineraries.map((summary) => [summary.id, summary]),
    );

    const data = rows.map((row): FavouriteDto => {
      const id = String(row.targetId);
      const base = { type: row.type, id, savedAt: row.createdAt };
      if (row.type === FavouriteType.HOTELS) {
        const hotel = activeHotels.get(id);
        return hotel
          ? { ...base, available: true, hotel }
          : { ...base, available: false };
      }
      const itinerary = publicItineraries.get(id);
      return itinerary
        ? { ...base, available: true, itinerary }
        : { ...base, available: false };
    });
    return toPage(data, total, page);
  }

  private async assertCanSave(type: FavouriteType, id: string): Promise<void> {
    if (type === FavouriteType.HOTELS) {
      const hotel = await this.hotels.findById(id);
      if (!hotel?.isActive) throw new NotFoundException('Hotel not found');
      return;
    }
    if (!(await this.itineraries.isPublic(id))) {
      throw new NotFoundException('Itinerary not found');
    }
  }
}

function toFavouriteHotel(hotel: HotelDocument): FavouriteHotelDto {
  return {
    id: hotel.id as string,
    name: hotel.name,
    cityId: hotel.cityId,
    countryCode: hotel.countryCode,
    starClass: hotel.starClass,
    photoUrl: hotel.photos[0]?.url ?? null,
  };
}
