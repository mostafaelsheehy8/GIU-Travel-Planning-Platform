import { AccountStatus, ProviderType, Role } from '../user.enums';
import { UserDocument } from '../schemas/user.schema';

export class ProviderAssignmentDto {
  type!: ProviderType;
  id!: string;
}

/** The current-user contract returned by /auth/me and consumed by all modules. */
export class CurrentUserDto {
  id!: string;
  name!: string;
  email!: string;
  role!: Role;
  status!: AccountStatus;
  mustChangePassword!: boolean;
  /** ACC-02: false until a self-registered user opens the verification link. */
  emailVerified!: boolean;
  phone?: string;
  preferredCurrency?: string;
  assignedProvider?: ProviderAssignmentDto;
  createdAt!: Date;
}

export function toCurrentUser(user: UserDocument): CurrentUserDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    mustChangePassword: user.mustChangePassword,
    emailVerified: user.emailVerifiedAt !== null,
    phone: user.phone,
    preferredCurrency: user.preferredCurrency,
    assignedProvider: user.assignedProvider
      ? {
          type: user.assignedProvider.type,
          id: user.assignedProvider.id.toString(),
        }
      : undefined,
    createdAt: user.createdAt,
  };
}
