"use client";

import { Clock, RefreshCw, X } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { aisleAfter, toggleSeat, type SeatSelection } from "@/lib/flights/seats";
import { cabinLabel, type SeatMapData, type SeatStatus } from "@/lib/flights/types";
import { cn } from "@/lib/utils";

export type { SeatSelection } from "@/lib/flights/seats";

const SEAT = "flex size-8 shrink-0 items-center justify-center rounded-md border text-xs font-medium";
const STYLE: Record<SeatStatus | "selected", string> = {
  free: "bg-background hover:bg-muted",
  selected: "border-primary bg-primary text-primary-foreground",
  held: "border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300",
  booked: "bg-muted text-muted-foreground",
};

function SeatFace({ status, passenger }: { status: SeatStatus | "selected"; passenger?: number }) {
  if (status === "selected") return <>{(passenger ?? 0) + 1}</>;
  if (status === "held") return <Clock aria-hidden className="size-3.5" />;
  if (status === "booked") return <X aria-hidden className="size-3.5" />;
  return null;
}

function Legend() {
  const items: { status: SeatStatus | "selected"; label: string }[] = [
    { status: "free", label: "Free" },
    { status: "selected", label: "Your choice (passenger number)" },
    { status: "held", label: "Held for another booking" },
    { status: "booked", label: "Booked" },
  ];
  return (
    <ul aria-label="Seat legend" className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
      {items.map((i) => (
        <li key={i.status} className="flex items-center gap-1.5">
          <span className={cn(SEAT, "size-5", STYLE[i.status])}>
            <SeatFace status={i.status} passenger={0} />
          </span>
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * FLT-28 (bonus): the seat map of one cabin, from the public
 * `GET /api/flights/:id/seats?cabinId=`. Used read-only on the flight details
 * page and with `selectable` by Member 3's booking page (team agreement):
 *
 *   const [seats, setSeats] = useState<SeatSelection[]>([]);
 *   <SeatMap flightId={id} cabinId={cabinId} selectable maxSeats={adults + children}
 *     selected={seats} onChange={setSeats} />
 *
 * `selected` is `Array<{ passenger, seat }>` with `passenger` the 0-based
 * passenger index, the shape of `POST /api/flight-bookings` segment seats.
 * Clicking a free seat gives it to the first passenger without one (up to
 * `maxSeats`); clicking a chosen seat frees it. Held and booked seats cannot
 * be chosen, except a seat already in `selected` (e.g. the booking's own
 * seat, which the API shows as held or booked), which can be freed. The
 * backend checks every seat again when the booking is made (409 if taken).
 */
export function SeatMap({
  flightId,
  cabinId,
  selectable = false,
  maxSeats = 0,
  selected = [],
  onChange,
  className,
}: {
  flightId: string;
  cabinId: string;
  selectable?: boolean;
  /** Passengers who can get a seat (adults + children; infants have none). */
  maxSeats?: number;
  selected?: SeatSelection[];
  onChange?: (next: SeatSelection[]) => void;
  className?: string;
}) {
  const [data, setData] = useState<SeatMapData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ cabinId });
      const map = await apiFetch<SeatMapData>(`/api/flights/${encodeURIComponent(flightId)}/seats?${query}`);
      if (ticket === request.current) setData(map);
    } catch (err) {
      if (ticket === request.current) setError(err);
    } finally {
      if (ticket === request.current) setLoading(false);
    }
  }, [flightId, cabinId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) return <LoadingState rows={3} label="Loading seat map" className={className} />;
  if (error && !data) {
    return <ErrorState title="We could not load the seat map" error={error} onRetry={() => void load()} className={className} />;
  }
  if (!data) return null;

  const bySeat = new Map(selected.map((s) => [s.seat, s.passenger]));
  const left = aisleAfter(data.letters);
  const free = data.rows.reduce((n, r) => n + r.seats.filter((s) => s.status === "free").length, 0);

  function click(seat: string) {
    const result = toggleSeat(selected, seat, maxSeats);
    if (!result.ok) {
      setNote(
        `All ${maxSeats} ${maxSeats === 1 ? "passenger has" : "passengers have"} a seat. Click a chosen seat to free it first.`,
      );
      return;
    }
    setNote(null);
    onChange?.(result.selected);
  }

  return (
    <div className={cn("grid gap-3", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          <span className="font-medium">{cabinLabel(data.cabinClass)}</span>
          <span className="text-muted-foreground"> · {free} of {data.totalSeats} seats free</span>
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw aria-hidden className={cn(loading && "animate-spin")} /> Refresh
        </Button>
      </div>
      {error !== null && <ErrorState title="Could not refresh the seats" error={error} onRetry={() => void load()} />}
      {data.flightStatus !== "Scheduled" && (
        <p className="text-sm text-muted-foreground">This flight is {data.flightStatus.toLowerCase()}.</p>
      )}

      <Legend />

      <div className="overflow-x-auto rounded-xl border p-3">
        <div
          role="group"
          aria-label={`Seat map, ${cabinLabel(data.cabinClass)}`}
          className="grid w-fit gap-1.5"
        >
          <div aria-hidden className="flex items-center gap-1.5">
            <span className="w-7" />
            {data.letters.map((letter, i) => (
              <Fragment key={letter}>
                {i === left && <span aria-hidden className="w-4" />}
                <span className="w-8 text-center text-xs text-muted-foreground">
                  {letter}
                </span>
              </Fragment>
            ))}
          </div>

          {data.rows.map((row) => (
            <div role="group" aria-label={`Row ${row.row}`} key={row.row} className="flex items-center gap-1.5">
              <span aria-hidden className="w-7 text-right text-xs text-muted-foreground tabular-nums">
                {row.row}
              </span>
              {row.seats.map((s, i) => {
                const passenger = bySeat.get(s.seat);
                const mine = passenger !== undefined;
                const shown: SeatStatus | "selected" = mine ? "selected" : s.status;
                const label = mine
                  ? `Seat ${s.seat}, selected for passenger ${passenger + 1}`
                  : `Seat ${s.seat}, ${s.status}`;
                // A seat letter missing from a short last row keeps the columns aligned.
                const letterIndex = data.letters.indexOf(s.seat.replace(/^\d+/, ""));
                const index = letterIndex === -1 ? i : letterIndex;
                return (
                  <Fragment key={s.seat}>
                    {index === left && <span aria-hidden className="w-4" />}
                    {selectable ? (
                      <button
                        type="button"
                        aria-label={label}
                        aria-pressed={mine}
                        disabled={!mine && s.status !== "free"}
                        onClick={() => click(s.seat)}
                        className={cn(
                          SEAT,
                          STYLE[shown],
                          "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed",
                        )}
                      >
                        <SeatFace status={shown} passenger={passenger} />
                      </button>
                    ) : (
                      <span role="img" aria-label={label} className={cn(SEAT, STYLE[shown])}>
                        <SeatFace status={shown} passenger={passenger} />
                      </span>
                    )}
                  </Fragment>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {selectable && (
        <div className="grid gap-1 text-sm">
          <p aria-live="polite" className={cn(note ? "text-destructive" : "sr-only")}>
            {note}
          </p>
          {maxSeats > 0 && (
            <ul aria-label="Chosen seats" className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
              {Array.from({ length: maxSeats }, (_, p) => (
                <li key={p}>
                  Passenger {p + 1}: {selected.find((s) => s.passenger === p)?.seat ?? "no seat chosen"}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
