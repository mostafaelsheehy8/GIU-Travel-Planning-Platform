import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import {
  CabinDto,
  CreateFlightDto,
  UpdateCabinDto,
  UpdateFlightDto,
} from './flight.dto';

/** Each failing field path, at any depth (cabins.0.price). */
const failingFields = (errors: ValidationError[], parent = ''): string[] =>
  errors.flatMap((error) => {
    const field = parent ? `${parent}.${error.property}` : error.property;
    return [
      ...(error.constraints ? [field] : []),
      ...failingFields(error.children ?? [], field),
    ];
  });

const check = async <T extends object>(cls: new () => T, plain: object) => {
  const instance = plainToInstance(cls, plain);
  const errors = await validate(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { instance, fields: failingFields(errors) };
};

const cabin = (overrides: Record<string, unknown> = {}) => ({
  class: 'Economy',
  totalSeats: 100,
  price: 15000,
  freeBagsPerPassenger: 1,
  maxBagWeightKg: 23,
  ...overrides,
});

const flight = (overrides: Record<string, unknown> = {}) => ({
  flightNumber: 'MS985',
  departureAirport: 'CAI',
  arrivalAirport: 'JFK',
  departureLocal: '2026-12-01T10:00',
  arrivalLocal: '2026-12-01T15:30',
  ...overrides,
});

describe('CreateFlightDto (FLT-03)', () => {
  it('accepts a flight without cabins', async () => {
    expect((await check(CreateFlightDto, flight())).fields).toEqual([]);
  });

  it('accepts a flight with cabins', async () => {
    const { fields } = await check(
      CreateFlightDto,
      flight({ cabins: [cabin(), cabin({ class: 'Business' })] }),
    );
    expect(fields).toEqual([]);
  });

  it('trims and uppercases the flight number and airports', async () => {
    const { instance, fields } = await check(
      CreateFlightDto,
      flight({
        flightNumber: '  ms 985 ',
        departureAirport: ' cai',
        arrivalAirport: 'jfk ',
      }),
    );
    expect(fields).toEqual([]);
    expect(instance).toMatchObject({
      flightNumber: 'MS 985',
      departureAirport: 'CAI',
      arrivalAirport: 'JFK',
    });
  });

  it('has no format rule for the flight number beyond non-empty', async () => {
    const { fields } = await check(
      CreateFlightDto,
      flight({ flightNumber: 'anything-1/b' }),
    );
    expect(fields).toEqual([]);
  });

  it.each([
    ['empty flight number', { flightNumber: '' }, 'flightNumber'],
    ['blank flight number', { flightNumber: '   ' }, 'flightNumber'],
    ['numeric flight number', { flightNumber: 985 }, 'flightNumber'],
    ['2-letter airport', { departureAirport: 'CA' }, 'departureAirport'],
    ['4-letter airport', { arrivalAirport: 'JFKX' }, 'arrivalAirport'],
    ['digits in airport', { arrivalAirport: 'J1K' }, 'arrivalAirport'],
    [
      'Z on a local time',
      { departureLocal: '2026-12-01T10:00Z' },
      'departureLocal',
    ],
    [
      'an offset on a local time',
      { arrivalLocal: '2026-12-01T15:30+02:00' },
      'arrivalLocal',
    ],
    ['a date only', { departureLocal: '2026-12-01' }, 'departureLocal'],
    [
      'non-zero seconds',
      { arrivalLocal: '2026-12-01T15:30:15' },
      'arrivalLocal',
    ],
    ['cabins not an array', { cabins: cabin() }, 'cabins'],
    ['null cabins', { cabins: null }, 'cabins'],
    ['an unknown field', { airlineId: 'abc' }, 'airlineId'],
  ])('rejects %s', async (_label, overrides, field) => {
    expect((await check(CreateFlightDto, flight(overrides))).fields).toContain(
      field,
    );
  });

  it.each([
    'flightNumber',
    'departureAirport',
    'arrivalAirport',
    'departureLocal',
    'arrivalLocal',
  ])('requires %s', async (field) => {
    const body: Record<string, unknown> = flight();
    delete body[field];
    expect((await check(CreateFlightDto, body)).fields).toContain(field);
  });

  it('validates each nested cabin', async () => {
    const { fields } = await check(
      CreateFlightDto,
      flight({ cabins: [cabin(), cabin({ price: 0 })] }),
    );
    expect(fields).toEqual(['cabins.1.price']);
  });
});

describe('CabinDto (FLT-04)', () => {
  it('accepts every class in the fixed set', async () => {
    for (const cls of ['Economy', 'PremiumEconomy', 'Business', 'First']) {
      expect((await check(CabinDto, cabin({ class: cls }))).fields).toEqual([]);
    }
  });

  it('accepts 0 free bags and a fractional bag weight', async () => {
    const { fields } = await check(
      CabinDto,
      cabin({ freeBagsPerPassenger: 0, maxBagWeightKg: 7.5 }),
    );
    expect(fields).toEqual([]);
  });

  it.each([
    ['class', 'Premium Economy'],
    ['class', 'economy'],
    ['totalSeats', 0],
    ['totalSeats', -1],
    ['totalSeats', 1.5],
    ['totalSeats', '10'],
    ['price', 0],
    ['price', -1],
    ['price', 99.5],
    ['freeBagsPerPassenger', -1],
    ['freeBagsPerPassenger', 0.5],
    ['maxBagWeightKg', 0],
    ['maxBagWeightKg', -5],
    ['maxBagWeightKg', 'heavy'],
  ])('rejects %s = %p', async (field, value) => {
    expect((await check(CabinDto, cabin({ [field]: value }))).fields).toEqual([
      field,
    ]);
  });

  it('rejects seat counters sent by the client', async () => {
    const { fields } = await check(CabinDto, cabin({ seatsBooked: 5 }));
    expect(fields).toEqual(['seatsBooked']);
  });
});

describe('UpdateCabinDto (FLT-04, FLT-05)', () => {
  it.each([{ price: 100 }, { totalSeats: 5 }, { price: 1, totalSeats: 1 }, {}])(
    'accepts %j (an empty body is refused by the service)',
    async (body) => {
      expect((await check(UpdateCabinDto, body)).fields).toEqual([]);
    },
  );

  it.each([
    ['price', 0],
    ['price', 1.5],
    ['price', null],
    ['totalSeats', 0],
    ['totalSeats', 2.5],
    ['totalSeats', null],
  ])('rejects %s = %p', async (field, value) => {
    expect((await check(UpdateCabinDto, { [field]: value })).fields).toEqual([
      field,
    ]);
  });

  it.each(['class', 'freeBagsPerPassenger', 'seatsAvailable'])(
    'rejects %s, which this route does not change',
    async (field) => {
      expect((await check(UpdateCabinDto, { [field]: 1 })).fields).toEqual([
        field,
      ]);
    },
  );
});

describe('UpdateFlightDto (FLT-05)', () => {
  it.each([
    { departureLocal: '2026-12-01T11:00' },
    { arrivalLocal: '2026-12-01T16:00:00' },
    { departureAirport: 'LHR' },
    { arrivalAirport: 'DXB' },
    {
      departureAirport: 'CAI',
      arrivalAirport: 'JFK',
      departureLocal: '2026-12-01T10:00',
      arrivalLocal: '2026-12-01T15:30',
    },
    {},
  ])('accepts %j (an empty body is refused by the service)', async (body) => {
    expect((await check(UpdateFlightDto, body)).fields).toEqual([]);
  });

  it('trims and uppercases the airports', async () => {
    const { instance, fields } = await check(UpdateFlightDto, {
      departureAirport: ' lhr ',
      arrivalAirport: 'dxb',
    });
    expect(fields).toEqual([]);
    expect(instance.departureAirport).toBe('LHR');
    expect(instance.arrivalAirport).toBe('DXB');
  });

  it.each([
    ['departureLocal', '2026-12-01T11:00Z'],
    ['departureLocal', '2026-12-01T11:00+02:00'],
    ['departureLocal', '2026-12-01'],
    ['departureLocal', null],
    ['arrivalLocal', '2026-12-01 16:00'],
    ['arrivalLocal', 5],
    ['departureAirport', 'LOND'],
    ['departureAirport', null],
    ['arrivalAirport', 'D1B'],
  ])('rejects %s = %p', async (field, value) => {
    expect((await check(UpdateFlightDto, { [field]: value })).fields).toEqual([
      field,
    ]);
  });

  it.each(['flightNumber', 'cabins', 'status', 'airlineId'])(
    'rejects %s, which this route does not change',
    async (field) => {
      expect((await check(UpdateFlightDto, { [field]: 'x' })).fields).toEqual([
        field,
      ]);
    },
  );
});
