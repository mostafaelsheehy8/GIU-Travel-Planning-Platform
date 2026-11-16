import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateReportDto } from './create-report.dto';

const validId = '64b7f0c2a1b2c3d4e5f60001';

async function run(plain: Record<string, unknown>) {
  const dto = plainToInstance(CreateReportDto, plain);
  const errors = await validate(dto);
  return { dto, fields: errors.map((error) => error.property) };
}

const valid = { targetType: 'post', targetId: validId, reason: 'Spam' };

describe('CreateReportDto', () => {
  it('accepts a post report', async () => {
    expect((await run(valid)).fields).toEqual([]);
  });

  it.each(['post', 'comment', 'review', 'itinerary'])(
    'accepts %s',
    async (targetType) => {
      expect((await run({ ...valid, targetType })).fields).toEqual([]);
    },
  );

  it.each(['hotel', 'user', 'POST', ''])(
    'rejects the type "%s"',
    async (targetType) => {
      expect((await run({ ...valid, targetType })).fields).toEqual([
        'targetType',
      ]);
    },
  );

  it('rejects a missing type', async () => {
    expect((await run({ targetId: validId, reason: 'x' })).fields).toEqual([
      'targetType',
    ]);
  });

  it('rejects an id that is not a MongoDB id', async () => {
    expect((await run({ ...valid, targetId: 'abc' })).fields).toEqual([
      'targetId',
    ]);
    expect((await run({ ...valid, targetId: 5 })).fields).toEqual(['targetId']);
  });

  it('requires a reason, trims it and limits it to 500 characters', async () => {
    expect(
      (await run({ targetType: 'post', targetId: validId })).fields,
    ).toEqual(['reason']);
    expect((await run({ ...valid, reason: '   ' })).fields).toEqual(['reason']);
    expect((await run({ ...valid, reason: '  Spam  ' })).dto.reason).toBe(
      'Spam',
    );
    expect((await run({ ...valid, reason: 'x'.repeat(500) })).fields).toEqual(
      [],
    );
    expect((await run({ ...valid, reason: 'x'.repeat(501) })).fields).toEqual([
      'reason',
    ]);
  });
});
