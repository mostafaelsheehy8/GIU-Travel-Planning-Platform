import { AccountStatus, Role } from '../users/user.enums';
import { PostStatus } from './blog.enums';
import { canViewPost, isPubliclyVisible } from './post-visibility';

const AUTHOR_ID = 'author1';
const author = { id: AUTHOR_ID, role: Role.USER };
const other = { id: 'other1', role: Role.USER };
const admin = { id: 'admin1', role: Role.ADMIN };

function post(overrides: { status?: PostStatus; hiddenAt?: Date | null } = {}) {
  return {
    status: PostStatus.PUBLISHED,
    hiddenAt: null,
    authorId: { toString: () => AUTHOR_ID },
    ...overrides,
  };
}

describe('isPubliclyVisible', () => {
  it('is true for a published post of an active or suspended author', () => {
    expect(isPubliclyVisible(post(), AccountStatus.ACTIVE)).toBe(true);
    expect(isPubliclyVisible(post(), AccountStatus.SUSPENDED)).toBe(true);
  });

  it('is false for a draft, a hidden post or a deactivated author', () => {
    expect(
      isPubliclyVisible(
        post({ status: PostStatus.DRAFT }),
        AccountStatus.ACTIVE,
      ),
    ).toBe(false);
    expect(
      isPubliclyVisible(post({ hiddenAt: new Date() }), AccountStatus.ACTIVE),
    ).toBe(false);
    expect(isPubliclyVisible(post(), AccountStatus.DEACTIVATED)).toBe(false);
  });
});

describe('canViewPost', () => {
  describe('a published post', () => {
    it('is public, even for guests', () => {
      expect(canViewPost(post(), AccountStatus.ACTIVE, undefined)).toBe(true);
      expect(canViewPost(post(), AccountStatus.ACTIVE, null)).toBe(true);
      expect(canViewPost(post(), AccountStatus.ACTIVE, other)).toBe(true);
    });

    it('stays public when its author is suspended (ACC-16)', () => {
      expect(canViewPost(post(), AccountStatus.SUSPENDED, undefined)).toBe(
        true,
      );
    });
  });

  describe('a draft', () => {
    const draft = post({ status: PostStatus.DRAFT });

    it('is private to its author', () => {
      expect(canViewPost(draft, AccountStatus.ACTIVE, author)).toBe(true);
      expect(canViewPost(draft, AccountStatus.ACTIVE, other)).toBe(false);
      expect(canViewPost(draft, AccountStatus.ACTIVE, undefined)).toBe(false);
    });

    it('is not shown to admins', () => {
      expect(canViewPost(draft, AccountStatus.ACTIVE, admin)).toBe(false);
    });
  });

  describe('a hidden post (GEN-10)', () => {
    const hidden = post({ hiddenAt: new Date() });

    it('is visible to its author and to admins only', () => {
      expect(canViewPost(hidden, AccountStatus.ACTIVE, author)).toBe(true);
      expect(canViewPost(hidden, AccountStatus.ACTIVE, admin)).toBe(true);
      expect(canViewPost(hidden, AccountStatus.ACTIVE, other)).toBe(false);
      expect(canViewPost(hidden, AccountStatus.ACTIVE, undefined)).toBe(false);
    });

    it('stays private when it is also a draft', () => {
      const hiddenDraft = post({
        status: PostStatus.DRAFT,
        hiddenAt: new Date(),
      });
      expect(canViewPost(hiddenDraft, AccountStatus.ACTIVE, admin)).toBe(false);
      expect(canViewPost(hiddenDraft, AccountStatus.ACTIVE, author)).toBe(true);
    });
  });

  describe('a post of a deactivated author (ACC-12)', () => {
    it('is visible to admins only', () => {
      const published = post();
      expect(canViewPost(published, AccountStatus.DEACTIVATED, admin)).toBe(
        true,
      );
      expect(canViewPost(published, AccountStatus.DEACTIVATED, other)).toBe(
        false,
      );
      expect(canViewPost(published, AccountStatus.DEACTIVATED, undefined)).toBe(
        false,
      );
    });
  });
});
