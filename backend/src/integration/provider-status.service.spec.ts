import { ConflictException, NotFoundException } from '@nestjs/common';
import { ProviderType } from '../users/user.enums';
import { ProviderDirectory } from './integration.ports';
import { ProviderStatusService } from './provider-status.service';

function serviceWith(exists: boolean, active: boolean) {
  const directory: ProviderDirectory = {
    exists: async () => exists,
    isActive: async () => active,
    setActive: async () => 'changed',
  };
  return new ProviderStatusService(directory);
}

describe('ProviderStatusService.assertBookable (ACC-15)', () => {
  it('allows an active provider', async () => {
    await expect(
      serviceWith(true, true).assertBookable(ProviderType.HOTEL, 'h1'),
    ).resolves.toBeUndefined();
  });

  it('rejects a deactivated provider', async () => {
    await expect(
      serviceWith(true, false).assertBookable(ProviderType.AIRLINE, 'a1'),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects an unknown provider', async () => {
    await expect(
      serviceWith(false, false).assertBookable(ProviderType.HOTEL, 'h2'),
    ).rejects.toThrow(NotFoundException);
  });
});
