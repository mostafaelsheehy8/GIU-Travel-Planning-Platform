# Shared components (Member 6, GPS-58)

Building blocks every page needs for GEN-02, GEN-03, GEN-04, GEN-05, GEN-08, GEN-12, GEN-16 and PAY-03. They use `components/ui` (shadcn) and the API helpers in `lib/api`, so they match the backend contract:

- Errors: `{ statusCode, message, error, details?: [{ field, messages }] }`, thrown as `ApiError` by `apiFetch` / `serverFetch`.
- Pages: `{ data, page, pageSize: 10, total, totalPages }` (`Page<T>` in `lib/api/types.ts`).

| Component | File | Server Component? |
|---|---|---|
| `FieldErrors`, `fieldMessages` | `field-errors.tsx` | yes |
| `ConfirmDialog`, `CONFIRM_BODY` | `confirm-dialog.tsx` | client only |
| `EmptyState`, `EmptyTableRow` | `empty-state.tsx` | yes |
| `Pagination`, `PAGE_SIZE` | `pagination.tsx` | yes (link mode) |
| `LoadingState`, `Spinner`, `ErrorState`, `SuccessMessage` | `feedback.tsx` | can be rendered from one; function props need a client parent |
| `ImageUpload`, `checkImage`, `IMAGE_RULES` | `image-upload.tsx` | client only |
| `AirportPicker`, `Airport`, `airportLabel` | `airport-picker.tsx` | client only |
| `PlacePicker`, `CityPicker`, `CountryPicker` | `place-picker.tsx` | client only |
| `CurrencyPicker`, `currencyName` | `currency-picker.tsx` | client only |
| `RefundStatus`, `RefundLike` | `refund-status.tsx` | yes |
| `formatMoney`, `formatDate`, `formatDateTime`, `minorUnitDigits` | `lib/format.ts` (import from `@/lib/format`) | yes |

Please use these instead of making your own copies, and tell Member 6 if something is missing.

---

## FieldErrors (GEN-02)

Shows the API's messages for one field under its input. Pass the caught error and the field name as the DTO calls it.

```tsx
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { FormAlert } from "@/components/forms/form-alert";
import { errorMessage } from "@/lib/api/errors";

const [error, setError] = useState<unknown>(null);
// in submit: try { await apiFetch(...) } catch (err) { setError(err); }

<FormAlert>{error ? errorMessage(error) : null}</FormAlert>
<Label htmlFor="title">Title</Label>
<Input id="title" name="title"
  aria-invalid={!!fieldMessages(error, "title")} aria-describedby="title-error" />
<FieldErrors id="title-error" error={error} field="title" />
```

`<FieldErrors id="x" messages={["..."]} />` also works. It takes the same props as `components/forms/field-error.tsx`.

## ConfirmDialog (GEN-03)

Use it before every delete or cancel. Send `CONFIRM_BODY` (`{ confirm: true }`), which the backend requires. If `onConfirm` throws, the dialog stays open and shows the API's message. If it succeeds, the dialog closes.

```tsx
"use client";
import { ConfirmDialog, CONFIRM_BODY } from "@/components/shared/confirm-dialog";

<ConfirmDialog
  trigger="Cancel booking"
  title="Cancel this booking?"
  description="The refund follows the airline's cancellation policy."
  confirmLabel="Cancel booking"
  cancelLabel="Keep booking"
  onConfirm={async () => {
    await apiFetch(`/api/flight-bookings/${id}/cancel`, { method: "POST", json: CONFIRM_BODY });
    toast.success("Booking cancelled.");
    router.refresh();
  }}
/>
```

To open it from a menu item instead, control it yourself: `open={open} onOpenChange={setOpen}`, with no `trigger`.

## EmptyState (GEN-04)

```tsx
import { EmptyState, EmptyTableRow } from "@/components/shared/empty-state";
import { Plane } from "lucide-react";

{page.total === 0 ? (
  <EmptyState icon={Plane} title="No flights found"
    description="Try different dates or airports."
    action={<Link href="/flights" className={buttonVariants({ variant: "outline" })}>Clear search</Link>} />
) : (/* list */)}

// Inside a <TableBody>:
{rows.length === 0 && <EmptyTableRow colSpan={5}>No bookings yet.</EmptyTableRow>}
```

## Pagination (GEN-05)

Pass the `Page<T>` from the API. On a server page, pass the other query values so filters stay when the page changes.

