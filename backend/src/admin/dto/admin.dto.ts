import { Transform, Type } from 'class-transformer';
import {
  IsDate,
  IsEmail,
  IsEnum,
  IsIn,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { IsValidPassword } from '../../auth/password';
import { PageQueryDto } from '../../common/pagination';
import { normalizeEmail, trim } from '../../common/transforms';
import {
  BOOKING_STATUSES,
  BookingStatus,
  BookingType,
} from '../../integration/integration.ports';
import { AccountStatus, ProviderType, Role } from '../../users/user.enums';

export const MODERATOR_ROLES = [
  Role.HOTEL_MODERATOR,
  Role.AIRLINE_MODERATOR,
] as const;

export class CreateModeratorDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  name!: string;

  @Transform(normalizeEmail)
  @IsEmail()
  email!: string;

  @IsIn(MODERATOR_ROLES)
  role!: Role;

  /** The hotel or airline this moderator manages, matching the role. */
  @IsMongoId()
  providerId!: string;

  /** Must follow the password rules. Replaced by the moderator at first login. */
  @IsValidPassword()
  temporaryPassword!: string;
}

export class ResetPasswordDto {
  /** Must follow the password rules. Replaced by the user at next login. */
  @IsValidPassword()
  temporaryPassword!: string;
}

export class ListAccountsQueryDto extends PageQueryDto {
  /** Matches anywhere in the name or email, ignoring case. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @IsOptional()
  @IsEnum(AccountStatus)
  status?: AccountStatus;
}

export class ListBookingsQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['flight', 'hotel'])
  type?: BookingType;

  @IsOptional()
  @IsIn(BOOKING_STATUSES)
  status?: BookingStatus;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}

export class AdminAccountDto {
  id!: string;
  name!: string;
  email!: string;
  role!: Role;
  status!: AccountStatus;
  registrationDate!: Date;
}

export class AccountsPageDto {
  data!: AdminAccountDto[];
  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}

/** ACC-13, ACC-15: `GET /api/admin/providers`. */
export class ListProvidersQueryDto extends PageQueryDto {
  @IsEnum(ProviderType)
  type!: ProviderType;

  /** Part of the name, ignoring case. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(['active', 'inactive'])
  status?: 'active' | 'inactive';
}

export class AdminProviderDto {
  type!: ProviderType;
  id!: string;
  name!: string;
  isActive!: boolean;
  /** The airline's code, or the hotel's "city, country". */
  detail!: string;
}

export class ProvidersPageDto {
  data!: AdminProviderDto[];
  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}
