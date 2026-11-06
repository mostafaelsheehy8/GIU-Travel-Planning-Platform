import { ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { ProviderType, Role } from '../users/user.enums';

type Id = string | Types.ObjectId;
interface Actor {
  id: string;
  role: Role;
  assignedProvider?: { type: ProviderType; id: string };
}

/**
 * ACC-11: only the owner may continue. Pass allowAdmin only where the
 * requirements let admins read (ACC-17 bookings), not for private itineraries.
 */
export function assertOwnerOrThrow(
  actor: Actor,
  ownerId: Id,
  options: { allowAdmin?: boolean } = {},
): void {
  if (actor.id === ownerId.toString()) return;
  if (options.allowAdmin && actor.role === Role.ADMIN) return;
  throw new ForbiddenException('You do not have access to this resource');
}

/** Moderators may manage only their assigned hotel or airline. */
export function assertProviderModeratorOrThrow(
  actor: Actor,
  type: ProviderType,
  providerId: Id,
): void {
  const assigned = actor.assignedProvider;
  if (assigned?.type === type && assigned.id === providerId.toString()) return;
  throw new ForbiddenException('You do not manage this provider');
}
