"use client";

import { Clock, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ErrorState, LoadingState, Spinner, SuccessMessage } from "@/components/shared/feedback";
import { buttonVariants } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { formatDateTime, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CardStep, stripeConfigured } from "./card-step";
import { existingPaymentPath, startPaymentBody } from "./payment-target";
import { PoliciesStep } from "./policies-step";
import type { BookingPolicies, BookingType, Payment, PaymentSession } from "./types";
import { formatCountdown, useCountdown } from "./use-countdown";

/** How long to wait for the webhook to confirm before saying it is slow. */
const POLL_EVERY_MS = 2000;
const POLL_TRIES = 30;

type Stage =
  | { kind: "loading" }
  | { kind: "load-error"; error: unknown }
  | { kind: "policies"; policies: BookingPolicies }
  | { kind: "starting" }
  | { kind: "card"; session: PaymentSession; declined: string | null; retrying: boolean }
  | { kind: "confirming"; paymentId: string }
  | { kind: "paid" }
  | { kind: "slow" }
  | { kind: "blocked"; title: string; message: string };

const isExpiredMessage = (message: string) => /expired|cancelled because the hold/i.test(message);

/**
 * PAY-01 / PAY-02 payment page flow for one booking:
 * policies (accept) -> start or resume the payment -> card (Stripe) ->
 * wait for the webhook to confirm -> back to `returnTo`.
 *
 * With `changeId` (FLT-27 bonus) it pays the fare difference of a pending
 * flight change on a Confirmed booking instead: no policies step (the
 * airline's policies were accepted before the first payment, and the API
 * asks for none), and the payment is the change's own, looked up with
 * `?changeId=`, so the booking's earlier Succeeded payment is never taken
 * for this one.
 */
