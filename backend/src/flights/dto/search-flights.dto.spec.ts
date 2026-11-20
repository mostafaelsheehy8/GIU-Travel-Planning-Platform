import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { FlightSortBy, SortOrder } from '../flight.enums';
import { SearchFlightsDto } from './search-flights.dto';

/** Query strings arrive as strings, as they do through the global ValidationPipe. */
const check = async (query: Record<string, string>) => {
  const instance = plainToInstance(SearchFlightsDto, query);
  const errors = await validate(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { instance, fields: errors.map((error) => error.property) };
};

const query = (overrides: Record<string, string> = {}) => ({
  from: 'CAI',
  to: 'DXB',
  date: '2026-12-01',
  adults: '1',
  ...overrides,
});

describe('SearchFlightsDto (FLT-11, FLT-12, FLT-15)', () => {
  it('accepts the minimum query and applies the defaults', async () => {
    const { instance, fields } = await check(query());

    expect(fields).toEqual([]);
    expect(instance).toMatchObject({
      page: 1,
      sortBy: FlightSortBy.DEPARTURE,
      order: SortOrder.ASC,
      adults: 1,
    });
  });

  it('accepts every field and converts numbers', async () => {
    const { instance, fields } = await check(
      query({
        returnDate: '2026-12-08',
        cabinClass: 'Business',
        minPrice: '0',
        maxPrice: '50000',
        sortBy: 'price',
        order: 'desc',
        page: '2',
        adults: '2',
        children: '1',
        infants: '2',
      }),
    );

    expect(fields).toEqual([]);
    expect(instance).toMatchObject({
      minPrice: 0,
      maxPrice: 50000,
      page: 2,
      adults: 2,
      children: 1,
      infants: 2,
    });
  });

  it('trims and uppercases airport codes', async () => {
    const { instance, fields } = await check(
      query({ from: ' cai ', to: 'dxb' }),
    );

    expect(fields).toEqual([]);
    expect(instance).toMatchObject({ from: 'CAI', to: 'DXB' });
  });

  it.each([
    ['from missing', { from: undefined }, 'from'],
    ['from not 3 letters', { from: 'CAIRO' }, 'from'],
    ['to not letters', { to: '123' }, 'to'],
    ['date missing', { date: undefined }, 'date'],
    ['date with a time', { date: '2026-12-01T10:00' }, 'date'],
    ['date in another format', { date: '01/12/2026' }, 'date'],
    ['impossible date', { date: '2026-02-30' }, 'date'],
    ['impossible returnDate', { returnDate: '2026-13-01' }, 'returnDate'],
    ['returnDate before date', { returnDate: '2026-11-30' }, 'returnDate'],
    ['unknown cabinClass', { cabinClass: 'Luxury' }, 'cabinClass'],
    ['negative minPrice', { minPrice: '-1' }, 'minPrice'],
    ['fractional maxPrice', { maxPrice: '10.5' }, 'maxPrice'],
    ['non-numeric maxPrice', { maxPrice: 'cheap' }, 'maxPrice'],
    ['unknown sortBy', { sortBy: 'airline' }, 'sortBy'],
    ['unknown order', { order: 'up' }, 'order'],
    ['page 0', { page: '0' }, 'page'],
    ['adults missing', { adults: undefined }, 'adults'],
    ['adults 0', { adults: '0' }, 'adults'],
    ['negative children', { children: '-1' }, 'children'],
    ['more infants than adults', { adults: '1', infants: '2' }, 'infants'],
    ['unknown field', { airline: 'MS' }, 'airline'],
  ])('rejects %s', async (_case, overrides, field) => {
    const plain = query() as Record<string, string | undefined>;
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) delete plain[key];
      else plain[key] = value;
    }

    const { fields } = await check(plain as Record<string, string>);

    expect(fields).toEqual([field]);
  });

  it('accepts infants equal to adults', async () => {
    const { fields } = await check(query({ adults: '2', infants: '2' }));

    expect(fields).toEqual([]);
  });

  describe('returnDate is not before date (FLT-12a)', () => {
    const messagesFor = async (overrides: Record<string, string>) => {
      const errors = await validate(
        plainToInstance(SearchFlightsDto, query(overrides)),
      );
      return errors.flatMap((error) => Object.values(error.constraints ?? {}));
    };

    it('rejects a returnDate before date with its message', async () => {
      expect(await messagesFor({ returnDate: '2026-11-30' })).toEqual([
        'returnDate cannot be before date',
      ]);
    });

    it('accepts a returnDate on the same day as date', async () => {
      const { fields } = await check(query({ returnDate: '2026-12-01' }));

      expect(fields).toEqual([]);
    });

    it('accepts no returnDate', async () => {
      const { instance, fields } = await check(query());

      expect(fields).toEqual([]);
      expect(instance.returnDate).toBeUndefined();
    });

    it('gives only the format message for an impossible returnDate', async () => {
      expect(await messagesFor({ returnDate: '2026-11-31' })).toEqual([
        'returnDate must be a real date like 2026-12-01 (YYYY-MM-DD)',
      ]);
    });

    it('does not compare against an invalid date', async () => {
      const errors = await validate(
        plainToInstance(
          SearchFlightsDto,
          query({ date: '2026-02-30', returnDate: '2026-01-01' }),
        ),
      );

      expect(errors.map((error) => error.property)).toEqual(['date']);
    });
  });
});
