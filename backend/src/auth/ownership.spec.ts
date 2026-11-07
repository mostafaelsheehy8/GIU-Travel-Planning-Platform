import { ForbiddenException } from '@nestjs/common';
import { ProviderType, Role } from '../users/user.enums';
import {
  assertOwnerOrThrow,
  assertProviderModeratorOrThrow,
} from './ownership';

const user = { id: 'u1', role: Role.USER };
const admin = { id: 'a1', role: Role.ADMIN };
const moderator = {
  id: 'm1',
  role: Role.HOTEL_MODERATOR,
  assignedProvider: { type: ProviderType.HOTEL, id: 'h1' },
};

describe('assertOwnerOrThrow (ACC-11)', () => {
  it('allows the owner', () => {
    expect(() => assertOwnerOrThrow(user, 'u1')).not.toThrow();
  });

  it('rejects another user', () => {
    expect(() => assertOwnerOrThrow(user, 'u2')).toThrow(ForbiddenException);
  });

  it('rejects an admin unless the caller allows admins', () => {
    expect(() => assertOwnerOrThrow(admin, 'u1')).toThrow(ForbiddenException);
    expect(() =>
      assertOwnerOrThrow(admin, 'u1', { allowAdmin: true }),
    ).not.toThrow();
  });
});

describe('assertProviderModeratorOrThrow', () => {
  it('allows the assigned provider only', () => {
    expect(() =>
      assertProviderModeratorOrThrow(moderator, ProviderType.HOTEL, 'h1'),
    ).not.toThrow();
    expect(() =>
      assertProviderModeratorOrThrow(moderator, ProviderType.HOTEL, 'h2'),
    ).toThrow(ForbiddenException);
    expect(() =>
      assertProviderModeratorOrThrow(moderator, ProviderType.AIRLINE, 'h1'),
    ).toThrow(ForbiddenException);
  });

  it('rejects accounts with no assigned provider', () => {
    expect(() =>
      assertProviderModeratorOrThrow(user, ProviderType.HOTEL, 'h1'),
    ).toThrow(ForbiddenException);
  });
});