export function PaymentFlow({
  type,
  id,
  changeId,
  returnTo,
  returnedFromStripe,
}: {
  type: BookingType;
  id: string;
  /** A pending flight change to pay the difference of (already checked by the page). */
  changeId?: string;
  /** Already checked by safeReturnTo. */
  returnTo: string;
  /** Stripe sent the user back after a redirect-based confirmation. */
  returnedFromStripe: boolean;
}) {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>({ kind: "loading" });
  const alive = useRef(true);
  const started = useRef(false);
  const isChange = changeId !== undefined;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const set = useCallback((next: Stage) => {
    if (alive.current) setStage(next);
  }, []);

  const blocked = useCallback(
    (message: string) =>
      set(
        isExpiredMessage(message)
          ? isChange
            ? { kind: "blocked", title: "The hold on this change has expired", message: "It can no longer be paid. Your booking is unchanged; start the change again to try again." }
            : { kind: "blocked", title: "The hold on this booking has expired", message: "It can no longer be paid. Make a new booking to try again." }
          : { kind: "blocked", title: isChange ? "This change can't be paid" : "This booking can't be paid", message },
      ),
    [isChange, set],
  );

  /** Polls the payment until the webhook marks it Succeeded (or it fails). */
  const confirm = useCallback(
    async (paymentId: string, session: PaymentSession | null) => {
      set({ kind: "confirming", paymentId });
      for (let i = 0; i < POLL_TRIES; i++) {
        await new Promise((r) => setTimeout(r, POLL_EVERY_MS));
        if (!alive.current) return;
        try {
          const payment = await apiFetch<Payment>(`/api/payments/${paymentId}`);
          if (payment.status === "Succeeded") {
            set({ kind: "paid" });
            setTimeout(() => {
              router.replace(returnTo);
              router.refresh();
            }, 1500);
            return;
          }
          if (payment.status === "Cancelled") return blocked("The hold expired and the payment was cancelled because the hold ended.");
          if (payment.status === "Failed") {
            if (session) return set({ kind: "card", session, declined: "The payment failed. Check your card details and try again.", retrying: false });
            return blocked("The payment failed.");
          }
        } catch {
          // A network blip while polling: keep waiting.
        }
      }
      set({ kind: "slow" });
    },
    [blocked, returnTo, router, set],
  );

  /** Starts a payment, or resumes the one already started (GET …/payment). */
  const startPayment = useCallback(async () => {
    set({ kind: "starting" });
    if (!stripeConfigured) {
      return set({
        kind: "blocked",
        title: "Payments are not set up",
        message: "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY has no Stripe test key in .env.local.",
      });
    }
    let existing: Payment | null = null;
    try {
      try {
        existing = await apiFetch<Payment>(existingPaymentPath({ type, id, changeId }));
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
      if (existing?.status === "Succeeded") return set({ kind: "paid" });
      if (existing?.status === "Cancelled") return blocked("The payment was cancelled because the hold expired.");
      if (existing && returnedFromStripe) return void confirm(existing.id, null);

      const session = existing
        ? await apiFetch<PaymentSession>(`/api/payments/${existing.id}/retry`, { method: "POST" })
        : await apiFetch<PaymentSession>("/api/payments", { method: "POST", json: startPaymentBody({ type, id, changeId }) });
      set({ kind: "card", session, declined: null, retrying: false });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // Stripe already took the money; only the webhook is still to come.
        if (existing && /being confirmed/i.test(err.message)) return void confirm(existing.id, null);
        return blocked(err.message);
      }
      set({ kind: "load-error", error: err });
    }
  }, [blocked, changeId, confirm, id, returnedFromStripe, set, type]);

  const load = useCallback(async () => {
    set({ kind: "loading" });
    if (isChange) return startPayment();
    try {
      const policies = await apiFetch<BookingPolicies>(`/api/bookings/${type}/${id}/policies`);
      if (policies.acceptedAt) await startPayment();
      else set({ kind: "policies", policies });
    } catch (err) {
      set({ kind: "load-error", error: err });
    }
  }, [id, isChange, set, startPayment, type]);

  useEffect(() => {
    // Once per page: a second run (React's dev double effect) would start a
    // second payment and get "already started".
    if (started.current) return;
    started.current = true;
    void load();
  }, [load]);

  /** After a decline: a fresh client secret for the same payment (PAY-01 retry). */
  async function retry(session: PaymentSession) {
    set({ kind: "card", session, declined: null, retrying: true });
    try {
      const next = await apiFetch<PaymentSession>(`/api/payments/${session.id}/retry`, { method: "POST" });
      set({ kind: "card", session: next, declined: null, retrying: false });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        if (/being confirmed/i.test(err.message)) return void confirm(session.id, session);
        return blocked(err.message);
      }
      set({ kind: "card", session, declined: err instanceof Error ? err.message : "Please try again.", retrying: false });
    }
  }

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6 py-6">
      <header className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{isChange ? "Pay the fare difference" : "Complete your payment"}</h1>
        <p className="text-sm text-muted-foreground">
          {isChange ? "Flight change" : type === "flight" ? "Flight booking" : "Hotel reservation"}
          {!isChange && stage.kind === "policies" && " · Step 1 of 2: accept the policies"}
          {!isChange && stage.kind === "card" && " · Step 2 of 2: pay by card"}
        </p>
      </header>

      <Body stage={stage} type={type} isChange={isChange} returnTo={returnTo} onReload={() => void load()} onStartPayment={() => void startPayment()}
        onBlocked={blocked} onConfirmed={(s) => void confirm(s.id, s)} onRetry={(s) => void retry(s)}
        onDeclined={(s, message) => set({ kind: "card", session: s, declined: message, retrying: false })} />
    </div>
  );
}

