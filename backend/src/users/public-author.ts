import { AccountStatus } from './user.enums';

export const DELETED_USER_NAME = 'Deleted user';

export interface PublicAuthor {
  id: string | null;
  name: string;
}

interface AuthorRecord {
  id?: string;
  _id?: unknown;
  name: string;
  status: AccountStatus;
}

/**
 * ACC-12, ACC-16: how a content author appears to other users. Deactivated or
 * missing accounts show as "Deleted user"; suspended users keep their name.
 * Works with documents and lean results populated with 'name status'.
 */
export function toPublicAuthor(user?: AuthorRecord | null): PublicAuthor {
  if (!user || user.status === AccountStatus.DEACTIVATED) {
    return { id: null, name: DELETED_USER_NAME };
  }
  return { id: String(user.id ?? user._id), name: user.name };
}
