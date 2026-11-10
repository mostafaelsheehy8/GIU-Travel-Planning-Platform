import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import {
  CURRENCY_CATALOG,
  CurrencyCatalog,
} from '../integration/integration.ports';
import { ActivityView, toActivityView } from './activity.views';
import { CreateActivityDto, UpdateActivityDto } from './dto/activity.dto';
import { MoneyDto } from './dto/money.dto';
import { ItinerariesService } from './itineraries.service';
import { fieldError } from './itinerary-errors';
import { Activity } from './schemas/activity.schema';

/**
 * ITN-10: activities of an itinerary day. Only the itinerary's owner may add,
 * edit or delete them; ItinerariesService makes that check. Every change also
 * counts as an update of the itinerary (ITN-03 lists most recently updated first).
 */
@Injectable()
export class ActivitiesService {
  constructor(
    @InjectModel(Activity.name) private readonly activities: Model<Activity>,
    private readonly itineraries: ItinerariesService,
    @Inject(CURRENCY_CATALOG) private readonly currencies: CurrencyCatalog,
  ) {}

  async create(
    user: AuthenticatedUser,
    itineraryId: string,
    dayId: string,
    dto: CreateActivityDto,
  ): Promise<ActivityView> {
    await this.itineraries.assertOwnedDay(user, itineraryId, dayId);
    await this.requireSupportedCurrency(dto.cost);

    const activity = await this.activities.create({
      itineraryId,
      dayId,
      name: dto.name,
      description: dto.description,
      ...(dto.time && { time: dto.time }),
      ...(dto.cost && { cost: dto.cost }),
    });
    await this.itineraries.touch(itineraryId);
    return toActivityView(activity.toObject());
  }

  /** Changes only the fields sent; a null time or cost removes it. */
  async update(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateActivityDto,
  ): Promise<ActivityView> {
    const activity = await this.findOwnedOrThrow(user, id);
    await this.requireSupportedCurrency(dto.cost);

    if (dto.name !== undefined) activity.name = dto.name;
    if (dto.description !== undefined) activity.description = dto.description;
    if (dto.time !== undefined) activity.time = dto.time ?? undefined;
    if (dto.cost !== undefined) activity.cost = dto.cost ?? undefined;
    await activity.save();
    await this.itineraries.touch(String(activity.itineraryId));
    return toActivityView(activity.toObject());
  }

  async remove(user: AuthenticatedUser, id: string): Promise<void> {
    const activity = await this.findOwnedOrThrow(user, id);
    await activity.deleteOne();
    await this.itineraries.touch(String(activity.itineraryId));
  }

  /** 404 if the activity is missing, 403 if its itinerary is someone else's. */
  private async findOwnedOrThrow(user: AuthenticatedUser, id: string) {
    const activity = isValidObjectId(id)
      ? await this.activities.findById(id)
      : null;
    if (!activity) throw new NotFoundException('Activity not found');
    await this.itineraries.assertOwned(user, String(activity.itineraryId));
    return activity;
  }

  /** Team decision: a cost's currency must be in the supported list (GEN-12). */
  private async requireSupportedCurrency(
    cost: MoneyDto | null | undefined,
  ): Promise<void> {
    if (!cost || (await this.currencies.isSupported(cost.currency))) return;
    throw fieldError(
      'cost.currency',
      `cost.currency must be a supported currency; unsupported: ${cost.currency}`,
    );
  }
}