function Body({
  stage,
  type,
  isChange,
  returnTo,
  onReload,
  onStartPayment,
  onBlocked,
  onConfirmed,
  onRetry,
  onDeclined,
}: {
  stage: Stage;
  type: BookingType;
  isChange: boolean;
  returnTo: string;
  onReload: () => void;
  onStartPayment: () => void;
  onBlocked: (message: string) => void;
  onConfirmed: (session: PaymentSession) => void;
  onRetry: (session: PaymentSession) => void;
  onDeclined: (session: PaymentSession, message: string) => void;
}) {
  const backLink = (
    <Link href={returnTo} className={cn(buttonVariants({ variant: "outline" }), "w-full sm:w-fit")}>
      Back to your {type === "flight" ? "booking" : "reservation"}
    </Link>
  );

  switch (stage.kind) {
    case "loading":
    case "starting":
      return <LoadingState rows={2} label={stage.kind === "loading" && !isChange ? "Loading the policies" : "Preparing the payment"} />;
    case "load-error":
      return (
        <div className="grid gap-3">
          <ErrorState title="The payment page could not load" error={stage.error} onRetry={onReload} />
          {backLink}
        </div>
      );
    case "policies":
      return (
        <PoliciesStep
          policies={stage.policies}
          onAccepted={onStartPayment}
          onBlocked={onBlocked}
        />
      );
    case "card":
      return <CardStage stage={stage} amountLabel={isChange ? "Fare difference to pay" : "Total to pay"} backLink={backLink} onConfirmed={onConfirmed} onRetry={onRetry} onDeclined={onDeclined} onExpired={() => onBlocked(isChange ? "The hold on this change has expired." : "The hold on this booking has expired.")} />;
    case "confirming":
      return (
        <div className="grid gap-3 rounded-xl border p-5">
          <Spinner label={isChange ? "Payment received by Stripe. Confirming your flight change…" : "Payment received by Stripe. Confirming your booking…"} />
          <p className="text-sm text-muted-foreground">This usually takes a few seconds. Please keep this page open.</p>
        </div>
      );
    case "paid":
      return (
        <SuccessMessage action={backLink}>
          {isChange
            ? "Payment complete. Your flight change is confirmed. Taking you back…"
            : `Payment complete. Your ${type === "flight" ? "booking" : "reservation"} is confirmed. Taking you back…`}
        </SuccessMessage>
      );
    case "slow":
      return (
        <div className="grid gap-3">
          <SuccessMessage action={backLink}>
            Stripe accepted your payment, but the confirmation is taking longer than usual. Your{" "}
            {isChange ? "new flight" : "booking"} will show as confirmed shortly; you will not be charged twice.
          </SuccessMessage>
        </div>
      );
    case "blocked":
      return (
        <div className="grid gap-3">
          <ErrorState title={stage.title} message={stage.message} />
          {backLink}
        </div>
      );
  }
}

function CardStage({
  stage,
  amountLabel,
  backLink,
  onConfirmed,
  onRetry,
  onDeclined,
  onExpired,
}: {
  stage: Extract<Stage, { kind: "card" }>;
  amountLabel: string;
  backLink: React.ReactNode;
  onConfirmed: (session: PaymentSession) => void;
  onRetry: (session: PaymentSession) => void;
  onDeclined: (session: PaymentSession, message: string) => void;
  onExpired: () => void;
}) {
  const { session, declined, retrying } = stage;
  const left = useCountdown(session.holdExpiresAt);
  const expired = left === 0;

  useEffect(() => {
    if (expired) onExpired();
  }, [expired, onExpired]);

  const amount = formatMoney(session.amount, session.currency);
  const urgent = left !== null && left < 2 * 60_000;

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2 sm:items-center">
        <div>
          <p className="text-sm text-muted-foreground">{amountLabel}</p>
          <p className="text-2xl font-semibold">{amount}</p>
        </div>
        {left !== null && (
          <div className={cn("flex items-center gap-2 text-sm sm:justify-end", urgent ? "text-destructive" : "text-muted-foreground")} aria-live="polite">
            <Clock aria-hidden className="size-4" />
            <span>
              Pay within <span className="font-mono font-medium">{formatCountdown(left)}</span>
              <span className="block text-xs">Held until {formatDateTime(session.holdExpiresAt)}</span>
            </span>
          </div>
        )}
      </div>

      {declined ? (
        <div className="grid gap-3">
          <ErrorState title="Your payment was declined" message={declined} onRetry={retrying ? undefined : () => onRetry(session)} retryLabel="Try again" />
          {retrying && <Spinner label="Getting ready to try again…" />}
        </div>
      ) : (
        <CardStep
          clientSecret={session.clientSecret}
          label={`Pay ${amount}`}
          disabled={expired}
          onConfirmed={() => onConfirmed(session)}
          onDeclined={(message) => onDeclined(session, message)}
        />
      )}

      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Lock aria-hidden className="size-3.5" /> Card details go straight to Stripe and are never stored by GIU Travel.
      </p>
      {backLink}
    </div>
  );
}

