import { Transform, Type } from 'class-transformer';
import {
  IsDate,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { IsValidPassword } from '../../auth/password';
import { normalizeEmail, trim } from '../../common/transforms';
import {
  BOOKING_STATUSES,
  BookingStatus,
  BookingType,
} from '../../integration/integration.ports';
import { AccountStatus, Role } from '../../users/user.enums';

export const MODERATOR_ROLES = [
  Role.HOTEL_MODERATOR,
  Role.AIRLINE_MODERATOR,
] as const;

class PageQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}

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
