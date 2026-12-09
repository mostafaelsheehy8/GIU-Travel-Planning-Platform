import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BedDouble } from "lucide-react";
import { CancellationPolicy } from "@/components/hotels/cancellation-policy";
import { ReservationForm } from "@/components/hotels/reservation-form";
import { EmptyState } from "@/components/shared/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import { Role } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";
import type { FreeRoom, FreeRoomsPage, HotelDetails } from "@/lib/hotels/booking";
import { formatDay, isDay } from "@/lib/hotels/dates";

export const metadata: Metadata = { title: "Reserve rooms" };

type Params = { id: string };
type Search = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim() || undefined;

/** A hotel never has many pages of rooms; this stops a runaway loop. */
const MAX_ROOM_PAGES = 20;

/**
 * The chosen rooms as they are free now, read page by page until all are
 * found. A room missing here was taken, blocked or closed since it was ticked.
 */
async function findFreeRooms(hotelId: string, checkIn: string, checkOut: string, ids: string[]) {
  const wanted = new Set(ids);
  const found = new Map<string, FreeRoom>();
  let nights = 0;
  for (let page = 1; page <= MAX_ROOM_PAGES; page++) {
    const query = new URLSearchParams({ checkIn, checkOut, page: String(page) });
    const result = await serverFetch<FreeRoomsPage>(`/api/hotels/${hotelId}/rooms/available?${query}`);
    nights = result.nights;
    for (const room of result.data) if (wanted.has(room.id)) found.set(room.id, room);
    if (found.size === wanted.size || page >= result.totalPages) break;
  }
  // Keep the order the guest ticked them in.
  const rooms = ids.map((id) => found.get(id)).filter((r): r is FreeRoom => Boolean(r));
  return { rooms, missing: ids.length - rooms.length, nights };
}

/**
 * HTL-16, HTL-17, HTL-18: reserve the rooms ticked on the hotel page.
 * Dynamic SSR: only a signed-in traveller may book, and the rooms are read
 * again here because they may have been taken since. The guests form is a
 * Client Component.
 */
export default async function ReservePage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Search> }) {
  // A guest goes to login and comes back here (ACC-10); other roles see /forbidden.
  const user = await requireUser([Role.USER]);
  const { id } = await params;
  const sp = await searchParams;
  const checkIn = first(sp.checkIn);
  const checkOut = first(sp.checkOut);
  const roomIds = [...new Set((first(sp.roomIds) ?? "").split(",").filter(Boolean))];
  const guests = Number(first(sp.guests)) || roomIds.length;

  let hotel: HotelDetails;
  try {
    hotel = await serverFetch<HotelDetails>(`/api/hotels/${id}`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }
  const back = `/hotels/${id}?${new URLSearchParams({ ...(checkIn && { checkIn }), ...(checkOut && { checkOut }) })}#rooms`;
  const backLink = (
    <Link href={back} className={buttonVariants({ variant: "outline" })}>
      Back to {hotel.name}
    </Link>
  );

  if (!hotel.isActive) {
    return <Shell back={back} title={hotel.name}><EmptyState icon={BedDouble} title="This hotel is not taking reservations" action={backLink} /></Shell>;
  }
  if (!isDay(checkIn) || !isDay(checkOut) || roomIds.length === 0) {
    return (
      <Shell back={back} title={hotel.name}>
        <EmptyState icon={BedDouble} title="Choose your dates and rooms first" description="Pick the dates and tick the rooms on the hotel page." action={backLink} />
      </Shell>
    );
  }

  let free: Awaited<ReturnType<typeof findFreeRooms>>;
  try {
    free = await findFreeRooms(id, checkIn, checkOut, roomIds);
  } catch (err) {
    // For example dates in the past. The reasons are in the API's details
    // ("checkIn cannot be in the past"), not in its general message
    // ("Validation failed"), as on the hotel page.
    if (err instanceof ApiError && err.status === 400) {
      const reasons = err.details.flatMap((d) => d.messages).join(" ") || err.message;
      return <Shell back={back} title={hotel.name}><EmptyState icon={BedDouble} title="These dates cannot be booked" description={reasons} action={backLink} /></Shell>;
    }
    throw err;
  }

  if (free.missing > 0) {
    return (
      <Shell back={back} title={hotel.name}>
        <EmptyState
          icon={BedDouble}
          title={free.missing === roomIds.length ? "These rooms are no longer free" : "Some of these rooms are no longer free"}
          description="Another guest may have booked them, or the hotel closed them for these dates. Please choose again."
          action={backLink}
        />
      </Shell>
    );
  }

  return (
    <Shell back={back} title={hotel.name}>
      <p className="text-sm">
        <strong>{formatDay(checkIn)}</strong> to <strong>{formatDay(checkOut)}</strong> · check-in from{" "}
        {hotel.policy.checkInTime ?? "the hotel's usual time"}, check-out by {hotel.policy.checkOutTime ?? "the hotel's usual time"}
      </p>
      <ReservationForm
        hotelId={id}
        checkIn={checkIn}
        checkOut={checkOut}
        nights={free.nights}
        rooms={free.rooms}
        guests={guests}
        emailVerified={user.emailVerified}
      />
      <section aria-labelledby="cancel-title" className="grid gap-2 rounded-xl border p-4">
        <h2 id="cancel-title" className="font-medium">If you cancel</h2>
        <CancellationPolicy tiers={hotel.policy.cancellationTiers} />
      </section>
    </Shell>
  );
}

function Shell({ back, title, children }: { back: string; title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto grid max-w-3xl gap-4 py-6">
      <Link href={back} className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft aria-hidden className="size-4" /> Back to the hotel
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">Reserve at {title}</h1>
      {children}
    </div>
  );
}
