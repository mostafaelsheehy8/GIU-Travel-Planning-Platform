import type { Metadata } from "next";
import { MyBookingsList } from "@/components/flight-bookings/my-bookings-list";
import { serverFetch } from "@/lib/api/server";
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
