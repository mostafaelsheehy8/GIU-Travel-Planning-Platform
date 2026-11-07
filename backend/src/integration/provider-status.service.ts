import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ProviderType } from '../users/user.enums';
import { PROVIDER_DIRECTORY, ProviderDirectory } from './integration.ports';

/** ACC-15: the one check new flight and hotel bookings use for a provider. */
@Injectable()
export class ProviderStatusService {
  constructor(
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
  ) {}

  async assertBookable(type: ProviderType, id: string): Promise<void> {
    if (!(await this.providers.exists(type, id))) {
      throw new NotFoundException(`The ${type} does not exist`);
    }
    if (!(await this.providers.isActive(type, id))) {
      throw new ConflictException(
        `The ${type} is deactivated and cannot be booked`,
      );
    }
  }
}
