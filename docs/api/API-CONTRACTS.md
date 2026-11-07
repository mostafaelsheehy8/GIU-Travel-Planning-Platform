# Shared API and Integration Contracts

**Status: decided for Milestone 1 on 2026-11-07; see section 7.** These are integration decisions, not additional course requirements. The official project specification and requirements workbook remain authoritative.

## 1. API conventions

- Base path: `/api`
- Resource names: plural nouns; use consistent kebab-case paths.
- JSON request and response bodies unless an endpoint explicitly handles file upload.
- Document every endpoint in Swagger/OpenAPI.
- Use DTOs and server-side validation; reject unknown fields.
- Pagination (GEN-05): the `page` query parameter starts at 1, the page size is 10, and responses are `{ data, page, pageSize, total, totalPages }`. Filtering and sorting parameters are still to be agreed for each list.

## 2. Error responses

Agreed by Members 1 and 6 on 2026-11-07. Every error from an `HttpException` uses this shape:

```json
{
  "statusCode": 401,
  "message": "Authentication required",
  "error": "Unauthorized"
}
```

Validation failures use the same shape and add `details`, with one entry per failing field:

```json
{
  "statusCode": 400,
  "message": "Validation failed",
  "error": "Bad Request",
  "details": [
    { "field": "email", "messages": ["email must be an email"] }
  ]
}
```

- `details` appears only on validation failures. The global `ValidationPipe` in `backend/src/app.setup.ts` produces it, so modules need no extra code.
- **401** means not logged in or the session expired. **403** means logged in but not allowed.
- Document errors in Swagger with `ApiErrors` from `backend/src/common/api-errors.ts`.
- Do not return stack traces or secrets to clients.

## 3. Authentication and authorization

The Authentication/Administration owner should publish the agreed session/cookie behavior, role names, account status rules, and authorization guard/decorator interfaces before dependent modules integrate. The project specification's security requirements take precedence.

## 4. Cross-module contracts to agree

| Producer | Consumer(s) | Contract to publish |
|---|---|---|
| Authentication | All protected modules | Current-user shape, session validation, roles, account status, ownership helper |
| Flights | Flight bookings, itineraries | Flight identifier, availability representation, price/currency, schedule/time-zone representation |
| Hotels | Hotel reservations, itineraries | Hotel/room identifiers, inventory representation, price/currency, policy data |
| Payments | Flight and hotel booking flows | Payment-intent lifecycle, verified payment result, refund interface, idempotency behavior |
| Notifications | All feature modules | Notification creation interface and event payload |
| Shared infrastructure | All modules | Error format, pagination DTO, logging/audit interface, upload validation |
| FX rates | Itineraries/budgets | Rate lookup interface, base/quote currency, timestamp and failure behavior |

## 5. Booking and payment integration

- Booking modules must not mark a booking as paid based only on a client claim.
- Payment verification must be performed by the backend.
- Never store raw card details.
- Inventory holds, expiry, release, and concurrent booking behavior must be agreed across flight/hotel and payment owners.
- Hotel multi-room selection should be treated as one operation where required by the official criteria.
- Record required policy acceptance before payment where specified.
- Define idempotency and duplicate-request behavior for payment and booking operations.

## 6. Time and currency

- Store and exchange timestamps consistently; preserve airport/hotel local-time context where required.
- Agree on the representation of time zones and currency amounts.
- FX provider credentials must remain server-side.

## 7. Decisions log

Record each agreed decision here with date, decision, owner, and affected modules. Do not let individual modules make incompatible assumptions.

### Agreed by Members 1 and 6 (2026-11-07)

Mostafa Elsheehy proposed these, and Mostafa reports that Member 6 (Ahmed) confirmed them on 2026-11-07.

