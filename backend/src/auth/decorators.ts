import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import { CurrentUserDto } from '../users/dto/current-user.dto';
import { Role } from '../users/user.enums';

export const IS_PUBLIC_KEY = 'auth:isPublic';
export const OPTIONAL_AUTH_KEY = 'auth:optional';
export const ROLES_KEY = 'auth:roles';
export const ALLOW_PENDING_PASSWORD_KEY = 'auth:allowPendingPassword';

/** Every route requires login by default; this opens one to guests. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Open to guests, but @CurrentUser() is set when a valid session is present, for
 * pages that differ by viewer (such as hidden content shown to its author).
 */
export const OptionalAuth = () => SetMetadata(OPTIONAL_AUTH_KEY, true);

/** Restricts a route to the given roles. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Keeps a route reachable while a temporary password is still in use. */
export const AllowPendingPasswordChange = () =>
  SetMetadata(ALLOW_PENDING_PASSWORD_KEY, true);

export interface AuthenticatedUser extends CurrentUserDto {
  sessionId: string;
}

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthenticatedUser =>
    ctx.switchToHttp().getRequest().user,
);
