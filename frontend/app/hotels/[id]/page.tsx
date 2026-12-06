import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, Check, Clock, MapPin } from "lucide-react";
import { FavouriteButton } from "@/components/favourites/favourite-button";
import { CancellationPolicy } from "@/components/hotels/cancellation-policy";
import { FreeRooms } from "@/components/hotels/free-rooms";
import { HotelReviews } from "@/components/hotels/hotel-reviews";
import { RatingSummary, StarClass } from "@/components/hotels/rating";
import { StayPicker } from "@/components/hotels/stay-picker";
import { EmptyState } from "@/components/shared/empty-state";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import type { HotelDetails, StayQuery } from "@/lib/hotels/booking";
import { formatDay, isDay, todayInCairo } from "@/lib/hotels/dates";
import type { City, Country } from "@/lib/hotels/types";

type Params = { id: string };
type Search = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim() || undefined;

/** A positive whole number from the URL, or undefined. */
function positive(value: string | undefined): number | undefined {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : undefined;
}

/** The hotel, with free rooms when both dates are real dates. 404 → not-found page. */
async function loadHotel(id: string, stay: StayQuery): Promise<{ hotel: HotelDetails; dateError?: string }> {
  const withDates = isDay(stay.checkIn) && isDay(stay.checkOut);
  const query = withDates ? `?${new URLSearchParams({ checkIn: stay.checkIn!, checkOut: stay.checkOut! })}` : "";
  try {
    return { hotel: await serverFetch<HotelDetails>(`/api/hotels/${id}${query}`, { onUnauthorized: "throw" }) };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    // An invalid id is a 400 with no dates sent: there is no such hotel.
    if (err instanceof ApiError && err.status === 400 && !withDates) notFound();
    // The dates were refused (for example in the past): show the hotel without rooms.
    if (err instanceof ApiError && err.status === 400) {
      const hotel = await serverFetch<HotelDetails>(`/api/hotels/${id}`, { onUnauthorized: "throw" });
      const details = err.details.flatMap((d) => d.messages);
      return { hotel, dateError: details.length ? details.join(" ") : err.message };
    }
    throw err;
  }
}

/** City and country names for the address; the codes if the lists fail. */
async function placeNames(hotel: HotelDetails): Promise<{ city: string; country: string }> {
  const [countries, cities] = await Promise.all([
    serverFetch<Country[]>("/api/countries", { onUnauthorized: "throw" }).catch(() => [] as Country[]),
    serverFetch<City[]>(`/api/cities?countryCode=${encodeURIComponent(hotel.countryCode)}`, {
      onUnauthorized: "throw",
    }).catch(() => [] as City[]),
  ]);
  return {
    city: cities.find((c) => c.cityId === hotel.cityId)?.name ?? hotel.cityId,
    country: countries.find((c) => c.code === hotel.countryCode)?.name ?? hotel.countryCode,
  };
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const hotel = await serverFetch<HotelDetails>(`/api/hotels/${id}`, { onUnauthorized: "throw" });
    return { title: hotel.name, description: hotel.description ?? `${hotel.name}: rooms, reviews and policies.` };
  } catch {
    return { title: "Hotel" };
  }
}

/**
 * HTL-02, HTL-15, HTL-24: the hotel page. Dynamic SSR (spec section 9): free
 * rooms depend on the dates in the URL and change with every booking, and
 * hidden reviews depend on who is viewing (their author and admins), so the
 * page is rendered per request with the visitor's cookies. Public: guests can
 * read it; booking asks them to log in (ACC-10).
 */
