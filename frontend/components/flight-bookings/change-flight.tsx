"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Search } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog, CONFIRM_BODY } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { Pagination, PAGE_SIZE } from "@/components/shared/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import {
  formatFlightMoney,
  formatFlightTime,
  type FlightChangeQuote,
  type FlightChangeResult,
} from "@/lib/flight-bookings/types";
import { formatDuration } from "@/lib/flights/query";
import type { Flight, FlightSearchItem, FlightSearchResponse } from "@/lib/flights/types";

/** A search reads at most this many pages for one day (10 flights each). */
const MAX_PAGES = 5;

/**
 * FLT-27 (bonus): move one confirmed leg to another flight on the same
 * route, cabin class and airline. Search a date, pick a flight, see the
 * quote (the difference to pay or the refund), confirm. A same or lower
 * fare is applied at once; a higher fare waits 10 minutes for payment,
 * which the trip page then shows with its countdown and pay button.
 */
export function ChangeFlight({
  legId,
  currentFlightId,
  from,
  to,
  cabinClass,
  departureDay,
  counts,
}: {
  legId: string;
  currentFlightId: string;
  from: string;
  to: string;
  cabinClass: string;
  /** The current flight's local departure day, "YYYY-MM-DD". */
  departureDay: string;
  counts: { adults: number; children: number; infants: number };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(departureDay);
  const [results, setResults] = useState<FlightSearchItem[] | null>(null);
  const [page, setPage] = useState(1);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<unknown>(null);
  const [quote, setQuote] = useState<(FlightChangeQuote & { flightId: string }) | null>(null);
  const [quoting, setQuoting] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState(false);

  async function search() {
    setSearching(true);
    setSearchError(null);
    setQuote(null);
    setQuoteError(null);
    try {
      // The same airline is required; the search has no airline filter, so
      // every page of that day is read and filtered here.
      const current = await apiFetch<Flight>(`/api/flights/${currentFlightId}`);
      const found: FlightSearchItem[] = [];
      for (let p = 1; p <= MAX_PAGES; p++) {
        const query = new URLSearchParams({
          from,
          to,
          date,
          cabinClass,
          adults: String(counts.adults),
          children: String(counts.children),
          infants: String(counts.infants),
          page: String(p),
        });
        const res = await apiFetch<FlightSearchResponse>(`/api/flights/search?${query}`);
        found.push(...res.outbound.data);
        if (p >= res.outbound.totalPages) break;
      }
      setResults(found.filter((f) => f.airline.id === current.airlineId && f.id !== currentFlightId));
      setPage(1);
    } catch (err) {
      setSearchError(err);
    } finally {
      setSearching(false);
    }
  }

  async function getQuote(flightId: string) {
    setQuoting(flightId);
    setQuoteError(null);
    try {
      const result = await apiFetch<FlightChangeQuote>(
        `/api/flight-bookings/${legId}/change-quote?flightId=${encodeURIComponent(flightId)}`,
      );
      setQuote({ ...result, flightId });
    } catch (err) {
      setQuote(null);
      setQuoteError(err);
    } finally {
      setQuoting(null);
    }
  }

  async function change() {
    if (!quote) return;
    const result = await apiFetch<FlightChangeResult>(`/api/flight-bookings/${legId}/change-flight`, {
      method: "PATCH",
      json: { flightId: quote.flightId, ...CONFIRM_BODY },
    });
    if (result.status === "Pending Payment") {
      toast.success(
        `Pay the difference of ${formatFlightMoney(result.amountDue, result.currency)} within 10 minutes to complete the change.`,
      );
    } else {
      toast.success(
        result.refundAmount > 0
          ? `Flight changed. ${formatFlightMoney(result.refundAmount, result.currency)} will be refunded.`
          : "Flight changed.",
      );
    }
    setOpen(false);
    setResults(null);
    setQuote(null);
    router.refresh();
  }

  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <CalendarClock aria-hidden className="mr-2 size-4" />
        Change flight
      </Button>
    );
  }

  const shown = results?.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) ?? [];
  const totalPages = results ? Math.max(1, Math.ceil(results.length / PAGE_SIZE)) : 1;

  return (
    <div className="grid gap-4 rounded-xl border p-4">
      <div>
        <h3 className="font-medium">Change to another flight</h3>
        <p className="text-sm text-muted-foreground">
          Same route ({from} → {to}), same cabin and airline. If the new fare is higher you pay the
          difference; if it is lower, the difference is refunded.
        </p>
      </div>

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor={`change-date-${legId}`}>Date</Label>
          <Input
            id={`change-date-${legId}`}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </div>
        <Button type="submit" disabled={searching || !date}>
          <Search aria-hidden className="mr-2 size-4" />
          {searching ? "Searching…" : "Find flights"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Close
        </Button>
      </form>

      {searching && <LoadingState rows={2} label="Searching flights" />}
      {searchError !== null && (
        <ErrorState title="Could not search flights" error={searchError} onRetry={() => void search()} />
      )}
      {!searching && results && results.length === 0 && (
        <EmptyState
          icon={CalendarClock}
          title="No other flights that day"
          description="There is no other flight on this route, cabin and airline with enough seats. Try another date."
        />
      )}
      {!searching && shown.length > 0 && (
        <ul className="grid gap-2">
          {shown.map((f) => {
            const cabin = f.cabins.find((c) => c.class === cabinClass);
            return (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                <div>
                  <p className="font-medium">
                    {f.flightNumber} · {formatFlightTime(f.departure)} → {formatFlightTime(f.arrival)}
                  </p>
                  <p className="text-muted-foreground">
                    {formatDuration(f.durationMinutes)}
                    {cabin && ` · ${formatFlightMoney(cabin.price, cabin.currency)} per seat · ${cabin.seatsAvailable} left`}
                  </p>
                </div>
                <Button size="sm" variant="outline" disabled={quoting !== null} onClick={() => void getQuote(f.id)}>
                  {quoting === f.id ? "Checking…" : "Select"}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {results && results.length > PAGE_SIZE && (
        <Pagination page={{ page, totalPages, total: results.length }} onPageChange={setPage} />
      )}

      {quoteError !== null && <ErrorState title="This flight cannot be chosen" error={quoteError} />}
      {quote?.to && (
        <section aria-label="Change quote" className="grid gap-2 rounded-lg bg-muted/50 p-4 text-sm">
          <p className="font-medium">
            {quote.from?.flightNumber} → {quote.to.flightNumber}, departing {formatFlightTime(quote.to.departure)}
          </p>
          <dl className="grid gap-1">
            <div className="flex justify-between gap-4">
              <dt>Current fare</dt>
              <dd>{formatFlightMoney(quote.oldFare, quote.currency)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>New fare ({quote.seats} seat(s))</dt>
              <dd>{formatFlightMoney(quote.newFare, quote.currency)}</dd>
            </div>
            <div className="flex justify-between gap-4 border-t pt-1 font-semibold">
              <dt>{quote.amountDue > 0 ? "To pay" : quote.refundAmount > 0 ? "Refund" : "Difference"}</dt>
              <dd>
                {formatFlightMoney(
                  quote.amountDue > 0 ? quote.amountDue : quote.refundAmount,
                  quote.currency,
                )}
              </dd>
            </div>
          </dl>
          <div className="flex justify-end">
            <Button onClick={() => setConfirming(true)}>Change to {quote.to.flightNumber}</Button>
          </div>
        </section>
      )}

      {quote?.to && (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={`Change to flight ${quote.to.flightNumber}?`}
          description={
            quote.amountDue > 0
              ? `You will have 10 minutes to pay the difference of ${formatFlightMoney(quote.amountDue, quote.currency)}. Your current flight is kept until it is paid.`
              : quote.refundAmount > 0
                ? `Your booking moves to the new flight now, and ${formatFlightMoney(quote.refundAmount, quote.currency)} is refunded.`
                : "Your booking moves to the new flight now, at the same fare."
          }
          confirmLabel="Change flight"
          cancelLabel="Keep my flight"
          onConfirm={change}
        />
      )}
    </div>
  );
}