| Decision | Owner | Affected modules |
|---|---|---|
| Error, 401 and validation shapes as in section 2 (GPS-12). | Members 1, 6 | All |
| Pagination shape as in section 1. | Member 6 | All list endpoints |
| Member 6 seeds the attractions dataset with the GEN-12 reference data (specification section 5.1). | Member 6 | Member 7 |
| Member 6 implements `CurrencyCatalog`, `Notifications` and `AuditLog` from `integration.ports.ts`. | Member 6 | Member 1 |
| Member 6 adds a separate `NotificationsService.notify()` for Members 2, 3 and 5, and runs `Notifications` on the same service, so a user has one list and one unread count. | Member 6 | Members 2, 3, 5 |
| Provider events notify the provider's moderators (`UsersService.findModeratorIdsForProvider`) and users with upcoming Confirmed bookings, supplied by Members 3 and 5. | Members 1, 6 | Members 3, 5 |
| `AuditEntry.targetType` also covers post, comment, review and itinerary. Hiding content is audited as well as deleting it. | Members 1, 6 | Member 8 |
| After the auth merge, Member 6 changes the app setup: `rawBody: true`, static serving for uploads, `stripe`, `@nestjs/schedule`, and one `ScheduleModule.forRoot()` in `AppModule`. | Member 6 | Member 2 |


### Team decisions (2026-11-07)

Mostafa Elsheehy reports that the team asked him to decide these for them and to send them the result. Member 2 also reviewed the first group himself. These are team decisions, not workbook rules.

**Authentication**

| Decision | Owner | Affected modules |
|---|---|---|
| Add `POST /api/auth/refresh`. ACC-19 requires a refresh token, but the specification's endpoint table has no route that uses it. | Member 1 | All clients |
| ACC-10: the backend returns 401; the redirect back to the action belongs to the Milestone 2 frontend. | Member 1 | Frontend |
| ACC-04: login returns the `role`; the frontend chooses the role's home page. | Member 1 | Frontend |
| ACC-07a: the admin supplies the temporary password, as in ACC-13, and it must follow the password rules. | Member 1 | Admin |
| Admins cannot be suspended or reset through admin endpoints. Self-deactivated accounts cannot be reactivated by an admin. | Member 1 | Admin |

**Bookings and payments**

| Decision | Owner | Affected modules |
|---|---|---|
| The platform currency (PAY-04) is USD. Member 6 reports that the supported currencies in `Countries.csv` are EGP, AED, GBP, USD, EUR, JPY and SAR. | Member 6 | Members 2, 3, 4, 5 |
| Money is stored as integers in the smallest unit. | Member 6 | Members 2, 3, 4, 5 |
| If a provider is deactivated while a booking is Pending Payment, no new payment can start and the hold expires normally. A payment already in progress can complete. | Members 3, 5, 6 | Members 2, 4 |
| A required `{ "confirm": true }` body protects the actions that need confirmation: ACC-12, FLT-06, FLT-26, HTL-21, ITN-01 and ITN-07. | Each action's owner | Members 1, 2, 3, 5, 7 |

**Flights and reference data**

| Decision | Owner | Affected modules |
|---|---|---|
| Member 6 owns the Airport, City, Country, Currency and Attraction schemas and the idempotent reference seed (`npm run seed:reference`, added after the auth merge). Member 1 runs it once on the shared Atlas database. Member 2 owns `GET /api/airports` (FLT-02) and reads through Member 6's module, with no second Airport schema. | Members 2, 6 | Member 7 |
| References use the official dataset IDs, not Mongo `_id`: `iata_code` for airports, `city_id` for cities (a string such as `cairo`), `code` for countries and `attraction_id` for attractions. | Members 2, 6 | Members 3, 7 |
| Airline code is unique. Search and airline names have no extra limits such as a maximum of 9 passengers or a 100-character name. | Member 2 | Member 3 |
| A cabin can be added after a flight has bookings: only on Scheduled flights, each category at most once per flight, with no effect on existing bookings. | Member 2 | Member 3 |
| Member 2 owns the single `GET /api/flights/search` handler and a shared `SearchFlightsDto`. Member 3 adds the round-trip and passenger fields (FLT-12). | Members 2, 3 | Member 7 |
| When a flight is cancelled, Member 3's `cancelAllForFlight` cancels bookings, releases holds and notifies passengers. Member 2 notifies passengers of schedule changes. | Members 2, 3 | Member 6 |

**Airlines, hotels and booking lists**

