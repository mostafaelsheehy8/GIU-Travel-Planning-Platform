import { formatMoney } from "@/lib/format";
import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookingsSection } from "@/components/itineraries/bookings-section";
import { BudgetSummarySection } from "@/components/itineraries/budget-summary-section";
import { BudgetUnavailable } from "@/components/itineraries/budget-unavailable";
import { DaysSection } from "@/components/itineraries/days-section";
import { DownloadPdfButton } from "@/components/itineraries/download-pdf-button";
import { DisplayCurrencyMenu } from "@/components/itineraries/display-currency-menu";
import {
  type EditorTab,
  EditorTabs,
} from "@/components/itineraries/editor-tabs";
import { ItineraryFormDialog } from "@/components/itineraries/itinerary-form-dialog";
import { LookupsSection } from "@/components/itineraries/lookups-section";
import { VisibilityButton } from "@/components/itineraries/visibility-button";
import { Badge } from "@/components/ui/badge";
import { ApiError } from "@/lib/api/errors";
import { publicFetch } from "@/lib/api/public";
import { getCurrentUser, serverFetch } from "@/lib/api/server";
import { dayCountLabel, formatCalendarDate } from "@/lib/itineraries/format";
import type {
  BookingLink,
  BudgetSummary,
  City,
  Country,
  ItineraryDetail,
} from "@/lib/itineraries/types";

export const metadata: Metadata = { title: "Edit itinerary" };

/** ITN-09: each city group's subtotal in the display currency, for groups with costs. */
function groupSubtotals(
  summary: BudgetSummary | null,
): Map<number, string> | undefined {
  const currency = summary?.converted?.currency;
  if (!summary || !currency) return undefined;
  return new Map(
    summary.groups
      .filter((g) => g.totals.length > 0 && g.converted)
      .map((g) => [g.groupNumber, formatMoney(g.converted!.total, currency)]),
  );
}

/**
 * The itinerary editor (ITN-05 to ITN-20), with a Days and a Budget tab
 * (?tab=budget, ?currency= for ITN-18). SSR + Client Components
 * (spec section 9): the itinerary is private, so it is loaded on the server
 * for each request with the visitor's cookies; the editing controls are
 * Client Components that call the API and then refresh this page, so day
 * numbers, dates and city groups always come from the backend.
 */
