import { AccountStatus, Role } from '../users/user.enums';
import { PostStatus } from './blog.enums';

/**
 * True when anybody, including a guest, can see the post: it is Published, not
 * hidden, and its author is not deactivated. Comments and likes are only
 * allowed on such posts (BLG-05, BLG-06).
 */
export function isPubliclyVisible(
  post: { status: PostStatus; hiddenAt?: Date | null },
  authorStatus: AccountStatus,
): boolean {
  return (
    post.status === PostStatus.PUBLISHED &&
    !post.hiddenAt &&
    authorStatus !== AccountStatus.DEACTIVATED
  );
}

/**
 * Who may open a single post (BLG-02, GEN-10, ACC-12, ACC-16):
 * - a Draft is private to its author;
 * - a hidden post is visible only to its author and to admins;
 * - posts of a deactivated author are hidden from everyone but admins;
 * - everything else is public, including posts of suspended authors.
 */
export function canViewPost(
  post: {
    status: PostStatus;
    hiddenAt?: Date | null;
    authorId: { toString(): string };
  },
  authorStatus: AccountStatus,
  viewer?: { id: string; role: Role } | null,
): boolean {
  const isAuthor = viewer != null && viewer.id === post.authorId.toString();
  const isAdmin = viewer?.role === Role.ADMIN;

  if (post.status === PostStatus.DRAFT) return isAuthor;
  if (post.hiddenAt) return isAuthor || isAdmin;
  if (authorStatus === AccountStatus.DEACTIVATED) return isAdmin;
  return true;
}
