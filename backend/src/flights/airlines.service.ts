import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { ProviderActiveResult } from '../integration/integration.ports';
import { Airline, AirlineDocument } from './schemas/airline.schema';

@Injectable()
export class AirlinesService {
  constructor(
    @InjectModel(Airline.name) private readonly airlines: Model<Airline>,
  ) {}

  /** ACC-13, ACC-15: the airline including isActive, or null if there is none. */
  async findById(id: string): Promise<AirlineDocument | null> {
    if (!isValidObjectId(id)) return null;
    return this.airlines.findById(id);
  }

  /**
   * ACC-15. The filter only matches when the flag differs. modifiedCount alone
   * cannot tell 'unchanged', because timestamps rewrite updatedAt on every update.
   */
  async setActive(
    id: string,
    isActive: boolean,
  ): Promise<ProviderActiveResult> {
    if (!isValidObjectId(id)) return 'not_found';

    const { matchedCount } = await this.airlines.updateOne(
      { _id: id, isActive: { $ne: isActive } },
      { $set: { isActive } },
    );
    if (matchedCount > 0) return 'changed';

    return (await this.airlines.exists({ _id: id }))
      ? 'unchanged'
      : 'not_found';
  }
}
