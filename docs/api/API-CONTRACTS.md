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
| The platform currency (PAY-04) is EGP (changed from USD on 2026-12-11 for the final evaluation pack). Member 6 reports that the supported currencies in `Countries.csv` are EGP, AED, GBP, USD, EUR, JPY and SAR. | Member 6 | Members 2, 3, 4, 5 |
| Money is stored as integers in the smallest unit. | Member 6 | Members 2, 3, 4, 5 |
| If a provider is deactivated while a booking is Pending Payment, no new payment can start and the hold expires normally. A payment already in progress can complete. | Members 3, 5, 6 | Members 2, 4 |
| A required `{ "confirm": true }` body protects the actions that need confirmation: ACC-12, FLT-06, FLT-26, HTL-21, ITN-01 and ITN-07. | Each action's owner | Members 1, 2, 3, 5, 7 |
| Added 2026-12-06 for the payment page (PAY-01): `GET /api/bookings/:type/:id/payment` returns the payment already started for the user's booking (`PaymentDto`, no client secret), or 404 if none has started. The page calls it first: on 404 it starts one with `POST /api/payments`; for a Pending or Failed payment it resumes with `POST /api/payments/:id/retry`. A booking has at most one payment, so existing routes are unchanged. | Member 6 | Frontend |
| Added 2026-12-07 for change payments (FLT-27 bonus): `GET /api/bookings/flight/:id/payment?changeId=` returns the payment of that pending flight change (stored under the change id), or 404 if none has started. A second `POST /api/payments` with the same `changeId` returns 409, so after a reload the page finds the payment here and resumes it with `POST /api/payments/:id/retry`. The change must belong to the booking in the path (404 otherwise). Without `changeId` the route is unchanged. | Member 6 | Frontend |
| Changed 2026-12-10 (GEN-01, PAY-03): in a `REFUND_UPDATED` notification, `bookingId` is now always the booking the user can open (`GET /api/flight-bookings/:id`). A refund recorded under a FLT-27 change id (a cheaper flight, an expired change payment, or an extra part of a split cancellation) sends the trip's booking id as `bookingId` and the change id as `changeId`; other refunds have no `changeId`. Notifications created before this change keep the change id. | Member 6 | Frontend |

**Flights and reference data**

| Decision | Owner | Affected modules |
|---|---|---|
| Member 6 owns the Airport, City, Country, Currency and Attraction schemas and the idempotent reference seed (`npm run seed:reference`, added after the auth merge). Member 1 runs it once on the shared Atlas database. Member 2 owns `GET /api/airports` (FLT-02) and reads through Member 6's module, with no second Airport schema. | Members 2, 6 | Member 7 |
| References use the official dataset IDs, not Mongo `_id`: `iata_code` for airports, `city_id` for cities (a string such as `cairo`), `code` for countries and `attraction_id` for attractions. | Members 2, 6 | Members 3, 7 |
| Added 2026-12-03 for the Milestone 2 pickers (GEN-12): Member 6's read-only reference routes, open to guests like `GET /api/airports`, returning whole sorted arrays (no pagination, as the lists are small). `GET /api/countries` → `[{ code, name, currency }]` by name. `GET /api/cities` → `[{ cityId, name, countryCode }]` by name, with optional `?countryCode=` (two capital letters, else 400; a well-formed code not in the data gives `[]`). `GET /api/currencies` → `[{ code }]`, the distinct currencies of `Countries.csv`, by code. Airports stay on Member 2's `GET /api/airports`. | Member 6 | Frontend, Member 7 |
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

### Team decisions (2026-11-08)

Decided by Mostafa Elsheehy on the team's behalf, answering members' questions. These are team decisions, not workbook rules.

**Flights and flight bookings**

| Decision | Owner | Affected modules |
|---|---|---|
| A deactivated airline's moderator can also create flights and cabins. They stay hidden from search and can't be booked until the airline is reactivated. | Member 2 | Member 3 |
| A round trip is stored as two flight-booking documents linked by `roundTripGroupId`, but users and admins see one booking: one reference, one payment, one history entry (FLT-25), one e-ticket and one ACC-17 row. | Member 3 | Members 1, 6 |
| A user cancels a round trip as a whole, using the outbound segment's tier (FLT-12). Cancelling only the return is not allowed. | Member 3 | |
| If the airline cancels either flight of a round trip, the whole booking is cancelled with a 100% refund (FLT-06). | Members 2, 3 | Member 6 |
| E-ticket (FLT-23): `GET /api/flight-bookings/:id/e-ticket`, owned by Member 3. The PDF is generated on each request and not stored. Only the owner can download it (404 otherwise), only for Confirmed and Completed bookings (409 otherwise), as `application/pdf` with `Content-Disposition: attachment; filename="e-ticket-<reference>.pdf"`. | Member 3 | |

**Itineraries (Member 7)**

| Decision | Owner | Affected modules |
|---|---|---|
| Activities have no attraction link (ITN-10). | Member 7 | |
| Budget and activity amounts are integer minor units: JPY has 0 decimals, the other supported currencies 2. An activity cost is `{ amount, currency }`, with a supported currency. | Member 7 | |
| Transport mode is one of: flight, train, bus, car, ferry, other. From-city and to-city must differ. | Member 7 | |
| Day cities don't need to be in the itinerary's countries. Past start dates are allowed. | Member 7 | |
| Deleting a day also deletes its activities, budgets and transport costs (ITN-07). | Member 7 | |
| Display currency (ITN-18) is the user's `preferredCurrency`, overridable with `?currency=` (a supported currency, otherwise 400). Guests, and users with neither set, get USD. Rates are fetched once per Cairo day; if the API fails, the last cached rates are used, and with no cached rates the response is 503. | Member 7 | Member 6 |
| Only `USER` accounts create and clone itineraries (`@Roles(Role.USER)`), because the workbook says "Registered User". | Member 7 | |
| ITN-25 picks a city group by its number in the itinerary detail. ITN-26 defaults adults to 1, as in `SearchFlightsDto`. | Member 7 | Members 2, 5 |
| A clone credits its author through `toPublicAuthor`, so a deactivated author shows as "Deleted user". Cloning copies the image files, so the clone is independent (ITN-21). | Member 7 | Member 6 |
| No text limits beyond the itinerary title's 100 characters. | Member 7 | |
| `{ "confirm": true }` is sent as the DELETE body, the same as `DELETE /api/users/me`. | Member 7 | |

**Blog (Member 8)**

| Decision | Owner | Affected modules |
|---|---|---|
| BLG-12: the author page of a `DEACTIVATED` user returns 404, because their posts are hidden and they show as "Deleted user". | Member 8 | Member 7 |

**Hotel reservations (Member 5)**

| Decision | Owner | Affected modules |
|---|---|---|
| HTL-22: the moderator's reservation list shows each guest's name and email, so the moderator can contact them. A deactivated guest keeps their real name and email there, because a reservation is a booking record, not public content (so `toPublicAuthor` is not used). The workbook says only "(guest, dates, status)". | Member 5 | Member 4 |

### Team decisions (2026-11-10)

Proposed by Baraa (Member 7) and accepted by Mostafa Elsheehy on the team's behalf. These are team decisions, not workbook rules.

**Itinerary activities (ITN-10)**

| Decision | Owner | Affected modules |
|---|---|---|
| Name and description are required; only time and cost are optional. | Member 7 | |
| Deleting an activity needs no `{ "confirm": true }`. ITN-10 does not ask for confirmation, and it is not in the confirm list above. The GEN-03 dialog is frontend work. | Member 7 | |
| A day's activities are ordered by time, earliest first; activities with no time come last. | Member 7 | |
| An activity can't be moved to another day. The owner deletes it and adds it to the other day. | Member 7 | |
| When editing, `time: null` or `cost: null` removes that optional value. Responses return `time: null` and `cost: null` instead of leaving the fields out. | Member 7 | |
| Deleting a day or an itinerary also deletes its activities (ITN-07), including Member 8's moderation delete. | Member 7 | Member 8 |

**Itinerary budgets and transport costs (ITN-14, ITN-16, ITN-09)**

| Decision | Owner | Affected modules |
|---|---|---|
| A budget entry has only category, amount (non-negative) and currency, with no note. A day can have any number of entries in the same category. | Member 7 | |
| Deleting a budget entry or a transport cost needs no `{ "confirm": true }`, the same as activities. | Member 7 | |
| A budget entry can't be moved to another day. A transport cost's day can be changed when editing, because ITN-16 lists "day" as one of its fields. | Member 7 | |
| Transport cities are any two different reference cities. They don't have to be cities of the itinerary's days. | Member 7 | |
| `GET /api/itineraries/:id/budget-summary` returns totals per currency. The ITN-18 PR adds totals converted to the display currency, with the rate date. | Member 7 | Member 6 |
| The breakdown by category has five lines: food, accommodation, in-city transport, activities (budget entries plus activity costs) and intercity transport. | Member 7 | |
| Budget entries are listed under each day in both the budget summary and the itinerary detail. The ITN-09 group subtotal is in the budget summary only. | Member 7 | |
| Values are lowercase: `food`, `accommodation`, `in_city_transport`, `activities`, and the transport modes `flight`, `train`, `bus`, `car`, `ferry`, `other`. | Member 7 | |
| Deleting a day or an itinerary also deletes its budget entries and transport costs. | Member 7 | Member 8 |

### Team decisions (2026-11-11)

Proposed by Baraa (Member 7) and accepted by Mostafa Elsheehy on the team's behalf, except the last row, which Mostafa decided. These are team decisions, not workbook rules.

**Currency conversion (ITN-18)**

| Decision | Owner | Affected modules |
|---|---|---|
| The budget summary converts every total: by category, by day, by city group and the grand total. Each entry keeps the currency it was entered in. | Member 7 | |
| The summary keeps the per-currency `totals` and adds `converted` totals in the display currency. | Member 7 | |
| Each day's category amount is converted and rounded once to the display currency's smallest unit, then added up, so every converted total agrees exactly. | Member 7 | |
| `rateDate` is a date only (`YYYY-MM-DD`): the Cairo day the rates were fetched. An older date means the rates came from the cache. | Member 7 | |
| If nothing needs converting (no amounts, or all already in the display currency), the summary returns normally with `rateDate: null`, even with no rates. 503 is only for a needed conversion with no usable rates. | Member 7 | |
| After a failed fetch, the server waits 10 minutes before calling the API again and uses the cached rates meanwhile. | Member 7 | |
| Without `FXRATES_API_KEY` (or with the `.env.example` placeholder), the server calls FXRatesAPI without a key, which it allows. | Member 7 | |
| The key is sent in the `Authorization: Bearer` header, never in the URL, read only on the backend and never returned to the frontend. | Member 7 | |

**Activity images (ITN-12)**

