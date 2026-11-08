import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PageQueryDto } from './page-query.dto';

async function check(plain: Record<string, unknown>) {
  const dto = plainToInstance(PageQueryDto, plain);
  return { dto, errors: await validate(dto) };
}

describe('PageQueryDto', () => {
  it('defaults to page 1', async () => {
    const { dto, errors } = await check({});
    expect(errors).toHaveLength(0);
    expect(dto.page).toBe(1);
  });

  it('converts the query string to a number', async () => {
    const { dto, errors } = await check({ page: '3' });
    expect(errors).toHaveLength(0);
    expect(dto.page).toBe(3);
  });

  it.each(['0', '-1', '1.5', 'abc', ''])('rejects page "%s"', async (page) => {
    const { errors } = await check({ page });
    expect(errors.length).toBeGreaterThan(0);
  });
});
