import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AirlineNav } from "@/components/flights/airline-nav";
import { FlightCreateForm } from "@/components/flights/flight-create-form";
import { NoAirlineAssigned } from "@/components/flights/no-airline-assigned";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { myAirlineId } from "@/lib/flights/my-airline";

export const metadata: Metadata = { title: "New flight" };

/**
 * FLT-02, FLT-03, FLT-04: create a flight for the moderator's airline.
 *
 * Dynamic SSR (spec section 9) for the shell, because it depends on the
 * signed-in moderator's airline; the form is a Client Component (airport
 * search, cabin rows added in the browser, inline API errors) that posts with
 * apiFetch. The API takes the airline from the session, not from the form.
 */
export default async function NewFlightPage() {
  const airlineId = await myAirlineId();

  return (
    <div className="grid gap-6">
      <AirlineNav />
      {!airlineId ? (
        <NoAirlineAssigned />
      ) : (
        <>
          <Link href="/airline/flights" className="flex w-fit items-center gap-1 text-sm text-primary hover:underline">
            <ArrowLeft aria-hidden className="size-4" /> All flights
          </Link>
          <Card>
            <CardHeader>
              <CardTitle>New flight</CardTitle>
              <CardDescription>
                Enter each time as the clock shows it at that airport. It is converted with the airport&apos;s
                time zone.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FlightCreateForm />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
