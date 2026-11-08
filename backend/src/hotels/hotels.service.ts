import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { ProviderActiveResult } from '../integration/integration.ports';
import { CreateHotelDto } from './dto/hotel.dto';
import { CITY_LOOKUP, CityLookup } from './hotels.ports';
import { Hotel, HotelDocument } from './schemas/hotel.schema';

@Injectable()
export class HotelsService {
  constructor(
    @InjectModel(Hotel.name) private readonly hotels: Model<Hotel>,
    @Inject(CITY_LOOKUP) private readonly cities: CityLookup,
  ) {}

  /** HTL-01: an admin creates a hotel. The country comes from the city. */
  async create(dto: CreateHotelDto): Promise<HotelDocument> {
    const city = await this.cities.findCity(dto.cityId);
    if (!city) {
      // Same shape as other validation errors, so clients can show it inline (GEN-02).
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
    return this.hotels.create({
      ...dto,
      cityId: city.cityId,
      countryCode: city.countryCode,
    });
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
}
