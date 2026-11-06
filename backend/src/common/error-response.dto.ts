export class ValidationErrorDetail {
  field!: string;
  messages!: string[];
}

/** Proposed shared error shape; see docs/api/API-CONTRACTS.md section 2. */
export class ErrorResponseDto {
  statusCode!: number;
  message!: string;
  error!: string;
  /** Present on validation failures. */
  details?: ValidationErrorDetail[];
}
