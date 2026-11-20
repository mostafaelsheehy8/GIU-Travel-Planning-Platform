import { Transform } from 'class-transformer';
import { Equals, IsEmail, IsNotEmpty, IsString } from 'class-validator';
import { normalizeEmail, trim } from '../../common/transforms';
import { IsValidPassword } from '../password';

export class RegisterDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  name!: string;

  @Transform(normalizeEmail)
  @IsEmail()
  email!: string;

  /** At least 8 characters, including one letter and one digit. */
  @IsValidPassword()
  password!: string;

  /** Must be true: the terms-and-privacy consent required by ACC-01. */
  @Equals(true, { message: 'terms and privacy consent is required' })
  consent!: boolean;
}

export class LoginDto {
  @Transform(normalizeEmail)
  @IsEmail()
  email!: string;

  @IsString()
  @IsNotEmpty()
  password!: string;
}

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty()
  currentPassword!: string;

  /** At least 8 characters, including one letter and one digit. */
  @IsValidPassword()
  newPassword!: string;
}

export class VerifyEmailDto {
  /** The token from the emailed verification link. */
  @IsString()
  @IsNotEmpty()
  token!: string;
}

export class ForgotPasswordDto {
  @Transform(normalizeEmail)
  @IsEmail()
  email!: string;
}

export class ResetPasswordDto {
  /** The token from the emailed reset link. */
  @IsString()
  @IsNotEmpty()
  token!: string;

  /** At least 8 characters, including one letter and one digit. */
  @IsValidPassword()
  newPassword!: string;
}
