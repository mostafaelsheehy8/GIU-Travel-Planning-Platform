import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListReportsQueryDto } from './list-reports-query.dto';

async function run(plain: Record<string, unknown>) {
  const dto = plainToInstance(ListReportsQueryDto, plain);
  const errors = await validate(dto);
  return { dto, fields: errors.map((error) => error.property) };
}

describe('ListReportsQueryDto', () => {
  it('accepts no parameters and defaults to page 1', async () => {
    const { dto, fields } = await run({});
    expect(fields).toEqual([]);
    expect(dto.page).toBe(1);
    expect(dto.status).toBeUndefined();
    expect(dto.type).toBeUndefined();
  });

  it.each(['OPEN', 'DISMISSED', 'HIDDEN', 'DELETED'])(
    'accepts status %s',
    async (status) => {
      expect((await run({ status })).fields).toEqual([]);
    },
  );

  it('rejects an unknown status', async () => {
    expect((await run({ status: 'open' })).fields).toEqual(['status']);
  });

  it.each(['post', 'comment', 'review', 'itinerary'])(
    'accepts type %s',
    async (type) => {
      expect((await run({ type })).fields).toEqual([]);
    },
  );

  it('rejects an unknown type and an invalid page', async () => {
    expect((await run({ type: 'hotel' })).fields).toEqual(['type']);
    expect((await run({ page: '0' })).fields).toEqual(['page']);
  });
});