```tsx
// app/hotels/page.tsx (Server Component)
import { Pagination } from "@/components/shared/pagination";

const sp = await searchParams;
const result = await serverFetch<Page<Hotel>>(`/api/hotels/search?${new URLSearchParams(sp)}`);
<Pagination page={result} params={{ city: sp.city, checkIn: sp.checkIn }} />
```

```tsx
// Client list that keeps the page in state
<Pagination page={result} onPageChange={(p) => setPage(p)} />
```

When everything fits on one page, it shows only "N in total". On phones, the page numbers are hidden and Previous and Next stay.

## Feedback (GEN-16)

```tsx
import { LoadingState, Spinner, ErrorState, SuccessMessage } from "@/components/shared/feedback";

// app/flights/loading.tsx
export default function Loading() { return <LoadingState rows={4} label="Loading flights" />; }

// Client fetch
if (loading) return <LoadingState />;
if (error) return <ErrorState error={error} onRetry={() => void load()} />;

<SuccessMessage action={<Link href={`/account/bookings/${b.id}`}>View booking</Link>}>
  Your booking is confirmed.
</SuccessMessage>

<Button disabled={pending}>{pending ? <Spinner label="Saving…" /> : "Save"}</Button>
```

For short notices, use `toast.success(...)` / `toast.error(...)` from `sonner`. It's already mounted in the layout.

## ImageUpload (GEN-08)

The limits match the backend: JPG or PNG, 5 MB each, at most 5 images per post, activity or hotel, and 1 airline logo. `existingCount` counts the images the owner already has, so the user can't go over the total. Files that break a rule are refused before upload. API errors (400 too many, 413 too large, 415 wrong type) appear in the shared error style.

```tsx
"use client";
import { ImageUpload } from "@/components/shared/image-upload";

// Upload straight away (multipart field "images", or "logo" for airline-logo)
<ImageUpload kind="post" existingCount={post.images.length}
  uploadPath={`/api/posts/${post.id}/images`}
  onUploaded={() => router.refresh()} />

// Pick only, and send the files with your own form
const [files, setFiles] = useState<File[]>([]);
<ImageUpload kind="activity" onChange={setFiles} />
```

`method` defaults to `POST`. Pass `"PUT"` or `"PATCH"` if your route uses one.

## Reference pickers (GEN-12)

Each picker reads a public reference route and returns the official dataset ID, which is what the API expects (API-CONTRACTS: references use dataset IDs, not Mongo `_id`).

| Picker | Route | Value |
|---|---|---|
| `AirportPicker` | `GET /api/airports?q=&page=` (searched on the server, 10 per page) | the `Airport`; send `iataCode` |
| `CityPicker` | `GET /api/cities` (`?countryCode=` when limited) | `{ cityId }`, e.g. `{ cityId: "cairo" }` |
| `CountryPicker` | `GET /api/countries` | `{ countryCode }`, e.g. `{ countryCode: "EG" }` |
| `PlacePicker mode="either"` | both of the above | `{ cityId }` or `{ countryCode }` |
| `CurrencyPicker` | `GET /api/currencies` | the code, e.g. `"EGP"` |

Countries, cities and currencies are short lists. Each one is fetched once per page load, shared by every picker on the page, and searched in the browser. If a list can't load, the dropdown shows the error and a "Try again" button.

### AirportPicker

```tsx
"use client";
import { AirportPicker, type Airport } from "@/components/shared/airport-picker";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";

const [from, setFrom] = useState<Airport | null>(null);

<AirportPicker id="from" label="From" value={from} onChange={setFrom}
  invalid={!!fieldMessages(error, "from")} describedBy="from-error" />
<FieldErrors id="from-error" error={error} field="from" />

// send from?.iataCode to the API
```

Pass `name="from"` to add a hidden input with the IATA code for a plain `<form>`.

### CityPicker and CountryPicker

```tsx
"use client";
import { CityPicker, CountryPicker, type CityValue, type CountryValue } from "@/components/shared/place-picker";

const [country, setCountry] = useState<CountryValue | null>(null);
const [city, setCity] = useState<CityValue | null>(null);

<CountryPicker id="country" label="Country" value={country} onChange={setCountry} />
<CityPicker id="city" label="City" value={city} onChange={setCity}
  invalid={!!fieldMessages(error, "cityId")} describedBy="city-error" />
<FieldErrors id="city-error" error={error} field="cityId" />

// send city?.cityId / country?.countryCode to the API
```

