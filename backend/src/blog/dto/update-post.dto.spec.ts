import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdatePostDto } from './update-post.dto';

async function run(plain: Record<string, unknown>) {
  const dto = plainToInstance(UpdatePostDto, plain);
  const errors = await validate(dto);
  return { dto, fields: errors.map((error) => error.property) };
}

describe('UpdatePostDto', () => {
  it('accepts an empty body, because every field is optional', async () => {
    expect((await run({})).fields).toEqual([]);
  });

  it('accepts a single changed field', async () => {
    expect((await run({ title: 'New title' })).fields).toEqual([]);
    expect((await run({ status: 'PUBLISHED' })).fields).toEqual([]);
  });

  it('rejects an empty or null title and body', async () => {
    expect((await run({ title: '  ' })).fields).toEqual(['title']);
    expect((await run({ title: null })).fields).toEqual(['title']);
    expect((await run({ body: '' })).fields).toEqual(['body']);
    expect((await run({ body: null })).fields).toEqual(['body']);
  });

  it('allows clearing all tags with an empty list', async () => {
    const { dto, fields } = await run({ tags: [] });
    expect(fields).toEqual([]);
    expect(dto.tags).toEqual([]);
  });

  it('rejects null tags and more than 5 tags', async () => {
    expect((await run({ tags: null })).fields).toEqual(['tags']);
    expect(
      (await run({ tags: ['a', 'b', 'c', 'd', 'e', 'f'] })).fields,
    ).toEqual(['tags']);
  });

  it('rejects a tag longer than 30 characters', async () => {
    expect((await run({ tags: ['x'.repeat(31)] })).fields).toEqual(['tags']);
  });

  it('rejects an unknown status', async () => {
    expect((await run({ status: 'ARCHIVED' })).fields).toEqual(['status']);
  });
});
