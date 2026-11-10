import { Injectable } from '@nestjs/common';
import { AirlinesService } from '../flights/airlines.service';
import { HotelsService } from '../hotels/hotels.service';
import { ProviderType } from '../users/user.enums';
import {
  ProviderActiveResult,
  ProviderDirectory,
  ProviderNames,
} from './integration.ports';

/**
 * ACC-13, ACC-15, ACC-17: one view of airlines (Member 2) and hotels (Member 4) for the
 * admin module and ProviderStatusService. Both services return null for an
 * unknown or malformed id, and 'changed' | 'unchanged' | 'not_found' from
 * setActive, as agreed in docs/api/API-CONTRACTS.md section 7.
 */
@Injectable()
export class ProviderDirectoryAdapter
  implements ProviderDirectory, ProviderNames
{
  constructor(
    private readonly airlines: AirlinesService,
    private readonly hotels: HotelsService,
  ) {}

  async exists(type: ProviderType, id: string): Promise<boolean> {
    return (await this.find(type, id)) !== null;
  }

  async isActive(type: ProviderType, id: string): Promise<boolean> {
    return (await this.find(type, id))?.isActive ?? false;
  }

  async findName(type: ProviderType, id: string): Promise<string | null> {
    return (await this.find(type, id))?.name ?? null;
  }

  setActive(
    type: ProviderType,
    id: string,
    active: boolean,
  ): Promise<ProviderActiveResult> {
    return type === ProviderType.AIRLINE
      ? this.airlines.setActive(id, active)
      : this.hotels.setActive(id, active);
  }

  private find(
    type: ProviderType,
    id: string,
  ): Promise<{ isActive: boolean; name: string } | null> {
    return type === ProviderType.AIRLINE
      ? this.airlines.findById(id)
      : this.hotels.findById(id);
  }
}
