import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model } from 'mongoose';
import { Airline } from '../flights/schemas/airline.schema';
import { Hotel } from '../hotels/schemas/hotel.schema';
import { ProviderType } from '../users/user.enums';
import {
  ProviderCatalog,
  ProviderListQuery,
  ProviderRow,
} from './integration.ports';

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * ACC-13, ACC-15: every airline or every hotel for the admin, active or not,
 * by name. Read-only over Member 2's and Member 4's collections (their
 * services have no list), so nothing in their modules changes.
 */
@Injectable()
export class ProviderCatalogAdapter implements ProviderCatalog {
  constructor(
    @InjectModel(Airline.name) private readonly airlines: Model<Airline>,
    @InjectModel(Hotel.name) private readonly hotels: Model<Hotel>,
  ) {}

  async list(
    query: ProviderListQuery,
  ): Promise<{ rows: ProviderRow[]; total: number }> {
    const filter: FilterQuery<{ name: string; isActive: boolean }> = {};
    if (query.search) {
      filter.name = { $regex: escapeRegex(query.search), $options: 'i' };
    }
    if (query.active !== undefined) filter.isActive = query.active;
    const skip = (query.page - 1) * query.pageSize;

    if (query.type === ProviderType.AIRLINE) {
      const [docs, total] = await Promise.all([
        this.airlines
          .find(filter, 'name code isActive')
          .sort({ name: 1, _id: 1 })
          .skip(skip)
          .limit(query.pageSize)
          .lean(),
        this.airlines.countDocuments(filter),
      ]);
      return {
        total,
        rows: docs.map((doc) => ({
          type: ProviderType.AIRLINE,
          id: doc._id.toString(),
          name: doc.name,
          isActive: doc.isActive,
          detail: doc.code,
        })),
      };
    }

    const [docs, total] = await Promise.all([
      this.hotels
        .find(filter, 'name cityId countryCode isActive')
        .sort({ name: 1, _id: 1 })
        .skip(skip)
        .limit(query.pageSize)
        .lean(),
      this.hotels.countDocuments(filter),
    ]);
    return {
      total,
      rows: docs.map((doc) => ({
        type: ProviderType.HOTEL,
        id: doc._id.toString(),
        name: doc.name,
        isActive: doc.isActive,
        detail: `${doc.cityId}, ${doc.countryCode}`,
      })),
    };
  }
}
