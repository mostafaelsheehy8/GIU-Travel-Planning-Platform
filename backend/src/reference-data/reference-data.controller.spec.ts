import { IS_PUBLIC_KEY } from '../auth/decorators';
import { ReferenceDataController } from './reference-data.controller';
import { ReferenceDataService } from './reference-data.service';

describe('ReferenceDataController (GEN-12)', () => {
  const service = {
    listCountries: jest.fn(async () => [
      { code: 'EG', name: 'Egypt', currency: 'EGP' },
    ]),
    listCities: jest.fn(async () => [
      { cityId: 'cairo', name: 'Cairo', countryCode: 'EG' },
    ]),
    listCurrencies: jest.fn(async () => [{ code: 'EGP' }]),
  };
  const controller = new ReferenceDataController(
    service as unknown as ReferenceDataService,
  );

  beforeEach(() => jest.clearAllMocks());

  it('GET /countries returns the service list as it is', async () => {
    await expect(controller.listCountries()).resolves.toEqual([
      { code: 'EG', name: 'Egypt', currency: 'EGP' },
    ]);
  });

  it('GET /cities passes the countryCode filter, or undefined', async () => {
    await controller.listCities({ countryCode: 'EG' });
    await controller.listCities({});

    expect(service.listCities).toHaveBeenNthCalledWith(1, 'EG');
    expect(service.listCities).toHaveBeenNthCalledWith(2, undefined);
  });

  it('GET /currencies returns the service list as it is', async () => {
    await expect(controller.listCurrencies()).resolves.toEqual([
      { code: 'EGP' },
    ]);
  });

  it.each(['listCountries', 'listCities', 'listCurrencies'] as const)(
    '%s is public, like GET /api/airports',
    (method) => {
      const handler = ReferenceDataController.prototype[method];
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBe(true);
    },
  );
});
