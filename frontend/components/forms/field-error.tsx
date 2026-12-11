/**
 * Minimal field error used by the base auth forms. Member 6 replaces or
 * extends this with the shared GEN-02 component; keep the same props.
 */
export function FieldError({ id, messages }: { id: string; messages?: string[] }) {
  if (!messages?.length) return null;
  return (
    <p id={id} role="alert" className="text-sm text-destructive">
      {messages.join(" ")}
    </p>
  );
}
