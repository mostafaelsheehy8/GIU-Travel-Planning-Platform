import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuthorPageQueryDto } from './author-page-query.dto';

async function run(plain: Record<string, unknown>) {
  const dto = plainToInstance(AuthorPageQueryDto, plain);
  const errors = await validate(dto);
  return { dto, fields: errors.map((error) => error.property) };
}

describe('AuthorPageQueryDto', () => {
  it('defaults both pages to 1', async () => {
    const { dto, fields } = await run({});
    expect(fields).toEqual([]);
    expect(dto).toMatchObject({ postsPage: 1, itinerariesPage: 1 });
  });

  it('converts both page numbers from the query string', async () => {
    const { dto, fields } = await run({ postsPage: '2', itinerariesPage: '5' });
    expect(fields).toEqual([]);
    expect(dto).toMatchObject({ postsPage: 2, itinerariesPage: 5 });
  });

  it('rejects an invalid posts page', async () => {
    expect((await run({ postsPage: '0' })).fields).toEqual(['postsPage']);
    expect((await run({ postsPage: 'abc' })).fields).toEqual(['postsPage']);
  });

  it('rejects an invalid itineraries page', async () => {
    expect((await run({ itinerariesPage: '-1' })).fields).toEqual([
      'itinerariesPage',
    ]);
    expect((await run({ itinerariesPage: '1.5' })).fields).toEqual([
      'itinerariesPage',
    ]);
  });
});
