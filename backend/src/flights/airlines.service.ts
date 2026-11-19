import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, UpdateQuery } from 'mongoose';
import { assertProviderModeratorOrThrow } from '../auth/ownership';
import { ProviderActiveResult } from '../integration/integration.ports';
import { ProviderType } from '../users/user.enums';
import {
  BaggagePolicyDto,
  CancellationPolicyDto,
  CreateAirlineDto,
  UpdateAirlineDto,
} from './dto/airline.dto';
import type { UploadedImageFile } from '../uploads/uploads.constants';
import { UPLOADS, UploadsPort } from './flights.ports';
import { Airline, AirlineDocument } from './schemas/airline.schema';

/** The user fields the ownership helper reads. */
export type AirlineActor = Parameters<typeof assertProviderModeratorOrThrow>[0];

function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: number })?.code === 11000;
}

@Injectable()
export class AirlinesService {
  constructor(
    @InjectModel(Airline.name) private readonly airlines: Model<Airline>,
    @Inject(UPLOADS) private readonly uploads: UploadsPort,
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

  /** FLT-01: admin only (checked by the controller). */
  async create(dto: CreateAirlineDto): Promise<AirlineDocument> {
    try {
      return await this.airlines.create({
        name: dto.name,
        code: dto.code,
        baggagePolicy: dto.baggagePolicy,
      });
    } catch (error) {
      throw isDuplicateKey(error) ? this.codeTaken() : error;
    }
  }

  async getById(id: string): Promise<AirlineDocument> {
    const airline = await this.findById(id);
    if (!airline) throw new NotFoundException('Airline not found');
    return airline;
  }

  /**
   * FLT-01, GEN-08: name, code and logo of the moderator's own airline. A
   * deactivated airline can still be edited (team decision D3).
   *
   * With a logo, Member 6's replaceLogo checks the file (413, 415, 400),
   * saves it, runs our one update (name, code and logo together), then
   * deletes the old file. If our update fails (for example 409 for a used
   * code), the new file is deleted and the old logo stays.
   */
  async update(
    actor: AirlineActor,
    id: string,
    dto: UpdateAirlineDto,
    files?: UploadedImageFile[],
  ): Promise<AirlineDocument> {
    assertProviderModeratorOrThrow(actor, ProviderType.AIRLINE, id);
    const airline = await this.getById(id);

    const changes: Partial<Airline> = {};
    if (dto.name !== undefined) changes.name = dto.name;
    if (dto.code !== undefined) changes.code = dto.code;
    if (!files?.length) {
      return this.updateOwn(id, { $set: changes });
    }

    let updated: AirlineDocument | undefined;
    await this.uploads.replaceLogo(files, airline.logo?.url, async (logo) => {
      updated = await this.updateOwn(id, { $set: { ...changes, logo } });
    });
    // replaceLogo only returns after persist has run without throwing.
    return updated!;
  }

  /** FLT-08: replaces the extra-bag policy of the moderator's own airline. */
  async setBaggagePolicy(
    actor: AirlineActor,
    id: string,
    dto: BaggagePolicyDto,
  ): Promise<AirlineDocument> {
    assertProviderModeratorOrThrow(actor, ProviderType.AIRLINE, id);
    return this.updateOwn(id, {
      $set: {
        baggagePolicy: {
          extraBagPrice: dto.extraBagPrice,
          maxExtraBagsPerPassenger: dto.maxExtraBagsPerPassenger,
        },
      },
    });
  }

  /** FLT-09: replaces all tiers, stored lowest threshold first. */
  async setCancellationPolicy(
    actor: AirlineActor,
    id: string,
    dto: CancellationPolicyDto,
  ): Promise<AirlineDocument> {
    assertProviderModeratorOrThrow(actor, ProviderType.AIRLINE, id);
    const tiers = dto.tiers
      .map((tier) => ({
        daysBeforeDeparture: tier.daysBeforeDeparture,
        refundPercent: tier.refundPercent,
      }))
      .sort((a, b) => a.daysBeforeDeparture - b.daysBeforeDeparture);
    return this.updateOwn(id, { $set: { cancellationTiers: tiers } });
  }

  /** One atomic update that runs the schema validators. */
  private async updateOwn(
    id: string,
    update: UpdateQuery<Airline>,
  ): Promise<AirlineDocument> {
    try {
      const airline = await this.airlines.findByIdAndUpdate(id, update, {
        new: true,
        runValidators: true,
      });
      if (!airline) throw new NotFoundException('Airline not found');
      return airline;
    } catch (error) {
      throw isDuplicateKey(error) ? this.codeTaken() : error;
    }
  }

  private codeTaken(): ConflictException {
    return new ConflictException('Airline code is already in use');
  }
}
