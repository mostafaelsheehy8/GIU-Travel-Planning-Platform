import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateCommentDto, UpdateCommentDto } from './comment-request.dto';

async function run(plain: Record<string, unknown>) {
  const dto = plainToInstance(CreateCommentDto, plain);
  const errors = await validate(dto);
  return { dto, fields: errors.map((error) => error.property) };
}

describe('CreateCommentDto', () => {
  it('accepts normal text', async () => {
    expect((await run({ content: 'Great post!' })).fields).toEqual([]);
  });

  it('trims the text', async () => {
    expect((await run({ content: '  hello  ' })).dto.content).toBe('hello');
  });

  it('rejects missing, empty and whitespace-only text (BLG-05)', async () => {
    expect((await run({})).fields).toEqual(['content']);
    expect((await run({ content: '' })).fields).toEqual(['content']);
    expect((await run({ content: '  \n ' })).fields).toEqual(['content']);
  });

  it('allows 500 characters but not 501 (BLG-05)', async () => {
    expect((await run({ content: 'x'.repeat(500) })).fields).toEqual([]);
    expect((await run({ content: 'x'.repeat(501) })).fields).toEqual([
      'content',
    ]);
  });

  it('counts the trimmed text, not the spaces around it', async () => {
    expect((await run({ content: ` ${'x'.repeat(500)} ` })).fields).toEqual([]);
  });

  it('rejects text that is not a string', async () => {
    expect((await run({ content: 5 })).fields).toEqual(['content']);
    expect((await run({ content: null })).fields).toEqual(['content']);
  });
});

describe('UpdateCommentDto', () => {
  it('follows the same rules (BLG-07)', async () => {
    const good = plainToInstance(UpdateCommentDto, { content: 'edited' });
    expect(await validate(good)).toHaveLength(0);
    const bad = plainToInstance(UpdateCommentDto, { content: '  ' });
    expect(await validate(bad)).toHaveLength(1);
  });
});