| Decision | Owner | Affected modules |
|---|---|---|
| Airline code format is `/^[A-Z0-9]{2,3}$/`. The duplicate flight check uses the local departure date. | Member 2 | Member 3 |
| HTL-12: a minimum price above the maximum returns 400, the same as FLT-15. | Member 5 | Member 7 |
| Date-only rules, such as hotel check-in, cancellation and Completed, use `YYYY-MM-DD` and today's date in Africa/Cairo: `PLATFORM_TIME_ZONE` and `todayInPlatformZone()` in `backend/src/common/time.ts`. | Member 5 | Member 7 |
| A deactivated provider's details (`GET /api/hotels/:id`, `GET /api/flights/:id`) return 200 with `isActive: false` and no available rooms, not 404. New bookings are still refused. | Members 2, 5 | Members 3, 7 |
| Booking history (FLT-25, HTL-20): Pending Payment shows in Upcoming while the hold is active, with no reference yet. Expired is hidden from all three groups and stays in the database. | Members 3, 5 | |
| ACC-17 shows every booking, including Pending Payment and Expired with `reference: null`. | Member 1 | Members 3, 5 |
| Members 3 and 5 each write their own `BookingActivity` and `AdminBookingsSource`, and Member 1's adapter combines them. Each `list(query)` sorts by `dates.start` descending, then `id`, and returns its full total. For page N, the adapter requests page 1 with page size N x 10 from each source, merges, sorts and cuts out page N. | Members 1, 3, 5 | |
| Show content authors with `toPublicAuthor(user)` from `backend/src/users/public-author.ts`, using populate with `name status`. Never return an author's email. | Members 5, 7, 8 | |

### Authentication contract for other modules (Member 1)

**Every route requires login by default.** Do not add your own authentication.

```ts
import { OptionalAuth, Public, Roles, CurrentUser, AuthenticatedUser } from '../auth/decorators';
import { assertOwnerOrThrow, assertProviderModeratorOrThrow } from '../auth/ownership';
import { AccountStatus, ProviderType, Role } from '../users/user.enums';

@Public()                       // open to guests; no user is attached
@OptionalAuth()                 // open to guests; the user is attached if logged in
@Roles(Role.AIRLINE_MODERATOR)  // limit a route to roles
myRoute(@CurrentUser() user: AuthenticatedUser) {
  assertOwnerOrThrow(user, booking.userId, { allowAdmin: true }); // 403 unless owner or admin
  assertProviderModeratorOrThrow(user, ProviderType.HOTEL, hotelId); // 403 unless assigned
}
```

- **Current user** (`GET /api/auth/me`): `id`, `name`, `email`, `role`, `status`, `mustChangePassword`, `phone?`, `preferredCurrency?`, `assignedProvider?: { type, id }`, `createdAt`.
- **Roles:** `USER`, `ADMIN`, `HOTEL_MODERATOR`, `AIRLINE_MODERATOR`.
- **Account status:** `ACTIVE`, `SUSPENDED`, `DEACTIVATED`.
- **Status codes:** 401 not logged in or session expired; 403 wrong role, not the owner, or a password change is required; 423 account locked.
- **Guest access (ACC-10):** book, review and post routes stay login-only, so guests get 401. Use `@OptionalAuth()` for pages that differ by viewer.
- **Reference other users** with `MongooseSchema.Types.ObjectId` in `@Prop`. Using `Types.ObjectId` there stores plain strings.

**Content visibility (ACC-12, ACC-16).** Use `toPublicAuthor(user)`. For `DEACTIVATED` authors:

| Owner | Must do |
|---|---|
| Member 5 (Mohamed Nazmy) | Show their reviews as "Deleted user" |
| Member 7 (Baraa Tantawy) | Hide their public itineraries |
| Member 8 (Ali Sherif) | Hide their posts; show their comments as "Deleted user" |

`SUSPENDED` authors' content stays visible unless hidden through GEN-10.

**Provider-active contract (ACC-13, ACC-15).**

- Members 2 (Kareem Elayouty) and 4 (Mostafa Ayman) keep an `isActive` field on airlines and hotels, and each expose two service methods:
  - `findById(id)`: returns the record including `isActive`, or `null` if it does not exist.
  - `setActive(id, isActive)`: updates the flag and returns `ProviderActiveResult` (`'changed'`, `'unchanged'` or `'not_found'`), which the adapter passes through.
