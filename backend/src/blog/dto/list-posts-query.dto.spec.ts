import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListPostsQueryDto } from './list-posts-query.dto';

async function run(plain: Record<string, unknown>) {
  const dto = plainToInstance(ListPostsQueryDto, plain);
  const errors = await validate(dto);
  return { dto, fields: errors.map((error) => error.property) };
}

describe('ListPostsQueryDto', () => {
  it('accepts no parameters and defaults to page 1', async () => {
    const { dto, fields } = await run({});
    expect(fields).toEqual([]);
    expect(dto.page).toBe(1);
    expect(dto.tag).toBeUndefined();
    expect(dto.q).toBeUndefined();
  });

  it('normalises the tag', async () => {
    const { dto, fields } = await run({ tag: '  Cairo ' });
    expect(fields).toEqual([]);
    expect(dto.tag).toBe('cairo');
  });

  it('treats a blank tag as no tag', async () => {
    const { dto, fields } = await run({ tag: '   ' });
    expect(fields).toEqual([]);
    expect(dto.tag).toBeUndefined();
  });

  it('allows a tag of 30 characters but not 31', async () => {
    expect((await run({ tag: 'x'.repeat(30) })).fields).toEqual([]);
    expect((await run({ tag: 'x'.repeat(31) })).fields).toEqual(['tag']);
  });

  it('rejects a tag that is not text', async () => {
    expect((await run({ tag: ['a', 'b'] })).fields).toEqual(['tag']);
  });

  it('still validates the page', async () => {
    expect((await run({ page: '0' })).fields).toEqual(['page']);
    expect((await run({ page: '3' })).dto.page).toBe(3);
  });

  it('trims the search keyword but keeps its case', async () => {
    const { dto, fields } = await run({ q: '  Cairo Food ' });
    expect(fields).toEqual([]);
    expect(dto.q).toBe('Cairo Food');
  });

  it('treats a blank keyword as no search', async () => {
    const { dto, fields } = await run({ q: '   ' });
    expect(fields).toEqual([]);
    expect(dto.q).toBeUndefined();
  });

  it('allows a keyword of 100 characters but not 101', async () => {
    expect((await run({ q: 'x'.repeat(100) })).fields).toEqual([]);
    expect((await run({ q: 'x'.repeat(101) })).fields).toEqual(['q']);
  });

  it('rejects a keyword that is not text', async () => {
    expect((await run({ q: ['a', 'b'] })).fields).toEqual(['q']);
  });

  it('accepts a keyword together with a tag and a page', async () => {
    const { dto, fields } = await run({ q: 'food', tag: 'Cairo', page: '2' });
    expect(fields).toEqual([]);
    expect(dto).toMatchObject({ q: 'food', tag: 'cairo', page: 2 });
  });
});
