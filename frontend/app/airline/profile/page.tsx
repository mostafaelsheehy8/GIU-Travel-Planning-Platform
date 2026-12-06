import type { Metadata } from "next";
import { AirlineNav } from "@/components/flights/airline-nav";
import { AirlineLogoForm, AirlineProfileForm } from "@/components/flights/airline-profile-form";
import { NoAirlineAssigned } from "@/components/flights/no-airline-assigned";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { loadMyAirline } from "@/lib/flights/my-airline";

export const metadata: Metadata = { title: "Airline profile" };

/**
 * FLT-01, GEN-08: edit the airline's name, code and logo.
 *
 * Dynamic SSR (spec section 9): the moderator's airline is read per request
 * with serverFetch, never cached. The forms are Client Components that save
 * with apiFetch and then refresh this page (router.refresh()).
 */
export default async function AirlineProfilePage() {
  const airline = await loadMyAirline();

  return (
    <div className="grid gap-6">
      <AirlineNav />
      {!airline ? (
        <NoAirlineAssigned />
      ) : (
        <>
          <div className="grid gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
            <p className="text-sm text-muted-foreground">How {airline.name} appears to travellers.</p>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Name and code</CardTitle>
            </CardHeader>
            <CardContent>
              <AirlineProfileForm airline={airline} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Logo</CardTitle>
              <CardDescription>One JPG or PNG image, up to 5 MB.</CardDescription>
            </CardHeader>
            <CardContent>
              <AirlineLogoForm airline={airline} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
