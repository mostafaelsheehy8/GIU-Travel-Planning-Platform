import { BedDouble, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { HotelManageNav } from "@/components/hotels/hotel-manage-nav";
import { NoHotelAssigned } from "@/components/hotels/no-hotel-assigned";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import { formatMoney } from "@/lib/format";
import { myHotelId } from "@/lib/hotels/my-hotel";
import type { Room } from "@/lib/hotels/types";

export const metadata: Metadata = { title: "Rooms" };

/**
 * HTL-03: the hotel's rooms, inactive ones included, 10 per page by name.
 *
 * Dynamic SSR (spec section 9): one moderator's live room list, read per
 * request with serverFetch. The page number is in the URL, so the shared
 * Pagination works with plain links.
 */
export default async function RoomsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const hotelId = await myHotelId();
  const { page = "1" } = await searchParams;

  const addRoom = (
    <Link href="/hotel-manage/rooms/new" className={buttonVariants()}>
      <Plus aria-hidden />
      Add room
    </Link>
  );

  if (!hotelId) {
    return (
      <div className="grid gap-6">
        <HotelManageNav />
        <NoHotelAssigned />
      </div>
    );
  }

  const rooms = await serverFetch<Page<Room>>(
    `/api/hotels/${hotelId}/rooms?page=${encodeURIComponent(page)}`,
  );

  return (
    <div className="grid gap-6">
      <HotelManageNav />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Rooms</h1>
          <p className="text-sm text-muted-foreground">
            A room can be booked only on the dates you make bookable.
          </p>
        </div>
        {rooms.total > 0 && addRoom}
      </div>

      {rooms.total === 0 ? (
        <EmptyState
          icon={BedDouble}
          title="No rooms yet"
          description="Add your first room, then choose the dates it can be booked."
          action={addRoom}
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Room</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Beds</TableHead>
                  <TableHead className="text-right">Max guests</TableHead>
                  <TableHead className="text-right">Price / night</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rooms.data.map((room) => (
                  <TableRow key={room.id}>
                    <TableCell className="font-medium">{room.name}</TableCell>
                    <TableCell>{room.type}</TableCell>
                    <TableCell className="text-right">{room.beds}</TableCell>
                    <TableCell className="text-right">{room.maxOccupancy}</TableCell>
                    <TableCell className="text-right">{formatMoney(room.pricePerNight)}</TableCell>
                    <TableCell>
                      {!room.isActive ? (
                        <Badge variant="outline">Inactive</Badge>
                      ) : room.availability.length === 0 ? (
                        <Badge variant="secondary">No bookable dates</Badge>
                      ) : (
                        <Badge>Active</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/hotel-manage/rooms/${room.id}`}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                        aria-label={`Manage room ${room.name}`}
                      >
                        Manage
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination page={rooms} />
        </>
      )}
    </div>
  );
}