export default async function ItineraryEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; currency?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const tab: EditorTab =
    query.tab === "budget" ||
    query.tab === "lookups" ||
    query.tab === "bookings"
      ? query.tab
      : "days";
  // ITN-18: chosen on the Budget tab and kept in the tab links, so the Days
  // subtotals and the PDF use it too. Anything that is not a code is ignored.
  const requestedCurrency = /^[A-Z]{3}$/.test(query.currency ?? "")
    ? query.currency
    : undefined;

  // Everything is requested at once. publicFetch and getCurrentUser never
  // throw, and the summary never rejects: its error is kept for the Budget
  // tab, so nothing is left unhandled when the page stops early (an expired
  // session redirects from the itinerary request). Only the itinerary needs
  // error handling here.
  const itineraryRequest = serverFetch<ItineraryDetail>(
    `/api/itineraries/${encodeURIComponent(id)}`,
  );
  const summaryRequest: Promise<{
    summary: BudgetSummary | null;
    error: unknown;
  }> = serverFetch<BudgetSummary>(
    `/api/itineraries/${encodeURIComponent(id)}/budget-summary${requestedCurrency ? `?currency=${requestedCurrency}` : ""}`,
  ).then(
    (summary) => ({ summary, error: null }),
    (error: unknown) => ({ summary: null, error }),
  );
  const others = Promise.all([
    // Reference data rarely changes, so it is cached for an hour.
    publicFetch<Country[]>("/api/countries", 3600),
    publicFetch<City[]>("/api/cities", 3600),
    getCurrentUser(),
  ]);
  let itinerary: ItineraryDetail;
  try {
    itinerary = await itineraryRequest;
  } catch (err) {
    // Not found, not an id, or someone else's: the same "not found" page for all three.
    if (err instanceof ApiError && [400, 403, 404].includes(err.status))
      notFound();
    throw err;
  }
  const [countryList, cityList, user] = await others;
  // The Budget tab needs the summary to render. The Days tab does not wait
  // for it: the group subtotals stream in when it arrives (it can take up to
  // the backend's 5-second rate timeout when FXRatesAPI is down).
  const budget = tab === "budget" ? await summaryRequest : null;
  if (budget?.error && !(budget.error instanceof ApiError)) throw budget.error; // e.g. a redirect
  const countries = countryList ?? [];
  const cities = cityList ?? [];
  // Only the starting value of a cost's currency field: the user's preferred
  // currency (ACC-09), else the first country's, else the platform's USD.
  const defaultCurrency =
    user?.preferredCurrency ??
    countries.find((c) => c.code === itinerary.countryCodes[0])?.currency ??
    "USD";
  const countryName = new Map(countries.map((c) => [c.code, c.name]));

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <Link
        href="/account/itineraries"
        className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        My itineraries
      </Link>

      <header className="grid gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid min-w-0 gap-1">
            <h1 className="text-2xl font-semibold tracking-tight break-words">
              {itinerary.title}
            </h1>
            <p className="text-sm text-muted-foreground">
              {itinerary.countryCodes
                .map((code) => countryName.get(code) ?? code)
                .join(", ")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ItineraryFormDialog
              countries={countries}
              itinerary={itinerary}
              variant="outline"
            />
            <VisibilityButton
              id={itinerary.id}
              visibility={itinerary.visibility}
            />
            <DownloadPdfButton
              itineraryId={itinerary.id}
              title={itinerary.title}
              currency={requestedCurrency}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>
            {itinerary.endDate
              ? `${formatCalendarDate(itinerary.startDate)} – ${formatCalendarDate(itinerary.endDate)}`
              : `Starts ${formatCalendarDate(itinerary.startDate)}`}
          </span>
          <span aria-hidden>·</span>
          <span>{dayCountLabel(itinerary.dayCount)}</span>
          <Badge
            variant={
              itinerary.visibility === "PUBLIC" ? "default" : "secondary"
            }
          >
            {itinerary.visibility === "PUBLIC" ? "Public" : "Private"}
          </Badge>
          {itinerary.isHidden && (
            <Badge variant="destructive">Hidden by an admin</Badge>
          )}
        </div>

        {itinerary.clonedFrom && (
          <p className="text-sm text-muted-foreground">
            Cloned from an itinerary by{" "}
            <span className="font-medium text-foreground">
              {itinerary.clonedFrom.author.name}
            </span>
          </p>
        )}
      </header>

      <EditorTabs
        itineraryId={itinerary.id}
        current={tab}
        currency={requestedCurrency}
      />

      {tab === "days" ? (
        <DaysSection
          itinerary={itinerary}
          cities={cities}
          defaultCurrency={defaultCurrency}
          groupSubtotals={summaryRequest.then((result) =>
            groupSubtotals(result.summary),
          )}
        />
      ) : tab === "lookups" ? (
        <LookupsSection itinerary={itinerary} cities={cities} />
      ) : tab === "bookings" ? (
        <BookingsSection
          itineraryId={itinerary.id}
          // ITN-27: only this tab needs them; an error goes to the error page.
          links={await serverFetch<BookingLink[]>(
            `/api/itineraries/${itinerary.id}/bookings`,
          )}
        />
      ) : (
        <section aria-labelledby="budget-heading" className="grid gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2
              id="budget-heading"
              className="text-lg font-semibold tracking-tight"
            >
              Budget
            </h2>
            <DisplayCurrencyMenu
              itineraryId={itinerary.id}
              // The backend's default: ?currency=, else the preferred currency, else USD.
              value={
                budget?.summary?.converted?.currency ??
                requestedCurrency ??
                user?.preferredCurrency ??
                "USD"
              }
            />
          </div>
          {budget?.summary ? (
            <BudgetSummarySection summary={budget.summary} cities={cities} />
          ) : budget?.error instanceof ApiError ? (
            <BudgetUnavailable
              status={budget.error.status}
              // A 400 names the field: here an unsupported ?currency=.
              message={
                budget.error.fieldErrors.currency?.join(" ") ??
                budget.error.message
              }
            />
          ) : null}
        </section>
      )}
    </div>
  );
}
