import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PaymentFlow } from "@/components/payments/payment-flow";
import { isValidChangeId } from "@/components/payments/payment-target";
import { safeReturnTo } from "@/components/payments/return-to";
import { isBookingType } from "@/components/payments/types";

export const metadata: Metadata = { title: "Payment" };

/**
 * `/pay/flight/:id` or `/pay/hotel/:id`, optionally `?returnTo=/a/path`
 * (PAY-01, PAY-02). `/pay/flight/:id?changeId=` pays the fare difference of
 * a pending flight change on that Confirmed booking (FLT-27 bonus). The
 * server only checks the URL; the flow is a Client Component because Stripe
 * Elements, the countdown and the status polling all run in the browser,
 * and card details must go straight to Stripe.
 */
export default async function PayPage({
  params,
  searchParams,
}: {
  params: Promise<{ type: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { type, id } = await params;
  if (!isBookingType(type) || !/^[a-f0-9]{24}$/i.test(id)) notFound();
  const query = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const changeId = one(query.changeId);
  // A changeId that is not a flight change id is a broken link, not a booking payment.
  if (changeId !== undefined && !isValidChangeId(type, changeId)) notFound();

  return (
    <PaymentFlow
      type={type}
      id={id}
      changeId={changeId}
      returnTo={safeReturnTo(one(query.returnTo), type, id)}
      returnedFromStripe={one(query.redirect_status) === "succeeded"}
    />
  );
}
