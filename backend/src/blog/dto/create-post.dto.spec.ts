import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePostDto } from './create-post.dto';

async function run(plain: Record<string, unknown>) {
  const dto = plainToInstance(CreatePostDto, plain);
  const errors = await validate(dto);
  return { dto, fields: errors.map((error) => error.property) };
}

const valid = {
  title: 'Three days in Cairo',
  body: 'We visited the pyramids.',
};

describe('CreatePostDto', () => {
  it('accepts a title and a body', async () => {
    const { fields } = await run(valid);
    expect(fields).toEqual([]);
  });

  it('rejects a missing title or body', async () => {
    expect((await run({ body: 'x' })).fields).toEqual(['title']);
    expect((await run({ title: 'x' })).fields).toEqual(['body']);
  });

  it('rejects a title or body that is only spaces', async () => {
    expect((await run({ ...valid, title: '   ' })).fields).toEqual(['title']);
    expect((await run({ ...valid, body: '\n  ' })).fields).toEqual(['body']);
  });

  it('trims the title and body', async () => {
    const { dto } = await run({ title: '  Cairo  ', body: ' text ' });
    expect(dto.title).toBe('Cairo');
    expect(dto.body).toBe('text');
  });

  it('allows a title of 150 characters but not 151', async () => {
    expect((await run({ ...valid, title: 'x'.repeat(150) })).fields).toEqual(
      [],
    );
    expect((await run({ ...valid, title: 'x'.repeat(151) })).fields).toEqual([
      'title',
    ]);
  });

  it('allows a body of 20000 characters but not 20001', async () => {
    expect((await run({ ...valid, body: 'x'.repeat(20000) })).fields).toEqual(
      [],
    );
    expect((await run({ ...valid, body: 'x'.repeat(20001) })).fields).toEqual([
      'body',
    ]);
  });

  it('allows 5 tags but not 6 (BLG-08)', async () => {
    const five = ['a', 'b', 'c', 'd', 'e'];
    expect((await run({ ...valid, tags: five })).fields).toEqual([]);
    expect((await run({ ...valid, tags: [...five, 'f'] })).fields).toEqual([
      'tags',
    ]);
  });

  it('allows a tag of 30 characters but not 31 (BLG-08)', async () => {
    expect((await run({ ...valid, tags: ['x'.repeat(30)] })).fields).toEqual(
      [],
    );
    expect((await run({ ...valid, tags: ['x'.repeat(31)] })).fields).toEqual([
      'tags',
    ]);
  });

  it('normalises tags before counting them', async () => {
    const { dto, fields } = await run({
      ...valid,
      tags: [' Cairo ', 'cairo', 'FOOD', 'a', 'b', 'c'],
    });
    expect(fields).toEqual([]);
    expect(dto.tags).toEqual(['cairo', 'food', 'a', 'b', 'c']);
  });

  it('rejects tags that are not a list of strings', async () => {
    expect((await run({ ...valid, tags: 'food' })).fields).toEqual(['tags']);
    expect((await run({ ...valid, tags: [1, 2] })).fields).toEqual(['tags']);
    expect((await run({ ...valid, tags: null })).fields).toEqual(['tags']);
  });

  it('accepts DRAFT and PUBLISHED and rejects other statuses', async () => {
    expect((await run({ ...valid, status: 'DRAFT' })).fields).toEqual([]);
    expect((await run({ ...valid, status: 'PUBLISHED' })).fields).toEqual([]);
    expect((await run({ ...valid, status: 'ARCHIVED' })).fields).toEqual([
      'status',
    ]);
  });
});
