import type { Metadata } from "next";
import { HotelManageNav } from "@/components/hotels/hotel-manage-nav";
import { NoHotelAssigned } from "@/components/hotels/no-hotel-assigned";
import { RoomForm } from "@/components/hotels/room-form";
import { Card, CardContent } from "@/components/ui/card";
import { myHotelId } from "@/lib/hotels/my-hotel";

export const metadata: Metadata = { title: "Add room" };

/**
 * HTL-03: add a room. Dynamic SSR for the moderator's hotel id; the form is
 * a Client Component that shows the API's field errors (including 409 for a
 * name already used) and then opens the new room's page.
 */
export default async function NewRoomPage() {
  const hotelId = await myHotelId();

  return (
    <div className="grid gap-6">
      <HotelManageNav />
      {!hotelId ? (
        <NoHotelAssigned />
      ) : (
        <div className="grid max-w-2xl gap-6">
          <div className="grid gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">Add room</h1>
            <p className="text-sm text-muted-foreground">
              After adding it, choose the dates it can be booked.
            </p>
          </div>
          <Card>
            <CardContent>
              <RoomForm hotelId={hotelId} />
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