To list only one country's cities, pass `countryCode="EG"` to `CityPicker`. `name` adds a hidden input with the ID for a plain `<form>`. Both components are `PlacePicker` with `mode="city"` or `mode="country"`.

### PlacePicker, either mode

For a field that takes a city or a whole country, such as a search filter. It shows a Country box, then an optional City box limited to that country. The value is the city once one is chosen, otherwise the country.

```tsx
import { PlacePicker, type PlaceValue } from "@/components/shared/place-picker";

const [place, setPlace] = useState<PlaceValue | null>(null);

<PlacePicker mode="either" id="where" label="Where" value={place} onChange={setPlace} />

const query = !place ? {} : "cityId" in place ? { cityId: place.cityId } : { countryCode: place.countryCode };
```

Either mode has no `name` prop. Read the value from `onChange`.

### CurrencyPicker

```tsx
"use client";
import { CurrencyPicker } from "@/components/shared/currency-picker";

const [currency, setCurrency] = useState<string | null>("USD");

<CurrencyPicker id="currency" label="Currency" value={currency} onChange={setCurrency}
  invalid={!!fieldMessages(error, "currency")} describedBy="currency-error" />
<FieldErrors id="currency-error" error={error} field="currency" />
```

Options look like "EGP — Egyptian Pound", using the browser's currency names, the same as the profile page. Search matches the code or the name. `name` adds a hidden input with the code.

## RefundStatus (PAY-03)

Shows a refund's status (Pending, Refunded, Failed) with its amount, for the booking details pages. Pass the `refund` object that both details already return (hotel `GET /api/hotel-bookings/:id`, flight `GET /api/flight-bookings/:id`); it is `null` when no refund was issued.

```tsx
import { RefundStatus } from "@/components/shared/refund-status";

{booking.status === "Cancelled" &&
  (booking.refund ? (
    <RefundStatus refund={booking.refund} />
  ) : (
    <p className="text-sm">No refund has been issued.</p>
  ))}

<RefundStatus refund={booking.refund} compact /> // badge and amount only, for a table cell
```

The amount goes through `formatMoney`, so pass the cents as the API sends them. An unknown status is still shown, as plain text.

## Formatting: money and dates

The helpers are in `lib/format.ts`, next to the other shared utilities, and pages already import them. They never throw: a missing or invalid value gives `""`.

### formatMoney (PAY-04, ITN-18)

Amounts from the API are integers in the currency's smallest unit (cents). Pass them as they are. USD is the default, since it's the platform currency.

```tsx
import { formatMoney } from "@/lib/format";

formatMoney(booking.totalPrice)            // "$1,250.00"
formatMoney(-2500)                         // "-$25.00", a refund
formatMoney(0)                             // "$0.00"
formatMoney(total.amount, displayCurrency) // ITN-18: "EGP 9.99", "¥1,500"
```

JPY has no decimals (API-CONTRACTS), so `formatMoney(1500, "JPY")` is ¥1,500, not ¥15. Every other supported currency divides by 100. `minorUnitDigits(currency)` returns that number of decimals.

### formatDateTime and formatDate (GEN-06)

Dates are shown in English, day first: "4 Dec 2026, 14:30". Pass `timeZone` (an IANA zone) to show the time in that zone, including daylight saving. Flight times must use the airport's zone, never a fixed offset. Without `timeZone`, the browser's own zone is used.

```tsx
import { formatDate, formatDateTime } from "@/lib/format";

formatDateTime(flight.departureAt, { timeZone: flight.from.timeZone }) // "4 Dec 2026, 14:30" in Cairo
formatDateTime(flight.arrivalAt, { timeZone: flight.to.timeZone })     // the arrival airport's time
formatDateTime(comment.createdAt)                                      // the visitor's own zone
formatDateTime(payment.paidAt, { withTime: false })                    // "4 Dec 2026"
formatDate(booking.checkIn)                                            // the same, shorter
```

`withTime` defaults to true. An unknown time zone gives `""` rather than a time in the wrong zone.

If the value is already local, like the API's `local` field (`"2026-12-01T08:30:00"`, with no Z or offset), pass `asLocal: true` to show it exactly as written, with no conversion. Add `showZone: true` with `timeZone` to append the zone name: `formatDateTime(dep.local, { asLocal: true, timeZone: dep.timeZone, showZone: true })` gives "1 Dec 2026, 08:30 (Africa/Cairo)". A Date, or a string with Z or an offset, gives `""` in this mode.