export default async function HotelPage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;
  const stay: StayQuery = {
    checkIn: first(sp.checkIn),
    checkOut: first(sp.checkOut),
    guests: first(sp.guests),
    rooms: first(sp.rooms),
  };

  const { hotel, dateError } = await loadHotel(id, stay);
  const place = await placeNames(hotel);
  const { policy } = hotel;

  return (
    <div className="mx-auto grid max-w-5xl gap-6 py-6">
      <Link href="/hotels" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft aria-hidden className="size-4" /> Search hotels
      </Link>

      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{hotel.name}</h1>
          <StarClass stars={hotel.starClass} />
          <p className="flex items-center gap-1 text-sm text-muted-foreground">
            <MapPin aria-hidden className="size-4" />
            {hotel.address}, {place.city}, {place.country}
          </p>
          <RatingSummary averageRating={hotel.reviews.averageRating} ratingCount={hotel.reviews.ratingCount} />
        </div>
        {/* BON-02 (Member 4): save the hotel to favourites. */}
        <FavouriteButton type="hotels" id={hotel.id} />
      </header>

      {!hotel.isActive && (
        <p role="status" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          This hotel is not taking reservations at the moment.
        </p>
      )}

      {hotel.photos.length > 0 && (
        <section aria-label="Photos" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {hotel.photos.map((photo, i) => (
            // eslint-disable-next-line @next/next/no-img-element -- uploaded files served by the backend
            <img
              key={photo.id}
              src={photo.url}
              alt={`${hotel.name}, photo ${i + 1}`}
              loading={i < 3 ? "eager" : "lazy"}
              className={`aspect-[4/3] w-full rounded-lg object-cover ${i === 0 ? "col-span-2 sm:row-span-2" : ""}`}
            />
          ))}
        </section>
      )}

      <div className="grid gap-6 md:grid-cols-3">
        <section aria-labelledby="about" className="grid content-start gap-3 md:col-span-2">
          <h2 id="about" className="text-lg font-semibold">About this hotel</h2>
          {hotel.description ? (
            <p className="whitespace-pre-line text-sm">{hotel.description}</p>
          ) : (
            <p className="text-sm text-muted-foreground">No description yet.</p>
          )}
          {hotel.amenities.length > 0 && (
            <>
              <h3 className="font-medium">Amenities</h3>
              <ul className="grid grid-cols-2 gap-1 text-sm sm:grid-cols-3">
                {hotel.amenities.map((amenity) => (
                  <li key={amenity} className="flex items-center gap-1">
                    <Check aria-hidden className="size-4 text-emerald-600" /> {amenity}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section aria-labelledby="policies" className="grid content-start gap-3 rounded-xl border p-4">
          <h2 id="policies" className="text-lg font-semibold">Policies</h2>
          <p className="flex items-center gap-2 text-sm">
            <Clock aria-hidden className="size-4" />
            Check-in from {policy.checkInTime ?? "not set"} · Check-out by {policy.checkOutTime ?? "not set"}
          </p>
          <h3 className="font-medium">Cancellation</h3>
          <CancellationPolicy tiers={policy.cancellationTiers} />
        </section>
      </div>

      <section id="rooms" aria-labelledby="rooms-title" className="grid gap-3 scroll-mt-20">
        <h2 id="rooms-title" className="text-lg font-semibold">Rooms</h2>
        {hotel.isActive && (
          <StayPicker hotelId={hotel.id} stay={stay} today={todayInCairo()} message={dateError} />
        )}
        {hotel.isActive && hotel.availableRooms && (
          <>
            <p className="text-sm">
              Free from <strong>{formatDay(hotel.availableRooms.checkIn)}</strong> to{" "}
              <strong>{formatDay(hotel.availableRooms.checkOut)}</strong>
            </p>
            <FreeRooms
              // Fresh selection for new dates.
              key={`${hotel.availableRooms.checkIn}-${hotel.availableRooms.checkOut}`}
              hotelId={hotel.id}
              initial={hotel.availableRooms}
              guests={positive(stay.guests)}
              rooms={positive(stay.rooms)}
            />
          </>
        )}
        {hotel.isActive && !hotel.availableRooms && !dateError && (
          <EmptyState
            icon={CalendarDays}
            title="Choose your dates"
            description="Pick check-in and check-out dates to see the rooms free for your whole stay."
          />
        )}
      </section>

      <section aria-labelledby="reviews-title" className="grid gap-3">
        <h2 id="reviews-title" className="text-lg font-semibold">Guest reviews</h2>
        <HotelReviews hotelId={hotel.id} initial={hotel.reviews} />
      </section>
    </div>
  );
}
