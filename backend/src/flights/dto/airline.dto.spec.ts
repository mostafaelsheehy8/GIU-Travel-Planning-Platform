import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { CancellationPolicyDto, CreateAirlineDto } from './airline.dto';

/** Every failed constraint name, at any depth (tiers -> 0 -> refundPercent). */
const constraintNames = (errors: ValidationError[]): string[] =>
  errors.flatMap((error) => [
    ...Object.keys(error.constraints ?? {}),
    ...constraintNames(error.children ?? []),
  ]);

const errorsFor = async <T extends object>(cls: new () => T, plain: unknown) =>
  constraintNames(
    await validate(plainToInstance(cls, plain), {
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );

describe('CancellationPolicyDto (FLT-09)', () => {
  const tier = (daysBeforeDeparture: unknown, refundPercent: unknown = 50) => ({
    daysBeforeDeparture,
    refundPercent,
  });

  it('accepts unique thresholds in any order', async () => {
    await expect(
      errorsFor(CancellationPolicyDto, {
        tiers: [tier(30, 100), tier(0, 0), tier(7, 37.5)],
      }),
    ).resolves.toEqual([]);
  });

  it('accepts an empty list', async () => {
    await expect(
      errorsFor(CancellationPolicyDto, { tiers: [] }),
    ).resolves.toEqual([]);
  });

  it.each([
    ['two equal thresholds', [tier(7), tier(7, 80)]],
    ['a repeat among others', [tier(0), tier(7), tier(30), tier(0, 10)]],
  ])('rejects %s', async (_label, tiers) => {
    await expect(
      errorsFor(CancellationPolicyDto, { tiers }),
    ).resolves.toContain('arrayUnique');
  });

  it.each([
    [tier(-1), 'min'],
    [tier(1.5), 'isInt'],
    [tier(1, -0.1), 'min'],
    [tier(1, 100.1), 'max'],
    [tier(1, Number.NaN), 'isNumber'],
  ])('rejects the tier %j (%s)', async (bad, constraint) => {
    await expect(
      errorsFor(CancellationPolicyDto, { tiers: [bad] }),
    ).resolves.toContain(constraint);
  });

  it('rejects a null tier instead of throwing', async () => {
    await expect(
      errorsFor(CancellationPolicyDto, { tiers: [null] }),
    ).resolves.toContain('nestedValidation');
  });
});

describe('CreateAirlineDto (FLT-01)', () => {
  it('trims the name', () => {
    const dto = plainToInstance(CreateAirlineDto, {
      name: '  Air ',
      code: 'MS',
    });

    expect(dto.name).toBe('Air');
  });

  it.each(['MS', 'MSR', '9W'])('accepts the code %s', async (code) => {
    await expect(
      errorsFor(CreateAirlineDto, { name: 'Air', code }),
    ).resolves.toEqual([]);
  });

  it.each(['ms', 'M', 'MSRX'])('rejects the code %s', async (code) => {
    await expect(
      errorsFor(CreateAirlineDto, { name: 'Air', code }),
    ).resolves.toContain('matches');
  });
});
