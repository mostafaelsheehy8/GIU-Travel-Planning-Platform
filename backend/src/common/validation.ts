import { BadRequestException, ValidationError } from '@nestjs/common';
import { ValidateIf } from 'class-validator';
import { ValidationErrorDetail } from './error-response.dto';

/**
 * The field may be left out, but null is still validated. @IsOptional() would
 * let null through and overwrite a stored value.
 */
export const IsOmittable = () =>
  ValidateIf((_object, value: unknown) => value !== undefined);

function toDetails(
  errors: ValidationError[],
  parent = '',
): ValidationErrorDetail[] {
  return errors.flatMap((error) => {
    const field = parent ? `${parent}.${error.property}` : error.property;
    const own = Object.values(error.constraints ?? {});
    return [
      ...(own.length > 0 ? [{ field, messages: own }] : []),
      ...toDetails(error.children ?? [], field),
    ];
  });
}

/** Gives each message its field, so clients can show it inline (ACC-01, GEN-02). */
export function validationException(
  errors: ValidationError[],
): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message: 'Validation failed',
    error: 'Bad Request',
    details: toDetails(errors),
  });
}
