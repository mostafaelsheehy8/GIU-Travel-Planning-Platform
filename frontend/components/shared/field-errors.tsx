import { ApiError } from "@/lib/api/errors";

/**
 * GEN-02: the API's field-level validation messages under an input.
 *
 * The API sends `details: [{ field, messages }]` on a 400. Pass either the
 * messages directly (same props as `components/forms/field-error.tsx`, so it
 * can replace it) or the caught error plus the field name.
 *
 *   <Input id="email" aria-invalid={!!fieldMessages(error, "email")} aria-describedby="email-error" />
 *   <FieldErrors id="email-error" error={error} field="email" />
 */
export function FieldErrors({
  id,
  messages,
  error,
  field,
}: {
  /** Put the same id in the input's `aria-describedby`. */
  id: string;
  messages?: string[];
  /** A thrown value; only an ApiError with `details` shows anything. */
  error?: unknown;
  /** The DTO field name, as the API names it (for nested fields, e.g. `address.city`). */
  field?: string;
}) {
  const list = messages ?? (field ? fieldMessages(error, field) : undefined);
  if (!list?.length) return null;
  return (
    <p id={id} role="alert" className="text-sm text-destructive">
      {list.join(" ")}
    </p>
  );
}

/** The messages the API gave for one field, or undefined. Use for `aria-invalid`. */
export function fieldMessages(error: unknown, field: string): string[] | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const messages = error.fieldErrors[field];
  return messages?.length ? messages : undefined;
}
