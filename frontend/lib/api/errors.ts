import { friendlyMessages } from "./field-messages";
import type { ErrorBody, FieldErrorDetail } from "./types";

/**
 * Thrown by apiFetch and serverFetch for any non-2xx response. `fieldErrors`
 * maps a field name to its messages, for showing them next to the input.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly details: FieldErrorDetail[];

  constructor(status: number, body: Partial<ErrorBody> | null) {
    super(body?.message ?? `Request failed (${status})`);
    this.name = "ApiError";
    this.status = status;
    // Worded for users here, once, so every form shows the same sentences (GEN-02).
    this.details = (body?.details ?? []).map((d) => ({ ...d, messages: friendlyMessages(d.field, d.messages) }));
  }

  get fieldErrors(): Record<string, string[]> {
    return Object.fromEntries(this.details.map((d) => [d.field, d.messages]));
  }
}

const NETWORK_ERROR = "We couldn't reach the server. Check your connection and try again.";

/**
 * The message to show above a form for any thrown value. When the API named
 * the fields, those messages are shown next to the inputs instead.
 */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.details.length > 0) {
    return "Check the highlighted fields.";
  }
  if (error instanceof ApiError) return error.message;
  // fetch rejects with a TypeError when the API cannot be reached ("fetch
  // failed", "Failed to fetch"): show a sentence a user understands (GEN-16).
  if (error instanceof TypeError) return NETWORK_ERROR;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

export async function toApiError(res: Response): Promise<ApiError> {
  let body: Partial<ErrorBody> | null = null;
  try {
    body = (await res.json()) as Partial<ErrorBody>;
  } catch {
    body = null;
  }
  return new ApiError(res.status, body);
}