- Member 1 writes the `ProviderDirectory` adapter over those methods, so Members 2 and 4 do not implement that interface.
- Members 3 (Ali Issa) and 5 (Mohamed Nazmy) call `ProviderStatusService.assertBookable(type, id)` before a new booking. It returns 404 for an unknown provider and 409 for a deactivated one, and the service is available everywhere through the global `IntegrationModule`. It checks the provider only, so Member 3 also calls `FlightsService.findBookable(flightId, cabinId)`, which checks that the flight is Scheduled, has not departed, and has that cabin.
- Members 2 and 5 exclude inactive providers in their own search queries.
- Existing Confirmed bookings stay valid, so a deactivated provider's moderator can still edit and cancel its flights. This is a team decision, not a workbook rule. A suspended moderator still cannot log in.

**What Member 1 needs from others** is defined in `backend/src/integration/integration.ports.ts`.

| Owner | Interface | Used by |
|---|---|---|
| Members 2, 4 | `findById`, `setActive` on their services; Member 1 writes the `ProviderDirectory` adapter | ACC-13, ACC-15 |
| Members 3, 5 | `BookingActivity`: `hasUpcomingConfirmedBookings` | ACC-12 |
| Members 3, 5 | `AdminBookingsSource`: `list` | ACC-17 |
| Member 6 | `CurrencyCatalog`: `isSupported` | ACC-09 |
| Member 6 | `Notifications`: `publish`; `AuditLog`: `record` | ACC-15, ACC-16, GEN-01, GEN-07 |

**Admin routes owned elsewhere (Jira GPS-11):** Member 8 owns `/api/admin/reports` and `/api/admin/content`; Member 6 owns `/api/admin/audit-logs`.


### Contract for other modules (Member 6)

Member 6 (Ahmed Ouf, Jira GPS-9) owns payments, refunds, notifications, the audit log, reference data, uploads and the shared helpers below. Until Members 3 and 5 connect their booking modules, routes that need a booking return **501**.

**Endpoints**

| Method | Endpoint | Who | Requirement | Main errors |
|---|---|---|---|---|
| GET | `/api/bookings/:type/:id/policies` | USER, owner | PAY-02 | 400, 401, 403, 404, 501 |
| POST | `/api/bookings/:type/:id/accept-policies` | USER, owner | PAY-02 | 400 (`accepted` not `true`), 401, 403, 404, 409, 501 |
| POST | `/api/payments` | USER, owner | PAY-01 | 400, 401, 403, 404, 409, 501, 503 |
| POST | `/api/payments/webhook` | Stripe only (public) | PAY-01 | 400 (bad signature), 503 |
| POST | `/api/payments/:id/retry` | USER, owner | PAY-01 | 400, 401, 403, 404, 409, 501, 503 |
| GET | `/api/payments/:id` | USER, owner | PAY-01 | 400, 401, 403, 404 |
| GET | `/api/refunds/:id` | USER, owner | PAY-03 | 400, 401, 403, 404 |
| GET | `/api/notifications?page=` | Logged in | GEN-01 | 400, 401 |
| GET | `/api/notifications/unread-count` | Logged in | GEN-01 | 401 |
| PATCH | `/api/notifications/:id/read` | Logged in, owner | GEN-01 | 400, 401, 403, 404 |
| GET | `/api/admin/audit-logs?page=` | ADMIN | GEN-07 | 400, 401, 403 |

`:type` is `flight` or `hotel`. Swagger at `/api/docs` lists every response shape.

**Payment flow (PAY-01, PAY-02, PAY-04, GEN-11)**

1. The booking module creates the booking as Pending Payment with a hold (Members 3, 5).
2. The user reads `GET .../policies`, then sends `POST .../accept-policies` with `{ "accepted": true }`. Accepting again keeps the first time.
3. `POST /api/payments` with `{ bookingType, bookingId }` checks the owner, Pending Payment, an active hold, the accepted policies and `ProviderStatusService.assertBookable` for every `providerIds` entry. It returns a Stripe `clientSecret` and `holdExpiresAt`. One payment per booking: a second request returns 409.
4. The browser confirms the card with Stripe Elements. Card details never reach the API.
5. Only the signed Stripe webhook confirms a booking (`confirmPaid`). Repeated events are handled once. A payment that succeeds after the hold ended is refunded in full with reason `HOLD_EXPIRED`.
6. After a failed attempt, `POST /api/payments/:id/retry` reuses the same PaymentIntent while the hold lasts, with the same provider check.
7. Every minute one job calls `expireHolds(now)` on each booking module and cancels the expired bookings' PaymentIntents.

