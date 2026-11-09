import { BadRequestException } from '@nestjs/common';

/**
 * A 400 in the shared validation shape, for rules checked after the DTO
 * (reference data, positions, supported currencies), so clients show it next
 * to the field.
 */
export function fieldError(
  field: string,
  message: string,
): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message: 'Validation failed',
    error: 'Bad Request',
    details: [{ field, messages: [message] }],
  });
}
