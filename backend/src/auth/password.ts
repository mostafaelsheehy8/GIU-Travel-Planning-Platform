import { applyDecorators } from '@nestjs/common';
import * as argon2 from 'argon2';
import { IsString, Matches, MinLength } from 'class-validator';

/** ACC-01 password rules: at least 8 characters, one letter and one digit. */
export function IsValidPassword(): PropertyDecorator {
  return applyDecorators(
    IsString(),
    MinLength(8, { message: '$property must have at least 8 characters' }),
    Matches(/\p{L}/u, {
      message: '$property must include at least one letter',
    }),
    Matches(/\p{Nd}/u, {
      message: '$property must include at least one digit',
    }),
  );
}

/** argon2 generates a random salt per hash and embeds it in the result (GEN-13). */
export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

export function verifyPassword(
  hash: string,
  password: string,
): Promise<boolean> {
  return argon2.verify(hash, password);
}
