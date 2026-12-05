import type { Metadata } from "next";
import { HotelManageNav } from "@/components/hotels/hotel-manage-nav";
import { HotelPhotos } from "@/components/hotels/hotel-photos";
import { HotelProfileForm } from "@/components/hotels/hotel-profile-form";
import { NoHotelAssigned } from "@/components/hotels/no-hotel-assigned";
import { ErrorState } from "@/components/shared/feedback";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { loadMyHotel } from "@/lib/hotels/my-hotel";

export const metadata: Metadata = { title: "My hotel" };

/**
 * HTL-01: the moderator's hotel profile and photos.
 *
 * Dynamic SSR (spec section 9): the page is for one signed-in moderator and
 * must show their hotel as it is now, so it is rendered per request with
 * serverFetch and never cached. The forms are Client Components that call
 * the API and then refresh this page.
 */
export default async function HotelManageHome() {
  const hotel = await loadMyHotel();

  return (
    <div className="grid gap-6">
      <HotelManageNav />
      {!hotel ? (
        <NoHotelAssigned />
      ) : (
        <>
          <div className="grid gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">{hotel.name}</h1>
            <p className="text-sm text-muted-foreground">Your hotel&apos;s profile, as guests see it.</p>
          </div>

          {!hotel.isActive && (
            <ErrorState
              title="This hotel is deactivated"
              message="An administrator has deactivated it, so guests cannot find or book it. You can still edit it."
            />
          )}

          <Card>
            <CardHeader>
              <CardTitle>Profile</CardTitle>
              <CardDescription>Name, address, star class, description and amenities.</CardDescription>
            </CardHeader>
            <CardContent>
              <HotelProfileForm hotel={hotel} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Photos</CardTitle>
              <CardDescription>Up to 5 JPG or PNG photos, 5 MB each.</CardDescription>
            </CardHeader>
            <CardContent>
              <HotelPhotos hotelId={hotel.id} photos={hotel.photos} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
