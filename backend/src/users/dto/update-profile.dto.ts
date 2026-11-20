import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches, ValidateIf } from 'class-validator';
import { trim } from '../../common/transforms';
import { IsOmittable } from '../../common/validation';

export class UpdateProfileDto {
  @IsOmittable()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  name?: string;

  /**
   * Digits with an optional leading +, spaces or dashes (assumed format).
   * An empty string removes the saved number (ACC-09).
   */
  @IsOmittable()
  @Transform(trim)
  @ValidateIf((dto: UpdateProfileDto) => dto.phone !== '')
  @Matches(/^\+?[0-9][0-9 -]{5,18}[0-9]$/, {
    message: 'phone must be a valid phone number',
  })
  phone?: string;

  /** Currency code from the supported-currency list (Countries.csv). */
  @IsOmittable()
  @Matches(/^[A-Z]{3}$/, {
    message: 'preferredCurrency must be a 3-letter currency code',
  })
  preferredCurrency?: string;
}
