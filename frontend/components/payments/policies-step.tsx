"use client";

import { useId, useState } from "react";
import { FieldErrors } from "@/components/shared/field-errors";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { extraBagsText } from "./policy-text";
import type { BookingPolicies, ProviderPolicy } from "./types";

/**
 * PAY-02: the provider policies, shown before payment, with a required
 * acceptance checkbox. Payment stays blocked until the API records it.
 */
export function PoliciesStep({
  policies,
  onAccepted,
  onBlocked,
}: {
  policies: BookingPolicies;
  onAccepted: (updated: BookingPolicies) => void;
  /** 409: the booking is no longer awaiting payment, or its hold ended. */
  onBlocked: (message: string) => void;
}) {
  const [checked, setChecked] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const checkboxId = useId();

  async function accept(e: React.FormEvent) {
    e.preventDefault();
    if (!checked) return;
    setPending(true);
    setError(null);
    try {
      const updated = await apiFetch<BookingPolicies>(
        `/api/bookings/${policies.bookingType}/${policies.bookingId}/accept-policies`,
        { method: "POST", json: { accepted: true } },
      );
      onAccepted(updated);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) onBlocked(err.message);
      else setError(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={accept} className="grid gap-5">
      <div className="grid gap-4">
        {policies.policies.map((p) => (
          <PolicyCard key={p.providerId} policy={p} isFlight={policies.bookingType === "flight"} />
        ))}
      </div>

      {error !== null && !(error instanceof ApiError && error.details.length > 0) && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {errorMessage(error)}
        </p>
      )}

      <div className="grid gap-1.5">
        {/* An explicit id + htmlFor, so screen readers name the box by this text, not "on". */}
        <div className="flex items-start gap-3 text-sm">
          <input
            id={checkboxId}
            type="checkbox"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
            aria-describedby="accepted-error"
            className="mt-0.5 size-4 accent-primary"
            required
          />
          <label htmlFor={checkboxId}>
            I have read and accept the {policies.policies.length > 1 ? "policies" : "policy"} above, including the
            cancellation and refund rules.
          </label>
        </div>
        <FieldErrors id="accepted-error" error={error} field="accepted" />
      </div>

      <Button type="submit" disabled={!checked || pending} className="w-full sm:w-fit">
        {pending ? "Saving…" : "Accept and continue to payment"}
      </Button>
    </form>
  );
}

function PolicyCard({ policy, isFlight }: { policy: ProviderPolicy; isFlight: boolean }) {
  const tiers = [...policy.cancellationTiers].sort((a, b) => b.daysBefore - a.daysBefore);
  return (
    <section className="grid gap-3 rounded-xl border p-4" aria-labelledby={`policy-${policy.providerId}`}>
      <h2 id={`policy-${policy.providerId}`} className="font-semibold">
        {policy.providerName}
      </h2>

      <div className="grid gap-1">
        <h3 className="text-sm font-medium">Cancellation and refunds</h3>
        {tiers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No cancellation tiers are set.</p>
        ) : (
          <ul className="list-disc pl-5 text-sm text-muted-foreground">
            {tiers.map((t) => (
              <li key={t.daysBefore}>
                Cancel {t.daysBefore === 0 ? "any time before" : `at least ${t.daysBefore} day${t.daysBefore === 1 ? "" : "s"} before`}:{" "}
                {t.refundPercent}% refund
              </li>
            ))}
          </ul>
        )}
      </div>

      {(isFlight || policy.baggage) && (
        <div className="grid gap-1">
          <h3 className="text-sm font-medium">Baggage</h3>
          <ul className="list-disc pl-5 text-sm text-muted-foreground">
            {policy.baggage && (
              <li>
                {policy.baggage.freeBags} free bag{policy.baggage.freeBags === 1 ? "" : "s"}, up to {policy.baggage.maxWeightKg} kg each
              </li>
            )}
            <li>{extraBagsText(policy.baggage)}</li>
          </ul>
        </div>
      )}

      {(policy.checkInTime || policy.checkOutTime) && (
        <div className="grid gap-1">
          <h3 className="text-sm font-medium">Check-in and check-out</h3>
          <ul className="list-disc pl-5 text-sm text-muted-foreground">
            {policy.checkInTime && <li>Check-in from {policy.checkInTime}</li>}
            {policy.checkOutTime && <li>Check-out by {policy.checkOutTime}</li>}
          </ul>
        </div>
      )}
    </section>
  );
}
