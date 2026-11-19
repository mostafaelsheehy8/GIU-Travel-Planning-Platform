import { toCommentDto } from './comment.mapper';
import { BlogCommentDocument } from './schemas/blog-comment.schema';

function stubComment(overrides: Record<string, unknown> = {}) {
  return {
    id: 'c1',
    postId: { toString: () => 'p1' },
    content: 'Nice trip',
    hiddenAt: null,
    createdAt: new Date('2026-03-01T00:00:00Z'),
    updatedAt: new Date('2026-03-02T00:00:00Z'),
    ...overrides,
  } as unknown as BlogCommentDocument;
}

describe('toCommentDto', () => {
  it('maps the fields of a comment', () => {
    const author = { id: 'u1', name: 'Ali' };
    expect(toCommentDto(stubComment(), author)).toEqual({
      id: 'c1',
      postId: 'p1',
      author,
      content: 'Nice trip',
      createdAt: new Date('2026-03-01T00:00:00Z'),
      updatedAt: new Date('2026-03-02T00:00:00Z'),
      hidden: false,
    });
  });

  it('marks a hidden comment', () => {
    const hidden = stubComment({ hiddenAt: new Date() });
    expect(toCommentDto(hidden, { id: 'u1', name: 'Ali' }).hidden).toBe(true);
  });

  it('keeps the "Deleted user" author as given', () => {
    const dto = toCommentDto(stubComment(), { id: null, name: 'Deleted user' });
    expect(dto.author).toEqual({ id: null, name: 'Deleted user' });
  });
});
