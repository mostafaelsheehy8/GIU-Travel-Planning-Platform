import type { Metadata } from "next";
import Link from "next/link";
import { AirlineNav } from "@/components/flights/airline-nav";
import { AirlineMark } from "@/components/flights/flight-result-card";
import { NoAirlineAssigned } from "@/components/flights/no-airline-assigned";
import { CancellationPolicy, ExtraBagPolicy } from "@/components/flights/policy-summary";
import { ErrorState } from "@/components/shared/feedback";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { loadMyAirline } from "@/lib/flights/my-airline";

export const metadata: Metadata = { title: "My airline" };

/**
 * FLT-01, FLT-08, FLT-09: the airline moderator's overview. It shows the
 * profile and both policies as travellers see them, with links to edit them.
 *
 * Dynamic SSR (spec section 9): the page belongs to one signed-in moderator
 * and must show their airline as it is now, so it is rendered per request
 * with serverFetch and never cached.
 */
export default async function AirlineHome() {
  const airline = await loadMyAirline();

  return (
    <div className="grid gap-6">
      <AirlineNav />
      {!airline ? (
        <NoAirlineAssigned />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <AirlineMark name={airline.name} logoUrl={airline.logoUrl} />
            <div className="grid gap-0.5">
              <h1 className="text-2xl font-semibold tracking-tight">{airline.name}</h1>
              <p className="text-sm text-muted-foreground">Airline code {airline.code}</p>
            </div>
            <Badge variant={airline.isActive ? "secondary" : "destructive"} className="ml-auto">
              {airline.isActive ? "Active" : "Deactivated"}
            </Badge>
          </div>

          {!airline.isActive && (
            <ErrorState
              title="This airline is deactivated"
              message="An administrator has deactivated it, so travellers cannot book its flights. You can still edit it."
            />
          )}

          <Card>
            <CardHeader>
              <CardTitle>Profile</CardTitle>
              <CardDescription>Name, code and logo, shown on search results and flight pages.</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/airline/profile" className={buttonVariants({ variant: "outline", size: "sm" })}>
                Edit profile
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Policies</CardTitle>
              <CardDescription>What travellers see on each flight page.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6">
              <ExtraBagPolicy policy={airline.baggagePolicy} />
              <CancellationPolicy tiers={airline.cancellationTiers} />
              <Link href="/airline/policies" className={buttonVariants({ variant: "outline", size: "sm", className: "w-fit" })}>
                Edit policies
              </Link>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
