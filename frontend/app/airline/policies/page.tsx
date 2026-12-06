import type { Metadata } from "next";
import { AirlineNav } from "@/components/flights/airline-nav";
import { BaggagePolicyForm } from "@/components/flights/baggage-policy-form";
import { CancellationTiersForm } from "@/components/flights/cancellation-tiers-form";
import { NoAirlineAssigned } from "@/components/flights/no-airline-assigned";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { loadMyAirline } from "@/lib/flights/my-airline";

export const metadata: Metadata = { title: "Airline policies" };

/**
 * FLT-08: extra-bag policy. FLT-09: cancellation tiers.
 *
 * Dynamic SSR (spec section 9): the current policies of the signed-in
 * moderator's airline are read per request with serverFetch, never cached.
 * The forms are Client Components (tier rows added and removed in the
 * browser, inline API errors) that save with apiFetch and refresh this page.
 */
export default async function AirlinePoliciesPage() {
  const airline = await loadMyAirline();

  return (
    <div className="grid gap-6">
      <AirlineNav />
      {!airline ? (
        <NoAirlineAssigned />
      ) : (
        <>
          <div className="grid gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">Policies</h1>
            <p className="text-sm text-muted-foreground">
              Shown to travellers on every {airline.name} flight page.
            </p>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Extra bags (FLT-08)</CardTitle>
              <CardDescription>The price of each extra bag and how many a passenger can buy.</CardDescription>
            </CardHeader>
            <CardContent>
              <BaggagePolicyForm airlineId={airline.id} policy={airline.baggagePolicy} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Cancellation tiers (FLT-09)</CardTitle>
              <CardDescription>How much of the price is refunded when a booking is cancelled.</CardDescription>
            </CardHeader>
            <CardContent>
              <CancellationTiersForm airlineId={airline.id} tiers={airline.cancellationTiers} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
