import { Equals } from 'class-validator';

export class DeactivateAccountDto {
  /** Must be true: the explicit confirmation required by ACC-12. */
  @Equals(true, { message: 'confirm must be true to deactivate the account' })
  confirm!: boolean;
}
