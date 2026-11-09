import { applyDecorators } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { ErrorResponseDto } from './error-response.dto';

/** Documents an endpoint's failures in Swagger, as { status: description }. */
export function ApiErrors(errors: Record<number, string>): MethodDecorator {
  return applyDecorators(
    ...Object.entries(errors).map(([status, description]) =>
      ApiResponse({
        status: Number(status),
        description,
        type: ErrorResponseDto,
      }),
    ),
  );
}

export const NOT_LOGGED_IN = 'Not logged in or session expired';
export const NOT_ADMIN = 'Not an admin, or a password change is required';
export const NOT_INTEGRATED = "Depends on a module that isn't integrated yet";
