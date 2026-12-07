"use client";

import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { useState } from "react";
import { Button } from "@/components/ui/button";

const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";

/** False while .env.local still has no real test key (the example's placeholder). */
export const stripeConfigured = /^pk_(test|live)_/.test(PUBLISHABLE_KEY) && PUBLISHABLE_KEY !== "pk_test_replace_me";

// Loaded once per page load, and only when a key is set.
let stripePromise: Promise<Stripe | null> | null = null;
function getStripe() {
  stripePromise ??= loadStripe(PUBLISHABLE_KEY);
  return stripePromise;
}

/**
 * PAY-01: the card form. Card details go from the browser straight to Stripe
 * (Payment Element) and never reach our API. `onConfirmed` runs when Stripe
 * accepts the payment; the booking is confirmed later by the webhook, so the
 * page then waits for the payment status.
 */
export function CardStep({
  clientSecret,
  label,
  disabled,
  onConfirmed,
  onDeclined,
}: {
  clientSecret: string;
  /** e.g. "Pay $250.00". */
  label: string;
  /** The hold ended. */
  disabled: boolean;
  onConfirmed: () => void;
  onDeclined: (message: string) => void;
}) {
  return (
    // key: a new client secret (after a retry) needs a fresh Elements group.
    <Elements key={clientSecret} stripe={getStripe()} options={{ clientSecret, appearance: { theme: "stripe" } }}>
      <CardForm label={label} disabled={disabled} onConfirmed={onConfirmed} onDeclined={onDeclined} />
    </Elements>
  );
}

function CardForm({
  label,
  disabled,
  onConfirmed,
  onDeclined,
}: {
  label: string;
  disabled: boolean;
  onConfirmed: () => void;
  onDeclined: (message: string) => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements || disabled) return;
    setPending(true);
    const { error, paymentIntent } = await stripe.confirmPayment({
      elements,
      // Only used by redirect-based methods (e.g. some 3-D Secure flows):
      // Stripe brings the user back here with ?redirect_status=…
      confirmParams: { return_url: window.location.href },
      redirect: "if_required",
    });
    setPending(false);
    if (error) {
      onDeclined(error.message ?? "The payment could not be completed.");
    } else if (paymentIntent && (paymentIntent.status === "succeeded" || paymentIntent.status === "processing")) {
      onConfirmed();
    } else {
      onDeclined("The payment was not completed. Please try again.");
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <PaymentElement onReady={() => setReady(true)} />
      <Button type="submit" disabled={!stripe || !ready || pending || disabled} className="w-full sm:w-fit">
        {pending ? "Processing…" : label}
      </Button>
    </form>
  );
}
