import type { Metadata } from "next";
import { MyBookingsList } from "@/components/flight-bookings/my-bookings-list";
import { serverFetch } from "@/lib/api/server";
import { Role } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";
import type {
  BookingGroup,
  FlightBookingsPage,
} from "@/lib/flight-bookings/types";

export const metadata: Metadata = { title: "My flights" };
export const dynamic = "force-dynamic";

const GROUPS: BookingGroup[] = ["Upcoming", "Past", "Cancelled"];

function parsePage(value?: string): number {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export default async function MyBookingsPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string; page?: string }>;
}) {
  // Only travellers have bookings: other roles get the forbidden page, not an error.
  await requireUser([Role.USER]);
  const params = await searchParams;
  const group = GROUPS.includes(params.group as BookingGroup)
    ? (params.group as BookingGroup)
    : "Upcoming";
  const page = parsePage(params.page);
  const bookings = await serverFetch<FlightBookingsPage>(
    `/api/flight-bookings?group=${encodeURIComponent(group)}&page=${page}`,
  );

  return <MyBookingsList group={group} bookings={bookings} />;
}