Payment status: `Pending`, `Succeeded`, `Failed`, `Cancelled`. Refund status: `Pending`, `Refunded`, `Failed`. Amounts are integer cents of `PLATFORM_CURRENCY` (`USD`, `backend/src/common/currency.ts`).

**Members 3 and 5 implement** `PaymentTarget` from `backend/src/integration/payment.ports.ts`, registered as `FLIGHT_PAYMENT_TARGET` or `HOTEL_PAYMENT_TARGET`, for example `{ provide: HOTEL_PAYMENT_TARGET, useExisting: HotelReservationsService }`. Member 1 does the final wiring.

- `getPayable`: `totalAmount` in cents, `holdExpiresAt`, and `providerIds` with every airline or hotel (two for a round trip on different airlines).
- `confirmPaid`: atomic and safe to repeat. Only Pending Payment with an unexpired hold becomes Confirmed; otherwise return `not_payable`.
- `expireHolds(now)`: Pending Payment to Expired, release seats or rooms, return the expired ids.
- `getPolicies`: the policies as snapshotted when the hold was created.
- `findUserIdsWithUpcomingConfirmedBookings`: for provider notices (ACC-15).

**Services Member 6 provides** (all from the global `IntegrationModule`; do not import Member 6's modules):

| Inject | Method | Used by |
|---|---|---|
| `REFUNDS` | `issueRefund({ bookingType, bookingId, amount, reason })`: Stripe refund; `null` for 0; repeating returns the existing refund. `findForBooking(type, id)` for booking details. | Members 3, 5 (FLT-06, FLT-26, HTL-21) |
| `NOTIFIER` | `notify(userIds, type, payload)` with `BOOKING_CONFIRMED`, `BOOKING_CANCELLED`, `REFUND_UPDATED` or `FLIGHT_SCHEDULE_CHANGED` | Members 2, 3, 5 (GEN-01) |
| `UploadsService` | GEN-08, see below | Members 2, 4, 7, 8 |
| `ProviderStatusService` | `assertBookable(type, id)` (Member 1's service; payments calls it too) | Members 3, 5 |

Reference data (GEN-12) is the exception: import `ReferenceDataModule` and use `ReferenceDataService.findByIata(code)`, `listAirports({ q, page })` and `isSupportedCurrency(code)`. Data comes from the official CSVs in `backend/src/reference-data/data` (`npm run seed:reference`).

Shared helpers in `backend/src/common`: `PageQueryDto`, `pageOffset`, `toPage` and `PAGE_SIZE` (pagination.ts), `ApiErrors` (api-errors.ts), `ParseObjectIdStringPipe`, `todayInPlatformZone()` (time.ts) and `PLATFORM_CURRENCY`.

**Uploads (GEN-08)**

JPG or PNG only, up to 5 MB each, at most 5 images per post, activity or hotel and 1 logo per airline. Files are stored under `UPLOAD_DIR` and served at `/uploads/...`, outside `/api` and without login. Each owner adds the route to their own controller:

| Kind | Multipart field | Max | Owner and route |
|---|---|---|---|
| `post` | `images` | 5 | Member 8, `POST /api/posts/:id/images` |
| `activity` | `images` | 5 | Member 7, `POST /api/activities/:id/images` |
| `hotel` | `images` | 5 | Member 4, hotel photos (HTL-01) |
| `airline-logo` | `logo` | 1 | Member 2, airline logo (FLT-01) |

```ts
import { UploadedFiles } from '@nestjs/common';
import { ImageUpload, SavedImageDto } from '../uploads/image-upload';
import type { UploadedImageFile } from '../uploads/uploads.constants';
import { UploadsService } from '../uploads/uploads.service';

@Post(':id/images')
@ImageUpload('post') // interceptor, multipart body and 400/413/415 in Swagger
async addImages(@Param('id') id: string, @UploadedFiles() files: UploadedImageFile[], @CurrentUser() user: AuthenticatedUser) {
  const post = await this.findOwnedPost(id, user);                    // your own 404/403 checks first
  const saved = await this.uploads.saveImages(files, { kind: 'post', existingCount: post.images.length });
  // Guard against two uploads at once: only push if the total stays within 5.
  const res = await this.posts.updateOne(
    { _id: id, [`images.${5 - saved.length}`]: { $exists: false } },
    { $push: { images: { $each: saved } } },
  );
  if (res.modifiedCount === 0) {
    await this.uploads.remove(saved.map((image) => image.url));
    throw new BadRequestException('At most 5 images are allowed');
  }
}
```

- Store the returned `{ id, url, contentType, size }` (`SavedImageDto` for Swagger). `url` is relative to the server, e.g. `/uploads/posts/<id>.jpg`.
- Removing an image (`DELETE .../images/:imageId`): pull it from your document, then call `uploads.remove(url)`. Also remove the files when you delete the post, activity or hotel.
- Airline logo: `uploads.replaceLogo(files, airline.logo?.url, async (logo) => { /* save logo on the airline */ })`. It saves the new file, runs your save, then deletes the old file. If your save fails, the new file is deleted and the old logo stays.
- A route that also takes text fields uses `@UseInterceptors(ImageUploadInterceptor(kind))` with its own `ApiBody`, reusing `imageFieldSchema(kind)` and `ApiErrors(IMAGE_UPLOAD_ERRORS)`.
- Rejections all use the section 2 error shape. Nothing is written when any file in the request is rejected.

**Member 6 decisions (2026-11-08)**

Proposed by Member 6 for GEN-08, which does not specify them. Members 2, 4, 7 and 8 to confirm.

| Decision | Owner | Affected modules |
|---|---|---|
| A file over 5 MB returns 413; a type other than JPG or PNG (checked by the file's first bytes, not only its declared type) returns 415; too many files, no file or an unexpected field returns 400. | Member 6 | Members 2, 4, 7, 8 |
| The owner passes `existingCount` from its own document; there is no separate uploads collection. | Member 6 | Members 2, 4, 7, 8 |
| Uploading a logo for an airline that already has one replaces it, keeping 1 logo. | Member 6 | Member 2 |

## 8. Updated project-description clarifications (2026-11-04)

The updated highlighted project description is stored at `docs/Official_Project_Specification.pdf`. Apply these clarifications during implementation and integration:

- **Airport time zones:** airport reference data includes an IANA time-zone identifier in `Airports.csv`. Preserve/use that identifier for flight schedule display and time calculations; do not infer time zones from airport names or hard-code offsets.
- **Supported currencies:** use the currency codes listed in `Countries.csv` as the supported-currency reference set. Keep currency codes explicit in amounts and FX-rate contracts.
- **Provider deactivation:** add administrator operations `PATCH /api/admin/providers/:type/:id/deactivate` and `PATCH /api/admin/providers/:type/:id/reactivate`, where `:type` is `hotel` or `airline`. Provider deactivation is distinct from suspending its moderator account. A deactivated provider is hidden from search and cannot receive new bookings; existing Confirmed bookings remain valid; affected parties receive an in-app notification.
- **Authentication endpoint mapping:** `POST /api/auth/register` maps to `ACC-01`; `GET /api/auth/me` maps to `ACC-04, ACC-19`. Admin-assisted password reset is `POST /api/admin/users/:id/reset-password` (`ACC-07a`). Email verification and email-based password recovery remain optional as marked in the specification/workbook.
- **Airport endpoint mapping:** `GET /api/airports` maps to `FLT-02` (not FLT-03).
- **Hotel policy endpoint mapping:** `PUT /api/hotels/:id/policies` maps to `HTL-09, HTL-10`.
- **Itinerary hotel endpoint mapping:** `GET /api/itineraries/:id/hotels` maps to `ITN-25`.
- **Blog endpoint mapping:** `GET /api/posts` maps to `BLG-02, BLG-09`; `GET /api/tags/:tag/posts` maps to `BLG-08`. Do not treat removed optional mappings as mandatory requirements.

These endpoint-to-requirement mappings are taken from the updated project description. The workbook remains authoritative for each requirement's full behavior and acceptance criteria.
