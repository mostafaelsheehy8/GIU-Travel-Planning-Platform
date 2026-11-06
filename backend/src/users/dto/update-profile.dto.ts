import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, Matches } from 'class-validator';
import { trim } from '../../common/transforms';

export class UpdateProfileDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  name?: string;

  /** Digits with an optional leading +, spaces or dashes (assumed format). */
  @IsOptional()
  @Transform(trim)
  @Matches(/^\+?[0-9][0-9 -]{5,18}[0-9]$/, {
    message: 'phone must be a valid phone number',
  })
  phone?: string;

  /** Currency code from the supported-currency list (Countries.csv). */
  @IsOptional()
  @Matches(/^[A-Z]{3}$/, {
    message: 'preferredCurrency must be a 3-letter currency code',
  })
  preferredCurrency?: string;
}