| Decision | Owner | Affected modules |
|---|---|---|
| Each image in a response shows `id`, `url`, `contentType` and `size`. | Member 7 | Member 6 |
| `POST /api/activities/:id/images` returns the whole activity with its updated images. An activity has at most 5 images in total. | Member 7 | Member 6 |
| `DELETE /api/activities/:id/images/:imageId` returns 204 with no body and needs no `{ "confirm": true }`, the same as the other activity deletes. | Member 7 | |
| If the file can't be deleted after the image is removed from the activity, the request still succeeds and the server logs the error. The database is the source of truth. | Member 7 | Member 6 |
| Deleting an activity, its day or its itinerary also deletes its image files. | Member 7 | Members 6, 8 |
| Known limitation for Milestone 1: `/uploads/...` files are served without login, so anyone with an image's exact URL can open it, including an image of a private itinerary. URLs contain a random UUID and only reach users through the API, which already hides private itineraries. A link seen while an itinerary was public keeps working after it becomes private. Protecting `/uploads` is not planned for Milestone 1. | Member 6 | Members 4, 7, 8 |

### Team decisions (2026-11-12)

Proposed by Baraa (Member 7) and accepted by Mostafa Elsheehy on the team's behalf. Mostafa added the 400 for a malformed filter and asked for the past-date case to behave like FLT-11. The ITN-25 decisions were accepted after Member 5's hotel search was merged. These are team decisions, not workbook rules.

**Public itinerary search (ITN-21)**

| Decision | Owner | Affected modules |
|---|---|---|
| `GET /api/itineraries/public/search`: the keyword matches anywhere in the title, a country name or a city name, ignoring case. | Member 7 |  |
| A country matches the countries selected on the itinerary; a city matches the cities of its days. | Member 7 |  |
| When several inputs are given (keyword, min/max days, country, city), all of them must match. | Member 7 |  |
| Results are listed most recently updated first, the same as ITN-03. | Member 7 |  |
| An itinerary with no days is included, with a duration of 0. | Member 7 |  |
| Results keep `countryCodes` and add `countries` and `cities`, each with `id` and `name`. Only fields are added, so `findPublicByOwner` keeps working. | Member 7 | Member 8 |
| A well-formed `countryCode` or `cityId` that is not in the reference data (for example `XX`) gives an empty list. A malformed one returns 400: a `countryCode` must be two capital letters (`EG`), and a `cityId` only lowercase letters, digits and underscores (`new_york`), as in the official CSVs. | Member 7 | Member 6 |

**Public itinerary view (ITN-21)**

| Decision | Owner | Affected modules |
|---|---|---|
| `GET /api/itineraries/public/:id` shows each day's budget entries and transport costs, with the per-currency and converted totals in the same response, since there is no public budget-summary route. | Member 7 |  |
| If no exchange rates are available, the public view still returns everything else, with the converted totals empty. The owner's budget summary still returns 503 (ITN-18). | Member 7 |  |
| A private itinerary opened through the public route returns 404, the same as one that does not exist. | Member 7 |  |
| A hidden itinerary (GEN-10) can be opened through the public route by its author and by admins, marked as hidden; everyone else gets 404. | Member 7 | Member 8 |
| An itinerary whose author is deactivated returns 404 on the public view for everyone, admins included. | Member 7 | Member 1 |

**Clone (ITN-21)**

Already agreed: only USER accounts clone, the clone is private and independent, and the credit uses `toPublicAuthor`. Guests see totals in USD.

| Decision | Owner | Affected modules |
|---|---|---|
| `POST /api/itineraries/:id/clone` works only on itineraries visible to the public; anything else returns 404. A user may clone their own public itinerary. | Member 7 |  |
| The clone keeps the original's title and start date. | Member 7 |  |
| When a clone is cloned, the credit goes to the owner of the itinerary that was cloned, not the first author in the chain. The workbook's "the original" is the itinerary being cloned. | Member 7 | Member 1 |
| If an image file is missing during a clone, the clone is created without that image and the server logs it. Images are copied with `UploadsService.copy`. | Member 7 | Member 6 |
| If a clone fails for any other reason, the request fails and everything already copied is removed. | Member 7 | Member 6 |

**Flights from an itinerary (ITN-26)**

Already agreed: the destination is every airport in the first day's city, the outbound date defaults to the start date and the return date to the last day's date, adults default to 1, and an itinerary with no days returns 400.

