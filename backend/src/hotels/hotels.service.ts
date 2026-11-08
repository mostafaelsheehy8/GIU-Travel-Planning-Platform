import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { assertProviderModeratorOrThrow } from '../auth/ownership';
import { ProviderActiveResult } from '../integration/integration.ports';
import { ProviderType } from '../users/user.enums';
import {
  CreateHotelDto,
  HotelPolicyDto,
  UpdateHotelDto,
} from './dto/hotel.dto';
import { CITY_LOOKUP, CityLookup, CityRef } from './hotels.ports';
import { Hotel, HotelDocument, HotelPolicy } from './schemas/hotel.schema';

@Injectable()
export class HotelsService {
  constructor(
    @InjectModel(Hotel.name) private readonly hotels: Model<Hotel>,
    @Inject(CITY_LOOKUP) private readonly cities: CityLookup,
  ) {}

  /** HTL-01: an admin creates a hotel. The country comes from the city. */
  async create(dto: CreateHotelDto): Promise<HotelDocument> {
    const city = await this.requireCity(dto.cityId);
    return this.hotels.create({
      ...dto,
      cityId: city.cityId,
      countryCode: city.countryCode,
    });
  }

  /**
   * HTL-01: the hotel's own moderator edits its profile. A deactivated hotel
   * can still be edited (team decision, as for airlines).
   */
  async update(
    user: AuthenticatedUser,
    hotelId: string,
    dto: UpdateHotelDto,
  ): Promise<HotelDocument> {
    await this.findOwnedOrThrow(user, hotelId);

    const changes: Partial<Hotel> = { ...dto };
    if (dto.cityId !== undefined) {
      const city = await this.requireCity(dto.cityId);
      changes.cityId = city.cityId;
      changes.countryCode = city.countryCode;
    }
    return this.saveOrThrow(hotelId, changes);
  }

  /** HTL-09, HTL-10: replaces the whole policy. Existing reservations keep their own copy (Member 5). */
  async setPolicy(
    user: AuthenticatedUser,
    hotelId: string,
    dto: HotelPolicyDto,
  ): Promise<HotelPolicy> {
    await this.findOwnedOrThrow(user, hotelId);

    const policy: HotelPolicy = {
      checkInTime: dto.checkInTime,
      checkOutTime: dto.checkOutTime,
      cancellationTiers: dto.cancellationTiers.map((tier) => ({
        daysBefore: tier.daysBefore,
        refundPercent: tier.refundPercent,
      })),
    };
    return (await this.saveOrThrow(hotelId, { policy })).policy;
  }

  /**
   * Loads a hotel the caller moderates: 404 if it does not exist, 403 if it
   * is not the moderator's assigned hotel. Used by every moderator route.
   */
  async findOwnedOrThrow(
    user: AuthenticatedUser,
    hotelId: string,
  ): Promise<HotelDocument> {
    const hotel = await this.findById(hotelId);
    if (!hotel) throw new NotFoundException('Hotel not found');
    assertProviderModeratorOrThrow(user, ProviderType.HOTEL, hotel.id);
    return hotel;
  }

  /**
   * ACC-13, ACC-15 (Member 1) and HTL-02 (Member 5): the hotel including
   * isActive, or null if there is none. A malformed id is also null.
   */
  async findById(id: string): Promise<HotelDocument | null> {
    if (!isValidObjectId(id)) return null;
    return this.hotels.findById(id);
  }

  /**
   * ACC-15. The filter only matches when the flag differs, so a single update
   * tells 'changed' apart; modifiedCount alone cannot, because timestamps
   * rewrite updatedAt. Same approach as AirlinesService.setActive.
   */
  async setActive(
    id: string,
    isActive: boolean,
  ): Promise<ProviderActiveResult> {
    if (!isValidObjectId(id)) return 'not_found';

    const { matchedCount } = await this.hotels.updateOne(
      { _id: id, isActive: { $ne: isActive } },
      { $set: { isActive } },
    );
    if (matchedCount > 0) return 'changed';

    return (await this.hotels.exists({ _id: id })) ? 'unchanged' : 'not_found';
  }

  /** One atomic update with schema validation; 404 if the hotel was deleted meanwhile. */
  private async saveOrThrow(
    hotelId: string,
    changes: Partial<Hotel>,
  ): Promise<HotelDocument> {
    const updated = await this.hotels.findByIdAndUpdate(
      hotelId,
      { $set: changes },
      { new: true, runValidators: true },
    );
    if (!updated) throw new NotFoundException('Hotel not found');
    return updated;
  }

  /** The city from the reference data, or a field-level 400 (GEN-02). */
  private async requireCity(cityId: string): Promise<CityRef> {
    const city = await this.cities.findCity(cityId);
    if (city) return city;
    throw new BadRequestException({
      statusCode: 400,
      message: 'Validation failed',
      error: 'Bad Request',
      details: [
        {
          field: 'cityId',
          messages: ['cityId must be a city from the reference data'],
        },
      ],
    });
  }
}
