"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BedDouble, Users } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { Pagination } from "@/components/shared/pagination";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { apiFetch } from "@/lib/api/client";
import { Role } from "@/lib/api/types";
import { formatMoney } from "@/lib/format";
import { stayQuery, type FreeRoom, type FreeRoomsPage } from "@/lib/hotels/booking";

/**
 * HTL-15, HTL-16: the rooms free for the whole stay, cheapest first, 10 per
 * page. The guest ticks one or more rooms and goes on to reserve them. The
 * first page comes from the server; other pages are fetched here, so the
 * ticked rooms are kept while paging.
 */
export function FreeRooms({
  hotelId,
  initial,
  guests,
  rooms,
}: {
  hotelId: string;
  initial: FreeRoomsPage;
  /** From the search, if given: used for hints only. */
  guests?: number;
  rooms?: number;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const requireAuth = useRequireAuth();
  const [page, setPage] = useState<FreeRoomsPage>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // Every room ticked so far, also on other pages.
  const [selected, setSelected] = useState<Map<string, FreeRoom>>(new Map());

  async function load(target: number) {
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ checkIn: initial.checkIn, checkOut: initial.checkOut, page: String(target) });
      setPage(await apiFetch<FreeRoomsPage>(`/api/hotels/${hotelId}/rooms/available?${query}`));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  const toggle = (room: FreeRoom) =>
    setSelected((current) => {
      const next = new Map(current);
      if (next.has(room.id)) next.delete(room.id);
      else next.set(room.id, room);
      return next;
    });

  const chosen = [...selected.values()];
  const capacity = chosen.reduce((sum, r) => sum + r.maxOccupancy, 0);
  const total = chosen.reduce((sum, r) => sum + r.totalStayPrice, 0);
  const currency = chosen[0]?.currency ?? "USD";
  const canBook = !user || user.role === Role.USER;

  const reserve = () => {
    const href = `/hotels/${hotelId}/reserve?${stayQuery({
      checkIn: initial.checkIn,
      checkOut: initial.checkOut,
      guests: guests ? String(guests) : undefined,
      roomIds: chosen.map((r) => r.id),
    })}`;
    // ACC-10: a guest logs in and comes back to the reserve page with the
    // same rooms, not to this hotel page (Member 1's useRequireAuth `next`).
    requireAuth(() => router.push(href), href);
  };

  if (initial.total === 0) {
    return (
      <EmptyState
        icon={BedDouble}
        title="No rooms free for these dates"
        description="Every room is taken, blocked or not open for at least one night of this stay. Try other dates."
      />
    );
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        {page.nights} {page.nights === 1 ? "night" : "nights"}. Tick the rooms you want; you choose the guests in each
        room next.
      </p>

      {error !== null && <ErrorState title="These rooms could not be loaded" error={error} onRetry={() => void load(page.page)} />}
      {loading ? (
        <LoadingState rows={3} label="Loading rooms" />
      ) : (
        <ul className="grid gap-2">
          {page.data.map((room) => {
            const checked = selected.has(room.id);
            return (
              <li key={room.id}>
                <label
                  className={`flex cursor-pointer flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between ${checked ? "border-primary bg-primary/5" : ""}`}
                >
                  <span className="flex items-start gap-3">
                    <input
                      type="checkbox" className="mt-1 size-4 accent-primary" checked={checked}
                      onChange={() => toggle(room)} aria-label={`Select room ${room.name}`}
                    />
                    <span className="grid gap-0.5">
                      <span className="font-medium">
                        {room.type} · Room {room.name}
                      </span>
                      <span className="flex items-center gap-1 text-sm text-muted-foreground">
                        <Users aria-hidden className="size-3.5" /> Up to {room.maxOccupancy}{" "}
                        {room.maxOccupancy === 1 ? "guest" : "guests"} · {room.beds} {room.beds === 1 ? "bed" : "beds"}
                      </span>
                    </span>
                  </span>
                  <span className="grid sm:text-right">
                    <span className="font-semibold">{formatMoney(room.totalStayPrice, room.currency)}</span>
                    <span className="text-sm text-muted-foreground">
                      {formatMoney(room.pricePerNight, room.currency)} per night
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <Pagination page={page} onPageChange={(p) => void load(p)} />

      <div
        aria-live="polite"
        className="sticky bottom-0 grid gap-2 rounded-xl border bg-background p-3 shadow-sm sm:flex sm:items-center sm:justify-between"
      >
        <div className="text-sm">
          {chosen.length === 0 ? (
            <span className="text-muted-foreground">No room selected yet.</span>
          ) : (
            <>
              <strong>
                {chosen.length} {chosen.length === 1 ? "room" : "rooms"}
              </strong>{" "}
              for up to {capacity} {capacity === 1 ? "guest" : "guests"} ·{" "}
              <strong>{formatMoney(total, currency)}</strong> in total
            </>
          )}
          {guests !== undefined && chosen.length > 0 && capacity < guests && (
            <p className="text-destructive">These rooms hold {capacity}; you searched for {guests} guests.</p>
          )}
          {rooms !== undefined && chosen.length > 0 && chosen.length !== rooms && (
            <p className="text-muted-foreground">
              You searched for {rooms} {rooms === 1 ? "room" : "rooms"}.
            </p>
          )}
          {!canBook && <p className="text-muted-foreground">Only traveller accounts can book rooms.</p>}
        </div>
        <Button onClick={reserve} disabled={chosen.length === 0 || !canBook}>
          Reserve {chosen.length > 1 ? `${chosen.length} rooms` : "room"}
        </Button>
      </div>
    </div>
  );
}