| Decision | Owner | Affected modules |
|---|---|---|
| `tripType` is required: `one_way` or `round_trip`. The return date has a default, so it cannot be the signal, and the workbook gives no default trip type. | Member 7 |  |
| `tripType=one_way` with a `returnDate` returns 400. | Member 7 |  |
| A return date before the outbound date returns 400. The same day is allowed, because a one-day itinerary defaults both to the same date. | Member 7 |  |
| A past outbound date (for example the default when the itinerary's start date has passed) behaves like FLT-11 search: 200 with an empty list, not an error. | Member 7 | Member 2 |
| A first-day city with no airport gives an empty result, not an error, the same as FLT-11 search with no airports. | Member 7 | Members 2, 6 |
| The inputs are only those FLT-11 and FLT-12 cover: origin airport, dates, passengers, cabin class and page. No price filter or sorting (FLT-15). | Member 7 | Member 2 |
| The response is FLT-11's `{ outbound, return? }` unchanged, plus a `search` block with the destination city, its airports and the dates used. | Member 7 | Member 2 |
| Only the itinerary's owner can search flights from it. | Member 7 |  |
| It uses the real services: `searchFlights(dto, seatsNeeded, { toAirports })` (Member 2), `FlightBookingsService.seatsNeeded` (Member 3) and `findAirportsByCity` (Member 6). | Member 7 | Members 2, 3, 6 |

**Hotels from an itinerary (ITN-25)**

Already agreed: check-in is the group's first day and check-out the day after its last day, only the base inputs of HTL-11 are passed (no price, rating or sort filters), results are cheapest first with 10 per page, and only the itinerary's owner can search hotels from it.

| Decision | Owner | Affected modules |
|---|---|---|
| `GET /api/itineraries/:id/hotels` picks the city group with `group`, the group's number in the itinerary detail (`groupNumber`). | Member 7 |  |
| `guests` is required and at least 1. `rooms` defaults to 1, the same as HTL-11 search. | Member 7 | Member 5 |
| A group number that does not exist returns 400 on `group`, saying how many groups there are. | Member 7 |  |
| An itinerary with no days returns 400, the same as ITN-26. | Member 7 |  |
| A group whose check-in date is in the past returns 400 on `group`. It is checked before the hotel search, so the error points at what the user sent, not at the search's `checkIn`. Today counts as not past, by the Cairo date, the same rule as HTL-11 search. | Member 7 | Member 5 |
| The response is HTL-11's search page unchanged, plus a `search` block with the group, city, check-in, check-out, nights, guests and rooms. | Member 7 | Member 5 |
| It uses the real service: `HotelSearchService.search(query)` (Member 5), called directly. | Member 7 | Member 5 |

**Account deactivation (ACC-12)**

Decided by Mostafa Elsheehy (Member 1).

| Decision | Owner | Affected modules |
|---|---|---|
| A hotel stay blocks deactivation while it is Confirmed with a check-out date today or later (Cairo), so a stay in progress counts. This is the same rule as the HTL-20 Upcoming group. | Member 1 | Member 5 |

### Team decisions (2026-11-18)

**Airline moderator's bookings and passenger list (FLT-29)**

FLT-29 was not built before the final check. Mostafa Elsheehy (Member 1) built it on 2026-11-18, with the agreement of Member 2 (Kareem Hany) and Member 3 (Ali Issa) as reported by Mostafa, and decided the open points below. The routes are in Member 2's `FlightsController` (the `/api/flights` prefix is his); the bookings come from Member 3's `FlightBookingsService` through the `BOOKINGS` port.

| Decision | Owner | Affected modules |
|---|---|---|
| `GET /api/flights/:id/bookings` and `GET /api/flights/:id/passengers/export` are for the moderator of the flight's airline only: guests get 401, anyone else 403, an unknown flight 404. A flight in any status can be viewed, including Cancelled and Departed. | Member 2 | Member 3 |
| The list shows Confirmed, Completed and Cancelled bookings. Pending Payment and Expired bookings never had booked seats and are not shown (a pending booking the user cancels becomes Expired). Only bookings with a reference are listed. | Member 3 | Member 2 |
| Each booking shows its id, reference, status, cabin class on this flight, seats on this flight and passenger names, oldest confirmation first, with the shared pagination (10 per page). A round trip shows only its leg on this flight. | Member 3 | Member 2 |
| The response also has `flight` (number, airports, local date, status) and `cabins`, each with `totalSeats`, `seatsBooked`, `seatsHeld` and `seatsRemaining` (total - booked - held). | Member 2 | |
| The export is a CSV download named `passengers-<flightNumber>-<localDate>.csv`, one row per passenger of the Confirmed and Completed bookings (the people who fly). Columns: `reference, fullName, passengerType, cabin, bookingStatus`. Date of birth and passport/ID number are not exported: the requirement does not ask for them and they are sensitive. With no passengers, only the header row is returned. | Member 2 | Member 3 |
| CSV follows RFC 4180 (CRLF line ends, quoted fields when needed). A value starting with `=`, `+`, `-`, `@`, tab or carriage return gets a leading `'`, so a spreadsheet shows it as text instead of running it. | Member 2 | |
| `BookingsPort` gains `listForFlight(flightId, page)` and `listPassengersForFlight(flightId)`, implemented by Member 3's `FlightBookingsService`. | Member 3 | Member 2 |

### Team decisions (2026-11-20)

**Fixes from the Milestone 1 audit**

Baraa (Member 7) audited the backend on 2026-11-20. Mostafa Elsheehy (Member 1) made the low-risk fixes below the same day, after telling the owners (Member 3 Ali Issa, Member 6 Ahmed).

| Decision | Owner | Affected modules |
|---|---|---|
| `POST /api/flight-bookings` is the FLT-22 seat hold (the description's `POST /flight-bookings/hold`): it holds the seats and creates the Pending Payment booking. | Member 3 | |
| `/api/flight-bookings/:id`, `/:id/cancel`, `/:id/e-ticket` and `/:id/cancellation-quote` answer 400 for an id that is not an ObjectId, instead of 500. | Member 3 | |
| A round trip is two booking documents paid by one payment, stored under the id of the leg the user paid with. `confirmPaid` records that id as `paidBookingId` on both legs. Cancelling it (FLT-26) or an airline cancelling it (FLT-06) issues one refund for both legs, for their combined amount, against `paidBookingId`. | Member 3 | Member 6 |
| The unique index on `refunds.stripeRefundId` only covers refunds that have a Stripe id (`partialFilterExpression`), so several Failed refunds without one no longer collide. An existing database keeps its old `stripeRefundId_1` index until it is dropped (`db.refunds.dropIndex('stripeRefundId_1')`). | Member 6 | |

**Itinerary fixes from the audit (ITN-01, ITN-05, ITN-08, ITN-10, ITN-14, ITN-16, ITN-26)**

Decided and built by Baraa (Member 7) from the 2026-11-20 audit.

| Decision | Owner | Affected modules |
|---|---|---|
| `PATCH /api/itineraries/:id/days/reorder` saves the new order only if the days are unchanged since it read them. If another request added, deleted or moved a day in the meantime, it answers 409 and that change is kept, instead of being overwritten. `PATCH /api/itineraries/:id/days/:dayId` answers 409 too if the days were reordered in the meantime, instead of editing the wrong day. The client reloads and tries again. | Member 7 | |
| A day's date cannot be after 9999-12-31, the last date with a 4-digit year: adding such a day answers 400, and so does a new start date that would put the last day after it. | Member 7 | |
| An activity cost, budget entry or transport cost is at most 100,000,000,000 in the currency's smallest unit (1 billion USD); more answers 400 on `amount` (`cost.amount` for an activity). Totals of many amounts then stay exact. | Member 7 | |
| ITN-26: when no `returnDate` is sent and the default (the last day's date) is before `departureDate`, the 400 on `returnDate` says the date came from the last day and asks for a `returnDate`. The default itself is unchanged. | Member 7 | |

### Team decisions (2026-11-20, bonus)

**Email verification and password reset (ACC-02, ACC-07)**

Built by Mostafa Elsheehy (Member 1) after Milestone 1 was submitted. The workbook does not specify the points below; Mostafa decided them.

| Decision | Owner | Affected modules |
|---|---|---|
| Registration emails a verification link to `CLIENT_ORIGIN/verify-email?token=…`. It works once, for 24 hours, and `POST /api/auth/resend-verification` sends a new one that replaces it (409 if already verified). `POST /api/auth/verify-email {token}` answers 204, or 400 for an unknown, used or expired link. | Member 1 | |
| Only users who register themselves need to verify. The admin, moderators the admin creates, and accounts that existed before ACC-02 count as verified (`emailVerifiedAt` is missing). `GET /api/auth/me` returns `emailVerified`. | Member 1 | |
| Booking is blocked when it is created: `@RequireVerifiedEmail()` on `POST /api/flight-bookings` and `POST /api/hotel-bookings` answers 403 `Email not verified`. Everything else, including reading bookings, still works. | Member 1 | Members 3 and 5 |
| `POST /api/auth/forgot-password {email}` always answers 202 with the same message; the email is sent after the answer, so neither the body nor the timing reveals whether the account exists. Only `ACTIVE` accounts get a link. The link works once, for 30 minutes, and a newer request replaces it. | Member 1 | |
| `POST /api/auth/reset-password {token, newPassword}` sets the password (same rules as ACC-01), signs out every session, clears the failed-login count and lock, and clears `mustChangePassword`. | Member 1 | |
| Link tokens are stored only as SHA-256 hashes in `auth_tokens`, removed when used and by a TTL index when expired. | Member 1 | |
| Email is sent through the `MAILER` port (`backend/src/mail`) by SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`). Without `SMTP_HOST` outside production, emails are printed in the server log. Member 6 can reuse `MailModule` for GEN-01-B instead of adding a second sender. | Member 1 | Member 6 |
| Tests: `registerUser` in `test/helpers.ts` marks the user verified so existing tests keep booking; `registerUnverifiedUser` is for verification tests. | Member 1 | All |

**Notifications by email and the ACC-12 hold check (GEN-01-B, ACC-12)**

Built by Mostafa Elsheehy (Member 1) on 2026-11-20 with the team's agreement as reported by Mostafa. GEN-01-B is Member 6's (Ahmed's) bonus requirement, built in his module at the team lead's request.

| Decision | Owner | Affected modules |
|---|---|---|
| Every in-app notification (GEN-01) is also emailed to each recipient through the `MAILER` port, with a subject per type and the notification data as `key: value` lines. Deactivated accounts get no email; suspended ones do, like their in-app notifications. | Member 6 | Members 1, 2, 3, 5 |
| The email is sent after the action, so a slow or failing mail server never fails or delays a booking, refund or admin action; failures are logged. | Member 6 | |
| Creating a moderator (ACC-13) emails an invitation with the provider's name, the login link (`CLIENT_ORIGIN/login`) and the temporary password the admin chose, which must be changed at first login. | Member 1 | Member 6 |
| ACC-12: deactivation is also blocked (409) while the user has a Pending Payment flight or hotel booking whose hold has not expired, because it could still be paid afterwards. `BookingActivity` gains an optional `hasLiveHolds(userId)`, implemented by Members 3 and 5's sources and combined like `hasUpcomingConfirmedBookings`. | Member 1 | Members 3 and 5 |

**Member 1 audit items (ACC-01, ACC-08, ACC-09, ACC-17)**

Decided and built by Mostafa Elsheehy (Member 1) on 2026-11-20 from Baraa's audit.

| Decision | Owner | Affected modules |
|---|---|---|
| A duplicate email on registration answers 409 with `details: [{ field: 'email', messages: ['Email is already registered'] }]`, the same shape as a validation error. | Member 1 | |
| `PATCH /api/users/me` with `phone: ""` removes the saved phone number; `null` is still rejected. | Member 1 | |
| A wrong current password in `PATCH /api/auth/change-password` counts toward the ACC-05 lock. The fifth in a row answers 423, locks the account for 15 minutes and signs out every session. A correct password resets the count. | Member 1 | |
| `GET /api/admin/bookings`: a date-only `to` covers that whole day (UTC), so a flight departing later that day is listed, as hotel stays already were. A `to` with a time is used as sent. | Member 1 | Member 3 |

**Itinerary PDF export (ITN-28)**

Built by Baraa (Member 7) after the team lead approved the bonus split. The workbook only says "export or print an itinerary as PDF"; Baraa decided the points below.

| Decision | Owner | Affected modules |
|---|---|---|
| `GET /api/itineraries/:id/pdf?currency=` is for the itinerary's owner only: 403 for another user or an admin, 404 for an unknown itinerary, 400 for a malformed id or an unsupported currency. A hidden itinerary can still be exported by its owner. | Member 7 | |
| The PDF has the title, countries, dates, length and visibility (and the credit for a clone); each day with its city, notes, activities (time, name, description, cost), budget entries, transport costs and day total; each city group with its subtotal; and the budget totals per currency as entered and converted to the display currency with the rate date. The display currency follows ITN-18: `?currency=`, else the preferred currency, else USD. | Member 7 | |
| Activity images are not included, only their activities' text. | Member 7 | |
| If no exchange rates are available, the PDF is still produced with the totals as entered and a line saying conversion is unavailable, as in the public view, instead of the 503 the budget summary answers. | Member 7 | |
| The file is sent as an attachment named after the title: ASCII letters and digits only, accents removed (`Café à Paris` becomes `cafe-a-paris.pdf`), at most 60 characters, and `itinerary.pdf` when nothing is left. | Member 7 | |
| The text is set in Noto Sans (SIL Open Font License, `backend/src/itineraries/fonts/`), which covers Latin with accents, Greek and Cyrillic. Characters it cannot draw, such as Arabic and emoji, are printed as `?`; Arabic is a known limitation. Converted totals read "(about 30.00 USD)" because the font has no "≈" sign. | Member 7 | |
| `nest-cli.json` copies the font files into `dist` (`compilerOptions.assets`); nothing else in the build changes. The team lead was told before the change. | Member 7 | All |

**Linked bookings (ITN-27)**

Built by Baraa (Member 7) on Member 5's `HOTEL_BOOKINGS_FOR_ITINERARY` (#68) and Member 3's `FLIGHT_BOOKINGS_FOR_ITINERARY` (#74), agreed with Mohamed and Ali Issa. The workbook only says "allow booked flights and hotels to be linked to itinerary days, feeding the budget"; Baraa decided the points below.

| Decision | Owner | Affected modules |
|---|---|---|
| `POST /api/itineraries/:id/bookings` with `{ type: 'flight' \| 'hotel', bookingId }` links one of the owner's own bookings: 404 for an unknown booking or another user's, 409 unless it is Confirmed or Completed, 409 if it is already linked to this itinerary. Another itinerary may link the same booking. `GET /api/itineraries/:id/bookings` lists the links in day order; `DELETE /api/itineraries/:id/bookings/:linkId` unlinks (204) without touching the booking. Owner only, like the other itinerary routes. | Member 7 | Members 3, 5 |
| The server picks the day by date: a hotel stay goes on the day dated its check-in, a flight trip on the day dated its outbound departure in the departure airport's local time. If the itinerary has no day on that date: 400. | Member 7 | Members 3, 5 |
| A round trip is one link, from either leg's id, on the outbound day, counted once at what was paid for both legs. The list also gives the day of the return flight (`flight.returnDayNumber`) when the itinerary has one, shown as a note there (and in the PDF), never counted again. | Member 7 | Member 3 |
| Only the reference is stored. The booking is read again every time the list, budget summary or PDF is opened, in one batched call per booking module, so its status, amount and dates are always current. A booking cancelled after linking stays listed but is no longer counted; one the module no longer returns is shown as `Unavailable`, not counted, and can be unlinked. | Member 7 | Members 3, 5 |
| Counted bookings feed the owner's budget summary and PDF: a hotel stay under `accommodation`, a flight trip under `intercityTransport`, in the platform currency (USD) and converted like any other amount. Each summary day lists its `bookings`. | Member 7 | |
| Bookings are personal: the public view never shows them or counts them, and a clone never copies them. Deleting a day or an itinerary deletes its links; moving a day moves its links with it; changing the start date keeps each link on the same day even though the dates no longer match the booking. | Member 7 | |

**Member 3 audit items (FLT-05, FLT-12, FLT-21, FLT-23, FLT-25, FLT-26, GEN-11, PAY-02, PAY-03)**

Decided and built by Ali Issa (Member 3) on 2026-11-20 from Baraa's audit (PR #65). The `syncFlightSchedule` call in FLT-05 was agreed with Kareem (Member 2, PR #70).

| Decision | Owner | Affected modules |
|---|---|---|
| FLT-26: `GET /api/flight-bookings/:id/cancellation-quote` shows the refund before cancelling: `{ bookingId, bookingIds, departureTimeUtc, daysRemaining, refundPercent, refundAmount, totalPaid, currency }`. It uses the outbound airline's tiers and the outbound flight's current departure, on the amount paid for the whole trip, rounded down to a whole cent. 409 if the booking is not Confirmed or the flight has departed. Nothing is changed. | Member 3 | |
| `POST /api/flight-bookings/:id/cancel` returns `{ cancelled, refundPercent, refundAmount, currency, refund }`. On a cancelled booking whose refund failed, calling it again sends the refund again (PAY-03, idempotent); otherwise it answers 409. A Pending Payment booking still becomes Expired at once. | Member 3 | Member 6 |
| FLT-05: cancel, the quote, history and the e-ticket read the flight's current departure and arrival, not the copy kept on the booking. `syncFlightSchedule(flightId)` on the `BookingsPort` copies a flight's new times onto its bookings; Member 2 calls it from `FlightsService.update` when the time changes, before the notification, and logs a failure without failing the edit. | Member 3 | Member 2 |
| GEN-11: `FlightBookingCompletionJob` runs every 5 minutes and makes a Confirmed booking Completed once every flight in it is Departed (FLT-30). A round trip completes as a whole, after its return flight departs. | Member 3 | Member 2 |
| FLT-25: a round trip is one history entry, with the outbound leg's fields at the top level. The outbound leg decides the group: Upcoming while its flight has not departed (or the hold is live), Past once it has departed or the booking is Completed, so a flight in the air is Past. Newest trip first, 10 per page. | Member 3 | |
| FLT-21, FLT-23, FLT-25, GEN-06: booking responses add `tripTotalAmount`, `bookingIds` and `legs`, and each segment has `flight: { flightNumber, departureAirport, arrivalAirport, departure, arrival, cabinClass, status }` with times as `{ utc, local, timeZone }`. `GET /:id` also returns `refund` (PAY-03). `POST` still returns one object for a one-way trip and an array of two legs for a round trip. | Member 3 | |
| FLT-12: a booking has 1 or 2 segments (400 otherwise). The second must fly the reverse route of the first and leave after the first lands (400). | Member 3 | Member 2 |
| PAY-02: `getPolicies` for either leg of a round trip returns the policies of every airline in it. | Member 3 | Member 6 |
| PAY-01: a round trip has one payment. `confirmPaid` first claims the trip on its outbound leg with one conditional update, so if both legs are paid (two tabs) only one payment confirms it; the other gets `paid_by_other_payment` and the webhook refunds it in full with reason `DUPLICATE_PAYMENT`. | Member 3 | Member 6 |
| The e-ticket shows each flight's current times and the total in dollars (`150.00 USD`). | Member 3 | |

**Changing a confirmed flight booking (FLT-27, bonus)**

Built by Ali Issa (Member 3) on 2026-11-20, including the payments and refunds parts in Member 6's module, following the contract discussed with Ahmed (Member 6). The workbook says only: change "a Confirmed flight booking's date or flight (same route and cabin), paying any fare difference via Stripe or receiving a refund of a lower fare, subject to seat availability". The rest are team decisions.

| Decision | Owner | Affected modules |
|---|---|---|
| `GET /api/flight-bookings/:id/change-quote?flightId=` shows the old and new flight, the seats moved, the old and new fares and the difference, without changing anything. `PATCH /api/flight-bookings/:id/change-flight { flightId, confirm: true }` (the description's FLT-27 route) makes the change. `:id` is the leg being changed; a round trip changes one leg at a time. | Member 3 | |
| The new flight must fly the same route, in the same cabin class, with the **same airline**, so the policies accepted before the first payment (PAY-02) and the refund tiers stay valid. Only a Confirmed booking, before its current flight departs; on a round trip the outbound must still land before the return leaves (400). One change waiting for payment per leg at a time (409). | Member 3 | |
| The difference is the passengers' fares on the new cabin minus the old one (infants 10%, FLT-12b); baggage fees do not change. The new seats are held atomically like FLT-22 (409 if too few). | Member 3 | Member 2 |
| Same or lower fare: applied at once. A lower fare refunds the difference with reason `FLIGHT_CHANGE`, recorded under the change id; a failed one is retried by the completion job. Higher fare: the change is `Pending Payment` for 10 minutes with the seats held, and is applied when its payment is verified. An unpaid change expires with the hold-expiry job, a user or airline cancellation, or the airline cancelling the new flight, and its seats are released. | Member 3 | Member 6 |
| Every change is kept on the leg (`changes`, with its id, status, flights, fares and difference). After a change the booking's `totalAmount` is what was paid in total, so FLT-26 and FLT-06 refunds use it. `BOOKING_CHANGED` notifies the user. `hasAnyBooking` also counts a booking moved off a flight. | Member 3 | Members 2, 6 |
| Payments: `POST /api/payments { bookingType, bookingId, changeId }` pays a change's difference. The payment is stored under the change id with `changeOf` = the booking id the trip's original payment is under, so the one-payment-per-booking index is unchanged. No new policy acceptance (same airline). Retry works the same way; the webhook calls `confirmChangePaid(changeId, paymentId)` instead of `confirmPaid`, and refunds a `not_payable` change payment in full (`HOLD_EXPIRED`). The hold-expiry worker cancels a change's PaymentIntent with no change: expired change ids come back from `expireHolds`. | Member 6 | Member 3 |
| `PaymentTarget` gains optional `getChangePayable(changeId)` (a `Payable` plus `bookingId` and `changeOf`) and `confirmChangePaid(changeId, paymentId)`; hotels leave them out. `IssueRefundInput` gains optional `changeId`; `RefundReason` gains `FLIGHT_CHANGE`; `NotificationType` gains `BOOKING_CHANGED`. | Member 6 | Members 3, 5 |
| Refunds draw on every successful payment of a booking (its own and its change payments), each limited to what is left after earlier refunds. A refund larger than one payment is split, the booking's own payment first; each extra part is recorded under that payment's change id, so there is still one refund per id. A `FLIGHT_CHANGE` refund comes from a single payment. | Member 6 | Member 3 |

**Member 3: seats in flight bookings (FLT-28, bonus)**

Ali Issa (Member 3)'s side of Kareem's seat selection (FLIGHTS-DESIGN.md section 10, PR #73), built on 2026-11-20 against his `BOOKING_SEATS` port.

| Decision | Owner | Affected modules |
|---|---|---|
| `POST /api/flight-bookings`: each segment may list `seats: [{ passenger, seat }]`, `passenger` being the 0-based position in `passengers`. Optional: any, some or no adults and children may have a seat; infants never do; each passenger and seat at most once (400). The seats are reserved right after the counter hold; a taken seat is 409, and the counters and any seats already reserved (the first leg of a round trip too) are released. | Member 3 | Member 2 |
| Each segment stores `seatAssignments: [{ passengerId, seat }]`, shown in booking views and on the e-ticket. | Member 3 | |
| `confirmPaid` books the seats (`confirmSeats`) with the counters. Every place that releases counters also releases the seats (`releaseSeats`): hold expiry, a cancelled pending booking, user cancellation and the airline cancelling a flight. A release that fails leaves `seatsReleased` false and the completion job retries it, so a seat is never left held by a dead booking (closes the gap in FLIGHTS-DESIGN 10.9). | Member 3 | Member 2 |
| `PATCH /api/flight-bookings/:id/seat { seats: [{ passengerId, seat }] }` sets one leg's seats to that list (empty removes them), while the hold is live or on a Confirmed booking before departure. The new seats are reserved first, so a taken seat (409) leaves the old ones; a Confirmed booking's new seats are booked at once; seats no longer used are freed. Swapping two passengers' seats only changes who sits where. | Member 3 | Member 2 |
| FLT-27 with FLT-28: when a flight change is applied (at once, or after its difference is paid), the leg's seats on the old flight are freed and its `seatAssignments` emptied, since the new flight has its own seat map; the user picks new seats with `PATCH /seat`. A change still waiting for payment keeps the old seats. The change records `oldSeats` and `oldSeatsReleased`; a failed release is retried by the completion job. | Member 3 | Member 2 |


### Authentication contract for other modules (Member 1)

**Member 3: flight trips for itineraries (ITN-27, bonus)**

Agreed by Ali Issa (Member 3) and Baraa (Member 7) on 2026-11-20, the flight counterpart of Member 5's `HOTEL_BOOKINGS_FOR_ITINERARY`.

| Decision | Owner | Affected modules |
|---|---|---|
| `FLIGHT_BOOKINGS_FOR_ITINERARY` (`ItineraryBookingsService`, `flight-bookings/itinerary-bookings.port.ts`), exported by `FlightBookingsModule`, read-only. `findLinkable(userId, bookingId)` returns `{ id, reference, flightNumbers, departureLocalDate, returnLocalDate, totalAmount, currency, status }`, or `null` for a missing, another user's or an invalid id, without throwing. `findLinkableMany(userId, bookingIds)` does the same for many ids in at most three queries, in any order. | Member 3 | Member 7 |
| A round trip is one trip: either leg's id finds it, `findLinkableMany` returns it once, `id` is the outbound leg's id, `flightNumbers` is outbound first, and `totalAmount` is both legs in cents (what was paid). `status` is the stored status of any kind (both legs share it); `reference` is `null` until Confirmed. | Member 3 | Member 7 |
| `departureLocalDate` and `returnLocalDate` (`null` for one-way) are each flight's current departure date (`YYYY-MM-DD`) in its departure airport's time zone, so they follow the flight if the airline moves it. Member 7 links the trip once, on the outbound day, counts it once in the budget, and shows the return date only as a note. | Member 3 | Member 7 |

**Admin list of providers (ACC-13, ACC-15)**

Added by Mostafa Elsheehy (Member 1) on 2026-12-02 for the admin pages (Milestone 2). The admin needs to pick a moderator's hotel or airline and to change a provider's status, and no route listed them.

| Decision | Owner | Affected modules |
|---|---|---|
| `GET /api/admin/providers?type=airline\|hotel&search=&status=active\|inactive&page=` (ADMIN only) lists every airline or every hotel, active or not, by name, 10 per page, as `{ type, id, name, isActive, detail }`; `detail` is the airline's code or the hotel's `cityId, countryCode`. `type` is required. `search` is plain text matched anywhere in the name, ignoring case. | Member 1 | Members 2, 4 |
| It reads Member 2's and Member 4's collections directly and read-only (`ProviderCatalogAdapter` in the integration module, `PROVIDER_CATALOG` port), because their services have no list. Nothing in their modules changed. | Member 1 | Members 2, 4 |

**Admin analytics per provider (BON-01)**

Built by Mostafa Elsheehy (Member 1) in the admin module on 2026-11-20. The workbook says "bookings and revenue per provider over a selected period"; the points below are team decisions. It reads the same booking sources as ACC-17 (`ADMIN_BOOKINGS`), so no other module changed.

| Decision | Owner | Affected modules |
|---|---|---|
| `GET /api/admin/analytics/providers?from=&to=&type=&page=` (ADMIN only). `from` and `to` are required and inclusive, `from` must not be after `to` (400), and a date-only `to` covers that whole day (UTC), as in ACC-17. `type` is `flight` or `hotel`. | Member 1 | |
| The period is by booking start date (departure or check-in), like the ACC-17 filter; a round trip counts once, by its outbound date, with both legs in its amount. | Member 1 | Members 3, 5 |
| Counted bookings are Confirmed, Completed and Cancelled (they were paid); Pending Payment and Expired are not counted. Revenue is the total of Confirmed and Completed bookings, in cents of USD. | Member 1 | |
| The response has `totals` for the whole period and `providers`, a page of 10 (GEN-05) with each provider's type, id, name, counts and revenue, by revenue, then number of bookings, then name. Only providers with a counted booking in the period are listed. | Member 1 | |

**Itinerary on a blog post (BLG-13)**

Built by Mostafa Elsheehy (Member 1, team lead) in Member 8's blog module, with Ali Sherif's (Member 8) agreement, on 2026-11-20. The workbook only says "an author attaches an itinerary to a post"; the points below are team decisions. Nothing changed in Member 7's module: the blog uses his existing `assertOwned`, `isPublic` and `findPublicSummaries` through the `PUBLIC_ITINERARIES` port.

| Decision | Owner | Affected modules |
|---|---|---|
| A post has at most one itinerary, `itineraryId`, set with the existing `POST /api/posts` and `PATCH /api/posts/:id`. On `PATCH`, `null` removes it and leaving it out keeps it. | Member 8 | Member 7 |
| Only one of the author's own **public** itineraries can be attached. A private, hidden, deleted, unknown or someone else's itinerary gets the same 400 on `itineraryId`, so a private itinerary's existence is never revealed. Re-sending the id already attached keeps it without checking it again. | Member 8 | Member 7 |
| Post responses (`POST`, `PATCH`, `GET /api/posts/:id`, image upload) include `itinerary`: Member 7's public summary (the one public search and the author page use), or `null`. It is read each time, so it is `null` while the itinerary is private, hidden, deleted or its author deactivated, and shows again if it becomes public. The post itself is never affected. Post lists (cards) are unchanged. | Member 8 | Member 7 |

**Favourites (BON-02)**

Built by Mostafa Ayman (Member 4) in `backend/src/favourites` from the bonus split proposed on 2026-11-20. The workbook only says a registered user saves hotels and public itineraries and views the list; the points below were decided by Member 4.

| Decision | Owner | Affected modules |
|---|---|---|
| Only the `USER` role has favourites. Admins and moderators get 403. | Member 4 | |
| `PUT /api/favourites/:type/:id` (`type` is `hotels` or `itineraries`) saves and answers 204; saving it again changes nothing. `DELETE` on the same path removes it and answers 204, also when it was not saved. | Member 4 | |
| A hotel can be saved only while it is active (shown in search, HTL-11), and an itinerary only while Member 7's `isPublic(id)` is true. Otherwise 404, the same as an unknown id, so a private itinerary is never revealed. | Member 4 | Member 7 |
| `GET /api/favourites?type=&page=` lists newest first, 10 per page. A hotel shows its name, city, country, star class and first photo; an itinerary shows Member 7's public summary (the one public search uses). No rating is shown. | Member 4 | Member 7 |
| `GET /api/favourites/:type/:id` answers `{ saved: boolean }` for the signed-in user (Milestone 2, for the save button on `/hotels/[id]` and `/itineraries/[id]`). `saved` is false for anything not saved, whether or not it exists, so it reveals nothing. Same roles as the other favourites routes. | Member 4 | Members 5, 7 |
| A favourite is kept when its item stops being visible (a deactivated hotel; an itinerary made private, hidden, deleted, or whose author is deactivated). It is listed as `{ type, id, savedAt, available: false }` with no details, can still be removed, and shows its details again if the item becomes visible again. | Member 4 | Members 1, 7 |
| Itineraries come from Member 7's `ItinerariesService` (`isPublic` to save, `findPublicSummaries` for one page of ids to list), bound with `useExisting` to the `FAVOURITE_ITINERARIES` port. An id it leaves out is listed as unavailable. | Member 4 | Member 7 |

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

- **Current user** (`GET /api/auth/me`): `id`, `name`, `email`, `role`, `status`, `mustChangePassword`, `emailVerified`, `phone?`, `preferredCurrency?`, `assignedProvider?: { type, id }`, `createdAt`.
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

### Hotels contract (Member 4)

Agreed by Members 4 and 5 and approved by Member 1 on 2026-11-08. The full design is in `docs/api/HOTELS-DESIGN.md`; the code is in `backend/src/hotels/`.

**One controller for `/api/hotels`.** `HotelsController` belongs to Member 4. Member 5's handlers live in it and call his service, with his exported DTOs. Static routes come first: `search` before `:id`, and `:id/rooms/available` before `:id/rooms/:roomId`.

| Method | Path | Owner | Access | Req |
|---|---|---|---|---|
| GET | /hotels/search | Member 5 | @Public | HTL-11, HTL-12 |
| POST | /hotels | Member 4 | @Roles(ADMIN) | HTL-01 |
| GET | /hotels/:id | Member 5 | @OptionalAuth | HTL-02 |
| PATCH | /hotels/:id | Member 4 | HOTEL_MODERATOR, own hotel | HTL-01 |
| POST, DELETE | /hotels/:id/photos, /hotels/:id/photos/:photoId | Member 4 | HOTEL_MODERATOR, own hotel | HTL-01, GEN-08 |
| PUT | /hotels/:id/policies | Member 4 | HOTEL_MODERATOR, own hotel | HTL-09, HTL-10 |
| GET | /hotels/:id/availability | Member 4 | HOTEL_MODERATOR, own hotel | HTL-08 |
| GET | /hotels/:id/rooms | Member 4 | HOTEL_MODERATOR, own hotel | HTL-03 |
| POST | /hotels/:id/rooms | Member 4 | HOTEL_MODERATOR, own hotel | HTL-03 |
| GET | /hotels/:id/rooms/available | Member 5 | @Public | HTL-15 |
| GET | /hotels/:id/rooms/:roomId | Member 4 | HOTEL_MODERATOR, own hotel | HTL-03 (Milestone 2, for the room page) |
| PATCH | /hotels/:id/rooms/:roomId | Member 4 | HOTEL_MODERATOR, own hotel | HTL-05, HTL-06 |
| DELETE | /hotels/:id/rooms/:roomId | Member 4 | HOTEL_MODERATOR, own hotel | HTL-06 |
| POST | /hotels/:id/rooms/:roomId/availability | Member 4 | HOTEL_MODERATOR, own hotel | HTL-04 |
| PATCH | /hotels/:id/rooms/:roomId/availability | Member 4 | HOTEL_MODERATOR, own hotel | HTL-05, HTL-06 |
| GET | /hotels/:id/reservations | Member 5 | @Roles(HOTEL_MODERATOR); his service checks the hotel | HTL-22 |
| GET | /hotels/:id/reviews | Member 5 | @OptionalAuth | HTL-24 |

The photo routes use Member 6's upload service (field `images`, at most 5 per hotel). `:photoId` is the photo's `id` as returned on the hotel.

**Data and formats.**

- Money is integer USD cents (`pricePerNight`). Cities and countries use the official `cityId` and `countryCode`; a hotel's country is taken from its city.
- Hotel dates are `YYYY-MM-DD`, and "today" is `todayInPlatformZone()` (Africa/Cairo).
- **Every hotel range is half-open over nights: `[startDate, endDate)`**, the same as a stay `[checkIn, checkOut)`. Adjacent bookable ranges together cover a stay.
- A room with no bookable range is not bookable. Inactive rooms and inactive hotels are left out of search.
- Hotel policy: `{ checkInTime, checkOutTime, cancellationTiers }`. Times are `"HH:mm"` (24-hour, hotel local time) or `null` until set. Tiers are `{ daysBefore, refundPercent }`: `daysBefore` is an integer ≥ 0 and unique, and `refundPercent` is 0 to 100 and may have decimals. No tiers means a 0% refund. Member 5 picks the tier with Member 2's `refundPercent()` (FLT-09 rule) and rounds the amount down to whole cents.

**What Member 4 provides.**

| To | Method | Notes |
|---|---|---|
| Member 1 | `HotelsService.findById(id)` | The hotel including `isActive`, or `null` (also for a malformed id) |
| Member 1 | `HotelsService.setActive(id, isActive)` | `'changed'`, `'unchanged'` or `'not_found'` |
| Member 5 | `HotelsService.findById(id)` | Profile, photos, amenities and policy for HTL-02 |
| Member 5 | `findSearchableHotels`, `findRooms`, `findRoomsForHotels`, `getPolicy` | Active hotels and rooms only, with `availability[]` and `blocks[]` |

**What Member 4 needs** (tokens in `backend/src/hotels/hotels.ports.ts`; both are bound to the owners' services).

| From | Token | Methods | Status |
|---|---|---|---|
| Member 5 | `RESERVATION_INVENTORY` | `lockNights(roomId, from, to, owner)`, `unlockNights(owner)`, `findOverlapping(roomIds, from, to?)`, `hasEverBeenReserved(roomId)` | Bound to `ReservationInventoryService` |
| Member 6 | `CITY_LOOKUP` | `findCity(cityId)`, returning `{ cityId, name, countryCode }` or `null` | Bound to `ReferenceDataService` |

**Room-night locks.** Member 5's lock collection has one document per room per night, with a unique index. Holds, blocks and removals of bookable nights all take these locks, so two of them can never succeed for the same night. Locks of an expired hold count as free. `findOverlapping` returns only Confirmed and Completed reservations and unexpired holds, never blocks. Completed was added by Member 5 so past stays stay Booked in the HTL-08 grid; a stay is only Completed once its check-out is before today, so checks from today on never see it. To deactivate or delete a room, Member 4 saves it as inactive first and checks reservations afterwards. Member 5 checks the room after committing his hold. Whichever happens first, the other side sees it.

**Team decisions for hotels** (not workbook rules):

| Decision | Owner | Affected modules |
|---|---|---|
| Removing bookable nights is refused over a Confirmed reservation or an unexpired hold. HTL-05 only names Confirmed; this matches HTL-06. | Members 4, 5 | |
| Unblocking dates and reactivating rooms are allowed. | Member 4 | |
| A block is at most 365 nights (400 on `endDate`); a longer closure uses several blocks. Each blocked night writes one room-night lock, so this bounds one request. Audit #13; the workbook sets no maximum. | Member 4 | |
| Deactivating a room checks reservations from today on, with no end date. | Member 4 | Member 5 |
| New bookable ranges, blocks and removals cannot start before today. | Member 4 | |
| HTL-08 shows at most 92 nights per request (400 above that). Besides Available, Booked and Blocked, it shows `Not bookable`, and `Booked` with `reservationStatus: 'Pending Payment'` and `reference: null` for an unexpired hold. | Members 4, 5 | |
| Room names are unique per hotel, ignoring case. Room type and amenities are free text. Beds and occupancy are integers ≥ 1. Star class is an integer from 1 to 5. Hotel names need not be unique. | Member 4 | |
| Admins create hotels; only the hotel's moderator edits it. A deactivated hotel's moderator can still edit it. | Members 1, 4 | |
| Lowering a room's occupancy is allowed; existing reservations keep their own copy of the room. | Members 4, 5 | |


### Contract for other modules (Member 6)

Member 6 (Ahmed Ouf, Jira GPS-9) owns payments, refunds, notifications, the audit log, reference data, uploads and the shared helpers below.

**Endpoints**

| Method | Endpoint | Who | Requirement | Main errors |
|---|---|---|---|---|
| GET | `/api/bookings/:type/:id/policies` | USER, owner | PAY-02 | 400, 401, 403, 404 |
| POST | `/api/bookings/:type/:id/accept-policies` | USER, owner | PAY-02 | 400 (`accepted` not `true`), 401, 403, 404, 409 |
| POST | `/api/payments` | USER, owner | PAY-01 | 400, 401, 403, 404, 409, 503 |
| POST | `/api/payments/webhook` | Stripe only (public) | PAY-01 | 400 (bad signature), 503 |
| POST | `/api/payments/:id/retry` | USER, owner | PAY-01 | 400, 401, 403, 404, 409, 503 |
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
5. Only the signed Stripe webhook confirms a booking (`confirmPaid`). Repeated events are handled once. A payment that succeeds after the hold ended is refunded in full with reason `HOLD_EXPIRED`; a second payment for a booking another payment already confirmed is refunded in full with reason `DUPLICATE_PAYMENT`. `already_confirmed` (a resent event for the payment that confirmed it) is never refunded.
6. After a failed attempt, `POST /api/payments/:id/retry` reuses the same PaymentIntent while the hold lasts, with the same provider check.
7. Every minute one job calls `expireHolds(now)` on each booking module and cancels the expired bookings' PaymentIntents. The same run cancels any other payment still Pending or Failed whose booking no longer awaits payment (cancelled while unpaid, already Confirmed by another payment, or gone), so it cannot be charged; a booking whose hold is still running is left alone.

Payment status: `Pending`, `Succeeded`, `Failed`, `Cancelled`. Refund status: `Pending`, `Refunded`, `Failed`. Amounts are integer cents of `PLATFORM_CURRENCY` (`USD`, `backend/src/common/currency.ts`).

**Members 3 and 5 implement** `PaymentTarget` from `backend/src/integration/payment.ports.ts`, registered as `FLIGHT_PAYMENT_TARGET` or `HOTEL_PAYMENT_TARGET`, for example `{ provide: HOTEL_PAYMENT_TARGET, useExisting: HotelReservationsService }`. Member 1 does the final wiring.

- `getPayable`: `totalAmount` in cents, `holdExpiresAt`, and `providerIds` with every airline or hotel (two for a round trip on different airlines).
- `confirmPaid`: atomic and safe to repeat. Only Pending Payment with an unexpired hold becomes Confirmed; return `already_confirmed` for the payment that confirmed it, `paid_by_other_payment` when a different payment confirmed it (a round trip paid on each leg), and otherwise `not_payable`.
- `expireHolds(now)`: Pending Payment to Expired, release seats or rooms, return the expired ids.
- `getPolicies`: the policies as snapshotted when the hold was created.
- `findUserIdsWithUpcomingConfirmedBookings`: for provider notices (ACC-15).

**Services Member 6 provides** (all from the global `IntegrationModule`; do not import Member 6's modules):

| Inject | Method | Used by |
|---|---|---|
| `REFUNDS` | `issueRefund({ bookingType, bookingId, amount, reason })`: Stripe refund; `null` for 0; repeating returns the existing refund, except that a request Stripe never accepted (`Failed` with no Stripe refund id) is sent again with the same idempotency key. `findForBooking(type, id)` for booking details. | Members 3, 5 (FLT-06, FLT-26, HTL-21) |
| `NOTIFIER` | `notify(userIds, type, payload)` with `BOOKING_CONFIRMED`, `BOOKING_CANCELLED`, `REFUND_UPDATED` or `FLIGHT_SCHEDULE_CHANGED` | Members 2, 3, 5 (GEN-01) |
| `UploadsService` | GEN-08, see below | Members 2, 4, 7, 8 |
| `ProviderStatusService` | `assertBookable(type, id)` (Member 1's service; payments calls it too) | Members 3, 5 |

Reference data (GEN-12) is the exception: import `ReferenceDataModule` and use `ReferenceDataService`. Data comes from the official CSVs in `backend/src/reference-data/data` (`npm run seed:reference`). IDs are written exactly as in the CSVs (`"cairo"`, `"EG"`, `"CAI"`); a missing or non-string ID returns `null` or `[]`.

| Method | Returns | Used by |
|---|---|---|
| `findByIata(code)` | `{ iataCode, name, timeZone, city: { id, name }, country: { code, name } }` or `null` | Member 2 (FLT-03) |
| `listAirports({ q, page })` | A page of airports (section 1 shape), sorted by IATA code; `q` matches code, name or city | Member 2 (FLT-02) |
| `findCity(cityId)` | `{ cityId, name, countryCode }` or `null` | Members 4, 5, 7 (HTL-01, HTL-11, ITN-01) |
| `findCountry(code)` | `{ code, name, currency }` or `null` | Members 5, 7 (HTL-11, ITN-05) |
| `findAirportsByCity(cityId)` | Airports in that city (same shape as `findByIata`), sorted by IATA code | Member 7 (ITN-05) |
| `listCities()` / `listCountries()` | Every city or country, sorted by name | Member 7 (ITN-21, ITN-26) |
| `isSupportedCurrency(code)` | Whether the code is in `Countries.csv` | Members 1, 7 (ACC-09, ITN-18) |

Shared helpers in `backend/src/common`: `PageQueryDto`, `pageOffset`, `toPage` and `PAGE_SIZE` (pagination.ts), `ApiErrors` (api-errors.ts), `ParseObjectIdStringPipe`, `todayInPlatformZone()` (time.ts) and `PLATFORM_CURRENCY`. Extend `PageQueryDto` for `?page` instead of declaring your own: it carries the Swagger metadata (`@ApiPropertyOptional`, minimum 1, default 1), which the Swagger CLI plugin does not add for `common/pagination.ts` because it only reads `*.dto.ts` files (2026-11-20; `test/pagination-swagger.e2e-spec.ts` checks every paged list).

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
- Cloning (ITN-21): `uploads.copy(url)` copies one uploaded image to a new file and returns a new `{ id, url, contentType, size }`, so deleting either copy leaves the other. It returns 404 if the source file is gone and 400 for a URL that is not an uploaded image.
- Airline logo: `uploads.replaceLogo(files, airline.logo?.url, async (logo) => { /* save logo on the airline */ })`. It saves the new file, runs your save, then deletes the old file. If your save fails, the new file is deleted and the old logo stays.
- A route that also takes text fields uses `@UseInterceptors(ImageUploadInterceptor(kind))` with its own `ApiBody`, reusing `imageFieldSchema(kind)` and `ApiErrors(IMAGE_UPLOAD_ERRORS)`.
- Rejections all use the section 2 error shape. Nothing is written when any file in the request is rejected.

**Member 6 decisions (2026-11-08)**

Proposed by Member 6 for GEN-08, which does not specify them. Confirmed by Members 2, 4 and 8 (2026-11-08); Member 7 uses `copy(url)` for cloning and has not raised any objection.

| Decision | Owner | Affected modules |
|---|---|---|
| A file over 5 MB returns 413; a type other than JPG or PNG (checked by the file's first bytes, not only its declared type) returns 415; too many files, no file or an unexpected field returns 400. | Member 6 | Members 2, 4, 7, 8 |
| The owner passes `existingCount` from its own document; there is no separate uploads collection. | Member 6 | Members 2, 4, 7, 8 |
| Uploading a logo for an airline that already has one replaces it, keeping 1 logo. | Member 6 | Member 2 |

### Contract for other modules (Member 2)

Member 2 (Kareem Hany, Jira GPS-5) owns airlines, flights, airports and flight search. The code is in `backend/src/flights`; the full design is in `docs/api/FLIGHTS-DESIGN.md`.

| Field | Shape | Used by |
|---|---|---|
| Airline logo (FLT-01, GEN-08) | Stored on the airline as `logo: { id, url, contentType, size }`, from Member 6's `uploads.replaceLogo`, set through `PATCH /api/airlines/:id` (multipart field `logo`). Responses return only the URL as `logoUrl` (`logo.url`, or `null` when there is no logo) in the airline response, `GET /api/flights/search` (FLT-11) and `GET /api/flights/:id` (FLT-17). Airlines saved with the older string `logoUrl` field show `logoUrl: null` until a new logo is uploaded. | Members 3, 7 |

### Contract for other modules (Member 5)

Member 5 (Mohamed Nazmy, Jira GPS-8) owns hotel search, reservations and reviews: HTL-02, HTL-11, HTL-12, HTL-15, HTL-16, HTL-17, HTL-18, HTL-20, HTL-21, HTL-22, HTL-23 and HTL-24, and the bonus HTL-26 (approved by Member 1 on 2026-11-20). The code is in `backend/src/hotel-bookings`.

**Endpoints in `/api/hotel-bookings`** (`@Roles(Role.USER)`; another user's reservation returns 404)

| Method | Endpoint | Requirement | Main errors |
|---|---|---|---|
| POST | `/api/hotel-bookings` | HTL-16, HTL-18 | 400, 401, 403, 404 (hotel), 409 (room taken, blocked or not bookable; hotel deactivated) |
| GET | `/api/hotel-bookings?group=Upcoming\|Past\|Cancelled&page=` | HTL-20 | 400, 401, 403 |
| GET | `/api/hotel-bookings/:id` | HTL-20, PAY-03 | 400, 401, 403, 404. A Cancelled reservation also has `refundAmount` (cents owed, from its tier; null before cancelling). Above 0 with `refund` null or Failed, the page offers "Retry refund", which calls cancel again (added after the 9 Dec audit). |
| GET | `/api/hotel-bookings/:id/cancellation-quote` | HTL-21 | 400, 401, 403, 404, 409 |
| POST | `/api/hotel-bookings/:id/cancel` with `{ "confirm": true }` | HTL-21 | 400, 401, 403, 404, 409 |
| GET | `/api/hotel-bookings/:id/review` | HTL-23 (Milestone 2, approved by Member 1) | 400, 401, 403, 404 (no review yet). Returns the author's review, also when hidden (marked `hidden: true`), with the hotel's reply. |
| POST | `/api/hotel-bookings/:id/review` | HTL-23 | 400, 401, 403, 404, 409 (not Completed, already reviewed, or removed by an admin) |
| PATCH | `/api/hotel-bookings/:id/review` | HTL-23 | 400, 401, 403, 404, 409 (hidden by an admin) |
| DELETE | `/api/hotel-bookings/:id/review` (204) | HTL-23 | 400, 401, 403, 404 |

**Endpoints in `/api/reviews`** (bonus, `@Roles(Role.HOTEL_MODERATOR)`, only for reviews of the moderator's own hotel; the path is the one in the project specification)

| Method | Endpoint | Requirement | Main errors |
|---|---|---|---|
| POST | `/api/reviews/:id/reply` with `{ "text": "…" }` | HTL-26 | 400, 401, 403 (another hotel), 404 (not found, hidden or deleted), 409 (already has a reply) |
| PATCH | `/api/reviews/:id/reply` with `{ "text": "…" }` | HTL-26 | 400, 401, 403, 404 (also when there is no reply) |
| DELETE | `/api/reviews/:id/reply` (204) | HTL-26 | 400, 401, 403, 404 |

The public routes (`search`, `:id`, `:id/rooms/available`, `:id/reservations`, `:id/reviews`) are in Member 4's `HotelsController`; see the Hotels contract above. Swagger at `/api/docs` lists every response shape.

**Reservation flow**

1. `POST /api/hotel-bookings` holds every selected room for 10 minutes as one Pending Payment reservation, or nothing. One lock document per room per night, with a unique index, is written in the same transaction as the reservation. The hotel and rooms are checked again after the commit (HOTELS-DESIGN.md section 4).
2. Each room's name, type, beds and price per night, and the hotel's policy (tiers and check-in/out times), are copied into the reservation. Later changes to the hotel don't affect it.
3. Member 6's payments call `confirmPaid` (Confirmed, `HTL-XXXXXX` reference, `BOOKING_CONFIRMED`) or `expireHolds` (Expired, rooms released).
4. A user cancels a Confirmed reservation as a whole before its check-in date: Cancelled, rooms released, refund through `REFUNDS`, `BOOKING_CANCELLED`.
5. A daily job at 00:05 Africa/Cairo, and once when the app starts, makes Confirmed stays Completed from the day after check-out. Only a Completed stay can be reviewed; a review posted for a stay whose check-out has passed completes it first, so it never waits for the job.

**What Member 5 provides** (all exported by `HotelBookingsModule`)

| Provides | For | Notes |
|---|---|---|
| `HOTEL_PAYMENT_TARGET` (`HotelPaymentTarget`) | Member 6 (PAY-01, PAY-02, GEN-11, ACC-15) | Implements `PaymentTarget`; `getPolicies` returns the copy taken at hold time. |
| `ReservationInventoryService` | Member 4, bound to `RESERVATION_INVENTORY` | `lockNights`, `unlockNights`, `findOverlapping`, `hasEverBeenReserved`. |
| `HotelSearchService.search(query)` | Member 4's `GET /hotels/search`, Member 7's ITN-25 | Async, one plain object. `rooms` defaults to 1, `sortBy` to `price`, `order` to `asc`, `page` to 1. |
| `HotelDetailsService`, `HotelModeratorViewService`, `HotelReviewsService.listForHotel` | Member 4's `GET /hotels/:id`, `:id/rooms/available`, `:id/reservations`, `:id/reviews` | Each checks the hotel exists (404 before 403). |
| `HotelReviewsService.exists / isPublic / hide / unhide / delete` | Member 8 (GEN-09, GEN-10) | `boolean` (true even when hidden); `boolean` (true only if not hidden and not deleted, so a hidden review can't be reported); `'changed' \| 'unchanged' \| 'not_found'`; `boolean`. No user needed, no audit log (Member 8 records it). An invalid id counts as not found. |
| `HOTEL_BOOKINGS_FOR_ITINERARY` (`ItineraryBookingsService`, `hotel-bookings/itinerary-bookings.port.ts`) | Member 7's ITN-27 (bonus, agreed with Baraa on 2026-11-20) | `findLinkable(userId, reservationId)` returns `{ id, reference, hotelId, hotelName, checkIn, checkOut, totalAmount, currency, status }`, or `null` if it doesn't exist or is another user's (also for an invalid id). Every status is returned: Member 7 links only Confirmed and Completed stays and reads the status again each time, so a stay cancelled later shows as Cancelled. `findLinkableMany(userId, reservationIds)` returns the same objects in one query, leaving out missing and other users' ids; the order is not guaranteed. Read-only. |
| `HotelBookingActivitySource`, `HotelAdminBookingsSource` | Member 1's `CombinedBookingActivity` and `CombinedAdminBookings` (ACC-12, ACC-17) | Member 1 swaps his hotel stubs for these. `list` ignores `type` and leaves the user and hotel names empty for Member 1's adapter. |

**What Member 5 uses**: Member 4's `HotelsService` and `RoomsService` (through `HOTEL_CATALOG`), Member 6's `REFUNDS`, `NOTIFIER`, `assertTransition` and `ReferenceDataService` (city and country names), Member 1's `ProviderStatusService`, `assertProviderModeratorOrThrow` and `toPublicAuthor`.

**Member 5 decisions**

Decided by Member 5, where the workbook does not say. The decisions recorded earlier in this section (Pending Payment in Upcoming, Cairo dates, min price above max, deactivated hotel details, `{ "confirm": true }`, HTL-22 guest email) are not repeated here.

| Decision | Requirement | Affected modules |
|---|---|---|
| Children (ages 0-17) count toward a room's maximum occupancy. Every room needs at least one guest, and a reservation at least one adult. | HTL-16 | |
| A Confirmed stay stays in Upcoming while it is in progress, including on the check-out day. | HTL-20 | |
| A stay becomes Completed from the day after its check-out date: by the 00:05 job, by a run at app startup (so downtime doesn't delay it), or when its owner posts a review. | HTL-23 | |
| The refund uses the tiers copied at hold time, on the full total, rounded down to a whole cent. | HTL-21 | Member 6 |
| If creating the refund fails, the reservation stays Cancelled and a repeated cancel only retries the refund. | HTL-21 | Member 6 |
| The average rating is rounded to 1 decimal place. Hidden and admin-deleted reviews are not counted (agreed with Member 8). | HTL-24 | Member 8 |
| A review hidden by an admin can't be edited. After an admin deletes a review, the user can't post a new one for that stay; after the user deletes their own, they can. | HTL-23 | Member 8 |
| Search takes exactly one of `cityId` and `countryCode`; an unknown one returns 400. It does not check guests >= rooms. | HTL-11 | Member 7 |
| A hotel's search price is its cheapest room free for the whole stay. Sorting uses `sortBy=price\|rating` and `order=asc\|desc` (default price, asc); unrated hotels are always last when sorting by rating; ties by name. | HTL-12 | Member 7 |
| Free rooms (HTL-15) and the hotel details page list rooms cheapest first, 10 per page. The details page shows the first page of reviews. | HTL-02, HTL-15 | Member 4 |
| ACC-12 blocks deactivation while the user has a Confirmed stay that is upcoming or in progress: check-out today or later, the same rule as the HTL-20 Upcoming group (decided by Member 1). | ACC-12 | Member 1 |
| A review has at most one reply. Any moderator of the hotel may post, edit or delete it, because it speaks for the hotel. The reply is shown with the review (`reply: { text, createdAt, updatedAt }` or `null`) everywhere the review is shown, including `GET /hotels/:id/reviews`; which moderator wrote it is stored but never shown. | HTL-26 | Member 4 |
| A hidden or admin-deleted review can't get a reply, and its reply can't be edited or deleted while it is hidden (404, as for a review that does not exist). Hiding a review hides its reply with it. A reply is 1-1000 characters after trimming; blank is 400. The review's author is not notified. | HTL-26 | Member 8 |
| The reply stays when the author edits the review, and is removed with the review when the author deletes it. It does not affect the rating. | HTL-26 | |

### Member 8: blog, community, reports and content moderation (2026-11-12)

Member 8 (Ali Sherif) records these for GPS-41 to GPS-44. They describe what PR #42 implements. Limits marked **(default)** are not given by the official workbook; they are repeated under "Open questions" for the team to confirm.

**Posts and public browsing (GPS-41: BLG-01 to BLG-04, BLG-12)**

| Decision | Owner | Affected modules |
|---|---|---|
| A post has a title, body, tags, status and images. The status is Draft or Published, and a new post is a Draft unless the author publishes it (BLG-01). Title is at most 150 characters and body at most 20,000 characters **(default)**. | Member 8 | |
| Only the author can edit or delete their own post (BLG-04). Another user gets 403 for a published post and 404 for a draft or hidden post, so a draft's existence is never revealed. | Member 8 | |
| Drafts are never public. They do not appear in browsing, search, tag lists or the author page, and only their author can open them. | Member 8 | |
| The author can change a post's status with `PATCH /api/posts/:id`. A Published post can go back to Draft, and a Draft can be published again (BLG-04, BLG-08). Going back to Draft clears `publishedAt`, so the post leaves browsing, search, tag lists and the author page. Publishing sets `publishedAt` to that moment, so a republished post is listed as the newest one. | Member 8 | |
| `GET /api/posts/mine` lists the author's own posts, drafts included, newest first, with title, status, dates, like count and comment count (BLG-03). | Member 8 | |
| `GET /api/posts` is open to guests and lists published posts newest first, 10 per page, with an optional `tag` filter (BLG-02, BLG-08). Drafts, hidden posts and posts of deactivated authors are never listed. | Member 8 | |
| `GET /api/posts/:id` returns the post with its author, tags, images, like count, comment count and the first page of comments, oldest first. Guests can open published posts. A draft is visible only to its author, and a hidden post only to its author and admins. Anyone else gets 404. | Member 8 | |
| `GET /api/authors/:id` (BLG-12) returns the author's id, name and join date (`joinedAt`), never their email, together with their published posts, newest first, and their public itineraries from Member 7, most recently updated first, 10 per page each. | Member 8 | Member 7 |
| `GET /api/authors/:id` gives 404 for an unknown id, for a deactivated user, and for any account that is not a regular user (admin and moderator accounts), so the page shows nothing about them (BLG-12). | Member 8 | |

**Search (GPS-43: BLG-09)**

| Decision | Owner | Affected modules |
|---|---|---|
| `GET /api/posts?q=` searches the title, the tags and the author's name, ignoring case. The keyword is at most 100 characters **(default)**. Only published posts that are not hidden and whose author is not deactivated can be found. | Member 8 | |
| Each result shows the title, author, date and an excerpt: the first 150 characters **(default)** of the body, with whitespace collapsed and a final "…" when it was cut. No match gives an empty list, which is the "no results" case. | Member 8 | Frontend |
| With `q`, results are ranked by likes plus comments, highest first, and newest first on a tie. Without `q` the newest posts come first. | Member 8 | |
| Lists use the shared pagination (`page` query, 10 per page) and return `data`, `page`, `pageSize`, `total` and `totalPages`. | Member 8 | All list endpoints |

**Post images (GPS-43: BLG-10)**

| Decision | Owner | Affected modules |
|---|---|---|
| `POST /api/posts/:id/images` attaches images to the author's own post, drafts included (BLG-10, GEN-08). Send one or more files in the multipart field `images`. JPG or PNG only, up to 5 MB each, at most 5 images per post in total. If any file is rejected, none is saved. It returns the whole updated post (201). Errors: 400 (no file, more than 5 images in total, or a malformed id), 413 (file too large), 415 (not JPG or PNG), 401 (not logged in), 403 (not a registered user, or the post belongs to someone else, admins included), 404 (the post does not exist, or it is another user's draft). | Member 8 | Member 6 |
| `DELETE /api/posts/:id/images/:imageId` removes one image from the author's own post and deletes its file (204, no confirmation body). A file that cannot be deleted is logged and does not fail the request. Errors: 400 (malformed id), 401, 403, 404 (the post or the image does not exist, including removing the same image twice). Removing an image makes room for a new one. | Member 8 | Member 6 |
| Each image in a post is returned as `{ id, url, contentType, size }`, the same shape as Member 6's uploads. The original file name is not stored. Deleting a post, by its author or by an admin, also deletes its image files. | Member 8 | Member 6 |

**Comments, likes and tags (GPS-42: BLG-05 to BLG-08)**

| Decision | Owner | Affected modules |
|---|---|---|
| Commenting, liking and unliking need a logged-in registered user. A comment is trimmed, not empty and at most 500 characters. Comments are listed oldest first. Drafts, hidden posts and posts of deactivated authors cannot be commented on or liked (404). | Member 8 | |
| A user can edit or delete only their own comment (403 for someone else's, 404 if it does not exist) (BLG-07). | Member 8 | |
| A user can like a post once. Liking again gives 409. Unliking a post the user did not like gives 404. Both return the new like count (BLG-06). | Member 8 | |
| A post has at most 5 tags of at most 30 characters each. Tags are trimmed, lower-cased and de-duplicated, so "Cairo" and " cairo " are the same tag (BLG-08). `GET /api/tags/:tag/posts` lists the published posts with that tag. | Member 8 | |
| The like count and comment count stored on a post always match the likes and comments. Hiding a comment lowers the count, and deleting a post deletes its comments and likes. | Member 8 | |

**Reports and content moderation (GPS-44: GEN-09, GEN-10)**

| Decision | Owner | Affected modules |
|---|---|---|
| A registered user can report a post, comment, review or itinerary that they can open (`POST /api/reports`), with a required reason of 1 to 500 characters **(default)**. Each user can report an item once; a second report gives 409. An item the user cannot open, or that does not exist, gives 404, so a draft or private itinerary is never revealed. | Member 8 | Members 5, 7 |
| Reporting a review uses `HotelReviewsService.isPublic`: true only while the review is neither hidden nor deleted by an admin (the same filter as the public list and the average). A hidden review therefore can't be reported and gives 404, like any item the user can't open. Hide, unhide and delete still find it through `exists`. Added by Member 5. | Member 8 | Member 5 |
| Only admins use the moderation routes (`/api/admin/reports` and `/api/admin/content`). Everyone else gets 403 and guests get 401. | Member 8 | Member 1 |
| The admin report list shows open reports by default, oldest first, and can be filtered by status and by type. It uses the shared pagination. | Member 8 | |
| An admin resolves a report with `dismiss`, `hide` or `delete`. Hide and delete also close every other open report about the same item. Resolving a report that is already resolved gives 409. | Member 8 | |
| `PATCH /api/admin/content/:type/:id/hide` hides content directly and gives 204, or 409 if it is already hidden. `DELETE /api/admin/content/:type/:id` deletes it. The type is post, comment, review or itinerary. | Member 8 | Members 5, 7 |
| Hidden posts and comments stay visible to their author and to admins, and to nobody else. | Member 8 | |
| Hide and delete are written to the audit log as `POST_HIDDEN`, `POST_DELETED`, `COMMENT_HIDDEN`, `COMMENT_DELETED`, `REVIEW_HIDDEN`, `REVIEW_DELETED`, `ITINERARY_HIDDEN` and `ITINERARY_DELETED`. A hide that changes nothing is not recorded. | Member 8 | Members 1, 6 |

**Open questions for the team**

- The workbook gives no limit for the post title (150 characters), the post body (20,000), the excerpt (150), the search keyword (100) or the report reason (500). Member 8 used these defaults. Confirm or change them.

### Contract for other modules (Member 7)

Member 7 (Baraa Tantawy, Jira GPS-10) owns itineraries: ITN-01, ITN-03, ITN-05, ITN-07, ITN-08, ITN-09, ITN-10, ITN-12, ITN-14, ITN-16, ITN-18, ITN-20, ITN-21, ITN-25 and ITN-26, and the bonus ITN-27 and ITN-28. The code is in `backend/src/itineraries`. The decisions behind these endpoints are in the team decision tables above.

**Endpoints** (login required and owner only, unless the table says otherwise; another user's itinerary returns 403 and an unknown one 404). Swagger at `/api/docs` lists every response shape and error.

| Method | Endpoint | Requirement |
|---|---|---|
| GET | `/api/itineraries/public/search?q=&minDays=&maxDays=&countryCode=&cityId=&page=` (guests allowed) | ITN-21 |
| GET | `/api/itineraries/public/:id?currency=` (guests allowed) | ITN-21, ITN-18 |
| POST | `/api/itineraries/:id/clone` (role USER; any public itinerary) | ITN-21 |
| POST | `/api/itineraries` (role USER) | ITN-01 |
| GET | `/api/itineraries?page=` | ITN-03 |
| GET | `/api/itineraries/:id` | ITN-03 |
| PATCH | `/api/itineraries/:id` | ITN-01, ITN-20 |
| DELETE | `/api/itineraries/:id` with `{ "confirm": true }` (204) | ITN-01 |
| POST | `/api/itineraries/:id/days` | ITN-05 |
| PATCH | `/api/itineraries/:id/days/reorder` | ITN-08 |
| PATCH | `/api/itineraries/:id/days/:dayId` | ITN-05 |
| DELETE | `/api/itineraries/:id/days/:dayId` with `{ "confirm": true }` | ITN-07 |
| POST | `/api/itineraries/:id/days/:dayId/activities` | ITN-10 |
| PATCH, DELETE | `/api/activities/:id` | ITN-10 |
| POST | `/api/activities/:id/images` (multipart, JPG or PNG) | ITN-12, GEN-08 |
| DELETE | `/api/activities/:id/images/:imageId` | ITN-12 |
| POST | `/api/itineraries/:id/days/:dayId/budgets` | ITN-14 |
| PATCH, DELETE | `/api/budgets/:id` | ITN-14 |
| POST | `/api/itineraries/:id/transport-costs` | ITN-16 |
| PATCH, DELETE | `/api/transport-costs/:id` | ITN-16 |
| GET | `/api/itineraries/:id/budget-summary?currency=` | ITN-14, ITN-09, ITN-18 |
| GET | `/api/itineraries/:id/flights?from=&tripType=&departureDate=&returnDate=&adults=&children=&infants=&cabinClass=&page=` | ITN-26 |
| GET | `/api/itineraries/:id/hotels?group=&guests=&rooms=&page=` | ITN-25 |
| GET | `/api/itineraries/:id/pdf?currency=` (returns `application/pdf`) | ITN-28 (Bonus) |
| POST | `/api/itineraries/:id/bookings` with `{ type, bookingId }` | ITN-27 (Bonus) |
| GET | `/api/itineraries/:id/bookings` | ITN-27 (Bonus) |
| DELETE | `/api/itineraries/:id/bookings/:linkId` (204) | ITN-27 (Bonus) |

**How itineraries behave**

1. Day numbers, dates and city groups are never stored. Day n is the n-th day in the list, dated start date + (n - 1), and a city group is a run of consecutive days in the same city. They are computed on every read, so adding, deleting or reordering a day cannot leave them wrong.
2. Activities, budget entries and transport costs are separate collections. Deleting a day or an itinerary deletes theirs with it, including the activities' image files.
3. Money is stored as integer minor units in the currency entered. The budget summary gives one total per currency and the same totals converted to one display currency (ITN-18).
4. Exchange rates come from FXRatesAPI once per Cairo day and are cached. If the API is down, the last cached rates are used; with nothing cached, the owner's budget summary returns 503.
5. A clone is a separate, private itinerary with its own copies of the image files.

**What Member 7 provides** (`ItinerariesService`, the only export of `ItinerariesModule`)

| Provides | For | Notes |
|---|---|---|
| `exists(id)` | Member 8 (GEN-09, GEN-10) | `boolean`. True for any itinerary, including hidden and private ones. |
| `isPublic(id)` | Member 8 (GEN-09) | `boolean`. True only if it is public, not hidden and its owner is not deactivated. |
| `hide(id)` / `unhide(id)` | Member 8 (GEN-10) | `'changed' \| 'unchanged' \| 'not_found'`. |
| `delete(id)` | Member 8 (GEN-10) | `boolean`; false if it did not exist. Deletes its activities, budget entries, transport costs and image files too. |
| `findPublicByOwner(userId, page)` | Member 8 (BLG-12 author page) | A page of public summaries, most recently updated first. Empty for a deactivated or unknown owner. |
| `findPublicSummaries(ids)` | Member 4 (BON-02 favourites, bonus) | The same summaries for the given ids, in the order given, each once. Only itineraries that `isPublic` would accept (public, not hidden, owner not deactivated); every other id, including a malformed one, is left out without an error. No paging: pass one page of ids. Two queries however many ids. |

None of these take a user or write the audit log (Member 8 records it), and an invalid id counts as not found.

**What Member 7 uses**: Member 6's `ReferenceDataService` (countries, cities, airports and the supported currencies), `UploadsService` and `@ImageUpload('activity')`; Member 2's `FlightsService.searchFlights`; Member 3's `FlightBookingsService.seatsNeeded` and `FLIGHT_BOOKINGS_FOR_ITINERARY` (ITN-27); Member 5's `HotelSearchService.search` and `HOTEL_BOOKINGS_FOR_ITINERARY` (ITN-27); Member 1's decorators, `assertOwnerOrThrow` and `toPublicAuthor`.

**Configuration**: `FXRATES_API_KEY` is optional. It is read on the backend only and sent in the `Authorization` header. Without it (or with the `.env.example` placeholder), FXRatesAPI is called without a key, which it allows. The PDF fonts in `src/itineraries/fonts/` are copied into `dist` by `nest-cli.json`; no setting is needed.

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

## 9. Known limitations (Milestone 1)

Found by the Milestone 1 audit (2026-11-20) and not fixed before the deadline, because the fixes change payments and bookings and could not be tested safely in time. They are planned for Milestone 2.

| Area | Limitation | Requirement |
|---|---|---|
| Hotels | The room status grid shows nights of Completed stays as Available. Stays become reviewable only when the 00:05 job runs. | HTL-08, HTL-23 |
| Reports | Reports stay open after their content is deleted by its author. | GEN-10 |
| Admin analytics | A Cancelled booking adds nothing to revenue, because the share kept after a partial refund is not known through the ACC-17 sources. | BON-01 |
