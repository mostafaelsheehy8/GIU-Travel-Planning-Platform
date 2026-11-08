import { PostStatus } from './blog.enums';
import { toPostDto, toPostSummaryDto } from './post.mapper';
import { BlogPostDocument } from './schemas/blog-post.schema';

function stubPost(overrides: Record<string, unknown> = {}): BlogPostDocument {
  return {
    id: 'post1',
    title: 'Cairo',
    body: 'Text',
    status: PostStatus.PUBLISHED,
    tags: ['cairo'],
    images: [
      {
        _id: { toString: () => 'img1' },
        url: '/uploads/a.png',
        filename: 'a.png',
        mimeType: 'image/png',
        size: 1234,
      },
    ],
    likeCount: 2,
    commentCount: 3,
    publishedAt: new Date('2026-01-02T00:00:00Z'),
    hiddenAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-03T00:00:00Z'),
    ...overrides,
  } as unknown as BlogPostDocument;
}

describe('toPostDto', () => {
  const author = { id: 'user1', name: 'Ali' };

  it('maps every field the post page needs', () => {
    expect(toPostDto(stubPost(), author)).toEqual({
      id: 'post1',
      author,
      title: 'Cairo',
      body: 'Text',
      status: PostStatus.PUBLISHED,
      tags: ['cairo'],
      images: [
        {
          id: 'img1',
          url: '/uploads/a.png',
          mimeType: 'image/png',
          size: 1234,
        },
      ],
      likeCount: 2,
      commentCount: 3,
      publishedAt: new Date('2026-01-02T00:00:00Z'),
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-03T00:00:00Z'),
      hidden: false,
    });
  });

  it('marks a hidden post', () => {
    const post = stubPost({ hiddenAt: new Date() });
    expect(toPostDto(post, author).hidden).toBe(true);
  });

  it('keeps a null publish date for a draft', () => {
    const draft = stubPost({ status: PostStatus.DRAFT, publishedAt: null });
    expect(toPostDto(draft, author).publishedAt).toBeNull();
  });
});

describe('toPostSummaryDto', () => {
  it('maps the fields of the author post list (BLG-03)', () => {
    expect(toPostSummaryDto(stubPost())).toEqual({
      id: 'post1',
      title: 'Cairo',
      status: PostStatus.PUBLISHED,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      publishedAt: new Date('2026-01-02T00:00:00Z'),
      likeCount: 2,
      commentCount: 3,
      hidden: false,
    });
  });

  it('shows drafts with no publish date', () => {
    const draft = stubPost({ status: PostStatus.DRAFT, publishedAt: null });
    expect(toPostSummaryDto(draft).publishedAt).toBeNull();
  });
});
