import { Types } from 'mongoose';
import { PostCardRow, toPostCardDto } from './post-card.mapper';

function row(overrides: Partial<PostCardRow> = {}): PostCardRow {
  return {
    _id: new Types.ObjectId('64b7f0c2a1b2c3d4e5f60001'),
    title: 'Cairo',
    body: 'We visited the pyramids.',
    tags: ['cairo'],
    likeCount: 4,
    commentCount: 2,
    publishedAt: new Date('2026-02-01T00:00:00Z'),
    author: {
      _id: new Types.ObjectId('64b7f0c2a1b2c3d4e5f60002'),
      name: 'Ali',
    },
    ...overrides,
  };
}

describe('toPostCardDto', () => {
  it('maps the fields of a list row and leaves out the full body', () => {
    const card = toPostCardDto(row());
    expect(card).toEqual({
      id: '64b7f0c2a1b2c3d4e5f60001',
      title: 'Cairo',
      excerpt: 'We visited the pyramids.',
      author: { id: '64b7f0c2a1b2c3d4e5f60002', name: 'Ali' },
      publishedAt: new Date('2026-02-01T00:00:00Z'),
      tags: ['cairo'],
      likeCount: 4,
      commentCount: 2,
    });
    expect(card).not.toHaveProperty('body');
  });

  it('cuts a long body to an excerpt of at most 150 characters', () => {
    const card = toPostCardDto(row({ body: 'word '.repeat(100) }));
    expect(Array.from(card.excerpt).length).toBeLessThanOrEqual(150);
    expect(card.excerpt.endsWith('…')).toBe(true);
  });
});
