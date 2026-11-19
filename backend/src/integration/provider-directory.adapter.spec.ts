import { AirlinesService } from '../flights/airlines.service';
import { HotelsService } from '../hotels/hotels.service';
import { ProviderType } from '../users/user.enums';
import { ProviderDirectoryAdapter } from './provider-directory.adapter';

function setup() {
  const airlines = {
    findById: jest.fn(async (id: string) =>
      id === 'a1' ? { isActive: true, name: 'Nile Air' } : null,
    ),
    setActive: jest.fn(async () => 'changed' as const),
  };
  const hotels = {
    findById: jest.fn(async (id: string) =>
      id === 'h1' ? { isActive: false, name: 'Cairo Inn' } : null,
    ),
    setActive: jest.fn(async () => 'unchanged' as const),
  };
  const adapter = new ProviderDirectoryAdapter(
    airlines as unknown as AirlinesService,
    hotels as unknown as HotelsService,
  );
  return { adapter, airlines, hotels };
}

describe('ProviderDirectoryAdapter (ACC-13, ACC-15)', () => {
  it('finds airlines through Member 2 and hotels through Member 4', async () => {
    const { adapter, airlines, hotels } = setup();

    await expect(adapter.exists(ProviderType.AIRLINE, 'a1')).resolves.toBe(
      true,
    );
    await expect(adapter.exists(ProviderType.HOTEL, 'h1')).resolves.toBe(true);
    expect(airlines.findById).toHaveBeenCalledWith('a1');
    expect(hotels.findById).toHaveBeenCalledWith('h1');
  });

  it('reports unknown providers as missing and inactive', async () => {
    const { adapter } = setup();

    await expect(adapter.exists(ProviderType.AIRLINE, 'x')).resolves.toBe(
      false,
    );
    await expect(adapter.isActive(ProviderType.HOTEL, 'x')).resolves.toBe(
      false,
    );
  });

  it('reads isActive from the provider', async () => {
    const { adapter } = setup();

    await expect(adapter.isActive(ProviderType.AIRLINE, 'a1')).resolves.toBe(
      true,
    );
    await expect(adapter.isActive(ProviderType.HOTEL, 'h1')).resolves.toBe(
      false,
    );
  });

  it('finds provider names and returns null for unknown ones (ACC-17)', async () => {
    const { adapter } = setup();

    await expect(adapter.findName(ProviderType.AIRLINE, 'a1')).resolves.toBe(
      'Nile Air',
    );
    await expect(adapter.findName(ProviderType.HOTEL, 'h1')).resolves.toBe(
      'Cairo Inn',
    );
    await expect(adapter.findName(ProviderType.HOTEL, 'x')).resolves.toBeNull();
  });

  it('passes setActive and its result through to the right service', async () => {
    const { adapter, airlines, hotels } = setup();

    await expect(
      adapter.setActive(ProviderType.AIRLINE, 'a1', false),
    ).resolves.toBe('changed');
    await expect(
      adapter.setActive(ProviderType.HOTEL, 'h1', false),
    ).resolves.toBe('unchanged');
    expect(airlines.setActive).toHaveBeenCalledWith('a1', false);
    expect(hotels.setActive).toHaveBeenCalledWith('h1', false);
  });
});
