import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HotelManageNav } from "@/components/hotels/hotel-manage-nav";
import { NoHotelAssigned } from "@/components/hotels/no-hotel-assigned";
import { RoomAvailability } from "@/components/hotels/room-availability";
import { RoomForm } from "@/components/hotels/room-form";
import { RoomStatusActions } from "@/components/hotels/room-status-actions";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import { myHotelId } from "@/lib/hotels/my-hotel";
import type { Room } from "@/lib/hotels/types";

export const metadata: Metadata = { title: "Room" };

/**
 * HTL-04, HTL-05, HTL-06: one room. Edit beds, occupancy and price; add or
 * remove bookable dates; block and unblock dates; deactivate, reactivate or
 * delete it.
 *
 * Dynamic SSR (spec section 9): the room is read per request with
 * serverFetch, so the moderator always sees its current state; the forms are
 * Client Components that refresh the page after each change.
 */
export default async function RoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  const hotelId = await myHotelId();
  const { roomId } = await params;

  if (!hotelId) {
    return (
      <div className="grid gap-6">
        <HotelManageNav />
        <NoHotelAssigned />
      </div>
    );
  }

  let room: Room;
  try {
    room = await serverFetch<Room>(`/api/hotels/${hotelId}/rooms/${encodeURIComponent(roomId)}`);
  } catch (error) {
    // A malformed id (400) or a room not in this hotel (404).
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) notFound();
    throw error;
  }

  return (
    <div className="grid gap-6">
      <HotelManageNav />
      <div className="grid gap-2">
        <Link href="/hotel-manage/rooms" className={buttonVariants({ variant: "ghost", size: "sm", className: "w-fit" })}>
          <ArrowLeft aria-hidden />
          All rooms
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Room {room.name}</h1>
          {room.isActive ? <Badge>Active</Badge> : <Badge variant="outline">Inactive</Badge>}
        </div>
        <p className="text-sm text-muted-foreground">{room.type}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
          <CardDescription>Beds, guests and price.</CardDescription>
        </CardHeader>
        <CardContent>
          <RoomForm hotelId={hotelId} room={room} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Availability</CardTitle>
          <CardDescription>
            Guests can book the room only on its bookable dates, and never on blocked dates. Each range runs
            from the first night to the check-out day, which is not included.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RoomAvailability hotelId={hotelId} room={room} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Status</CardTitle>
          <CardDescription>
            {room.isActive
              ? "Active: guests can find and book it on its bookable dates."
              : "Inactive: guests cannot find or book it."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RoomStatusActions hotelId={hotelId} room={room} />
        </CardContent>
      </Card>
    </div>
  );
}
