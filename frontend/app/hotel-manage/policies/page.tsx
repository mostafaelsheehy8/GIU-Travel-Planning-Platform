import type { Metadata } from "next";
import { HotelManageNav } from "@/components/hotels/hotel-manage-nav";
import { HotelPolicyForm } from "@/components/hotels/hotel-policy-form";
import { NoHotelAssigned } from "@/components/hotels/no-hotel-assigned";
import { Card, CardContent } from "@/components/ui/card";
import { loadMyHotel } from "@/lib/hotels/my-hotel";

export const metadata: Metadata = { title: "Hotel policies" };

/**
 * HTL-09, HTL-10: check-in/out times and cancellation tiers.
 *
 * Dynamic SSR (spec section 9): the current policy of the signed-in
 * moderator's hotel is read per request with serverFetch, never cached. The
 * form is a Client Component (adding and removing tier rows, inline API
 * errors) that saves with apiFetch and refreshes this page.
 */
export default async function HotelPoliciesPage() {
  const hotel = await loadMyHotel();

  return (
    <div className="grid gap-6">
      <HotelManageNav />
      {!hotel ? (
        <NoHotelAssigned />
      ) : (
        <>
          <div className="grid gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">Policies</h1>
            <p className="text-sm text-muted-foreground">
              Shown to guests on {hotel.name}&apos;s page and copied onto each new reservation.
            </p>
          </div>
          <Card>
            <CardContent>
              <HotelPolicyForm hotelId={hotel.id} policy={hotel.policy} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
