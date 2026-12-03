# Shared components (Member 6, GPS-58)

Building blocks every page needs for GEN-02, GEN-03, GEN-04, GEN-05, GEN-08, GEN-12 and GEN-16. They use `components/ui` (shadcn) and the API helpers in `lib/api`, so they match the backend contract:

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

Only **airports** have a backend endpoint today (`GET /api/airports?q=&page=`, public, 10 per page). There's no picker for countries, cities or currencies yet, because the API has no route for them.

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
