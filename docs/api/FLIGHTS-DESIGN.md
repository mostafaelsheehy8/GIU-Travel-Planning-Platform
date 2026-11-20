# M1-02 — Member 2: Flights — Airline, Flight Management & Search (Kareem Hany)

Jira: GPS-5 (planning GPS-17 to GPS-20). Milestone 1, backend only.
Requirements: FLT-01, FLT-02, FLT-03, FLT-04, FLT-05, FLT-06, FLT-08, FLT-09, FLT-11, FLT-15, FLT-17, FLT-30, GEN-06, plus the cabin-class filter FLT-12(c).
Status: final. Approved by Member 1 (Mostafa). GPS-51 is closed and the auth code is on `develop`.

## 1. Scope and ownership

| Area | Requirement IDs | Jira |
| --- | --- | --- |
| Airline profile and airports | FLT-01, FLT-02 | GPS-17 |
| Flight creation and cabins | FLT-03, FLT-04, GEN-06 | GPS-18 |
| Flight edits, cancellation and policies | FLT-05, FLT-06, FLT-08, FLT-09, FLT-30 | GPS-19 |
| Search, filters, sorting and details | FLT-11, FLT-15, FLT-17, FLT-12(c) | GPS-20 |

Not in this slice:

- Member 3 (Ali): round-trip and passenger types (FLT-12a/b), holds, bookings, booking cancellation, the passenger notifications when a flight is cancelled.
- Member 6 (Ahmed): Airport, City and Country schemas and the seed, notifications, uploads, refunds, the hold-expiry job, and `ScheduleModule.forRoot()`.
- Member 1 (Mostafa): auth, roles, moderator accounts, provider deactivation routes and the `ProviderDirectory` adapter.

## 2. Data model

Airports come from Member 6's `ReferenceDataModule`. The flights module defines only `airlines` and `flights`. Cabins and policies are embedded because they are bounded and owned by their parent.

```typescript
Airline {                                   // FLT-01, FLT-08, FLT-09, ACC-15
  name: string                              // required
  code: string                              // /^[A-Z0-9]{2,3}$/, unique (approved by team)
  logo?: { id, url, contentType, size }     // Member 6 SavedImage; set via uploads.replaceLogo (new logo replaces old); responses return logo.url as logoUrl
  isActive: boolean                         // default true; false = hidden from search, not bookable
  baggagePolicy?: {                         // optional; absent = no extra bags allowed (FLT-08)
    extraBagPrice: number                   // integer > 0, USD cents
    maxExtraBagsPerPassenger: number        // integer >= 0
  }
  cancellationTiers: [{
    daysBeforeDeparture: number             // integer >= 0, unique in the array
    refundPercent: number                   // 0..100
  }]
}

Flight {                                    // FLT-03, FLT-30
  airlineId: ObjectId                       // @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Airline' })
  flightNumber: string
  departureAirport: string                  // official IATA code, e.g. "CAI"
  arrivalAirport: string                    // official IATA code, != departureAirport
  departureTimeUtc: Date
  arrivalTimeUtc: Date
  departureLocalDate: string                // "YYYY-MM-DD" at the departure airport
  departureTimeZone: string                 // IANA zone of the departure airport, copied from findByIata at creation
  arrivalTimeZone: string                   // IANA zone of the arrival airport, copied from findByIata at creation
  durationMinutes: number
  status: 'Scheduled' | 'Cancelled' | 'Departed'
  cabins: Cabin[]                           // embedded
  cancelledAt?: Date
}

Cabin {                                     // FLT-04
  class: 'Economy' | 'PremiumEconomy' | 'Business' | 'First'   // once per flight
  totalSeats: number                        // integer > 0
  seatsBooked: number                       // changed only by Member 3
  seatsHeld: number                         // changed only by Members 3 and 6
  seatsAvailable: number                    // = totalSeats - seatsBooked - seatsHeld
  price: number                             // integer > 0, USD cents
  freeBagsPerPassenger: number              // integer >= 0
  maxBagWeightKg: number                    // > 0, also the limit for each extra bag (FLT-08)
}
```

Indexes:

- `airlines.code`, unique
- `flights { airlineId, flightNumber, departureLocalDate }`, unique (FLT-03)
- `flights { departureAirport, arrivalAirport, departureLocalDate, status }`, for search

Seat counters change only through one atomic `updateOne` with `$inc` and an `$elemMatch` condition on the cabin, for example `seatsAvailable >= N`. There is never a read followed by a write.

## 3. Time zones (FLT-03, GEN-06)

- The moderator enters local wall-clock times with no offset. `luxon` converts them to UTC using each airport's IANA `timeZone` from `ReferenceDataService.findByIata`.
- Arrival-after-departure and departure-not-in-the-past are checked in UTC. `departureLocalDate` is stored for search and the duplicate check.
- Every time in a response is `{ utc, local, timeZone }`. Clients show `local` as it is.
- `durationMinutes` is arrival UTC minus departure UTC.

## 4. Endpoints (all under /api)

`JwtAuthGuard` is global. No new guards are created (AGENTS.md). "Own" means the service loads the airline or flight and then calls `assertProviderModeratorOrThrow(user, ProviderType.AIRLINE, airlineId)`, which returns 403 otherwise. Moderators of a deactivated airline can still edit and cancel (team decision D3).

| Method | Path | Access | Req |
| --- | --- | --- | --- |
| POST | /airlines | @Roles(ADMIN) | FLT-01 |
| GET | /airlines/:id | @Public | FLT-01 |
| PATCH | /airlines/:id | AIRLINE_MODERATOR, own; optional multipart field `logo` via Member 6's `ImageUploadInterceptor('airline-logo')` | FLT-01 |
| PUT | /airlines/:id/baggage-policy | AIRLINE_MODERATOR, own | FLT-08 |
| PUT | /airlines/:id/cancellation-policy | AIRLINE_MODERATOR, own | FLT-09 |
| GET | /flights/:id/bookings | AIRLINE_MODERATOR, own; any flight status. Bookings from Member 3 through `BOOKINGS.listForFlight` | FLT-29 |
| GET | /flights/:id/passengers/export | AIRLINE_MODERATOR, own; CSV download. Passengers from `BOOKINGS.listPassengersForFlight` | FLT-29 |
| GET | /airports | @Public. Query: `q`, `page`. Returns `ReferenceDataService.listAirports` | FLT-02 |
| POST | /flights | AIRLINE_MODERATOR; airline taken from `user.assignedProvider` | FLT-03 |
| GET | /flights/search | @Public; one handler, owned by Member 2 | FLT-11, FLT-15, FLT-12 |
| GET | /flights/:id | @Public | FLT-17 |
| PATCH | /flights/:id | AIRLINE_MODERATOR, own | FLT-05 |
| POST | /flights/:id/cancel | AIRLINE_MODERATOR, own; body `{ "confirm": true }`; also re-runs on a Cancelled flight (retry) | FLT-06 |
| POST | /flights/:id/cabins | AIRLINE_MODERATOR, own | FLT-04 |
| PATCH | /flights/:id/cabins/:cabinId | AIRLINE_MODERATOR, own | FLT-04, FLT-05 |

`/flights/search` is declared before `/flights/:id`.
- Errors use `{ statusCode, message, error, details? }`.
- Lists use `{ data, page, pageSize: 10, total, totalPages }`.
- Status codes: 400 for validation or a broken rule, 401 not logged in, 403 not allowed, 404 not found, 409 for a duplicate or a change blocked by bookings.

**Swagger:**

- Every endpoint, DTO, response and important error is documented. Errors use `ApiErrors` from `common/api-errors.ts`.
- The logo upload on `PATCH /airlines/:id` uses Member 6's `ImageUploadInterceptor('airline-logo')` with our own `ApiBody`, which reuses his `imageFieldSchema('airline-logo')`. We don't use `@ImageUpload`, because that decorator makes the file required and this route also takes `name` and `code` (uploads contract). The multipart field is `logo`, with at most 1 file. Swagger documents 400 (validation, or more than one file), 413 (over 5 MB) and 415 (not JPG or PNG). There is no 501 since Member 6's service is bound.
- The service calls `uploads.replaceLogo(files, airline.logo?.url, persist)`, where `persist` saves `name`, `code` and `logo` in one update. If that update fails (for example 409 for a used code), Member 6 deletes the new file and the old logo stays.
- The airline stores the whole `logo` object. Every response that shows the airline (the airline endpoints, FLT-11 search and FLT-17 flight details) returns only its URL, under the existing field name `logoUrl` (`logo.url`, or `null`), because GEN-08 serves images by URL (Mostafa's review). `SavedImageDto` is not used in responses.
- Airlines saved with the older string `logoUrl` field are not migrated. That field is no longer in the schema, so it is ignored and the airline shows `logoUrl: null` until a new logo is uploaded. No real logo could be saved while uploads returned 501. Because `replaceLogo` gets no old URL for these airlines, it never tries to delete a file it did not create.
- The search response `{ outbound, return? }` is documented with each leg in the agreed pagination shape: `{ data, page, pageSize, total, totalPages }`.

## 5. DTOs (class-validator, unknown fields rejected)

- CreateAirlineDto: `name`, `code` (format above), `baggagePolicy?` (BaggagePolicyDto)
- UpdateAirlineDto: `name?`, `code?`, and an optional `logo` file (read by Member 6's interceptor, not part of the DTO)
- BaggagePolicyDto: `extraBagPrice` (positive integer), `maxExtraBagsPerPassenger` (integer >= 0)
- CancellationPolicyDto: `tiers[]` of `{ daysBeforeDeparture: integer >= 0, refundPercent: 0..100 }`, with no duplicate thresholds
- CreateFlightDto: `flightNumber`, `departureAirport`, `arrivalAirport` (uppercase IATA), `departureLocal`, `arrivalLocal` (ISO local time with no offset), `cabins?`
- CabinDto: `class` (enum), `totalSeats` (integer > 0), `price` (positive integer), `freeBagsPerPassenger` (integer >= 0), `maxBagWeightKg` (> 0)
- UpdateFlightDto: `departureLocal?`, `arrivalLocal?`, `departureAirport?`, `arrivalAirport?`
- UpdateCabinDto: `price?`, `totalSeats?`
- CancelFlightDto: `confirm` must be `true`
- SearchFlightsDto, one shared DTO:
    - Member 2: `from`, `to`, `date`, `cabinClass?` (FLT-12c), `minPrice?`, `maxPrice?`, `sortBy?` (price, duration or departure), `order?`, `page?`
    - Member 3, confirmed by Ali: `returnDate?`, `adults` (>= 1), `children?`, `infants?` (<= adults)

## 6. Business rules

- **FLT-02:** `GET /api/airports` returns `ReferenceDataService.listAirports({ q, page })` as it is. Each item has the airport's `iataCode`, `name`, `timeZone`, its **city name** (`city: { id, name }`) and its **country name** (`country: { code, name }`), not only IDs. The list uses the agreed pagination shape `{ data, page, pageSize: 10, total, totalPages }`.
- **FLT-03:** both airports must be in the seed list (otherwise 400) and must differ. Arrival must be after departure (UTC), and departure must not be in the past. The flight number must be unique per airline and local departure date (409).
- **FLT-04:** each class at most once per flight (409). A cabin can be added after bookings exist, on Scheduled flights only (team decision).
- **FLT-05:**
    - Only own Scheduled flights can be edited.
    - The airports are locked once the flight has any booking (`hasAnyBooking`, with no status filter).
    - Seats cannot go below booked + held. This is an atomic update on `seatsAvailable >= k`.
    - A price change does not touch existing bookings, because each booking keeps a price snapshot.
    - New times are re-validated.
    - When the times or the airports change, `departureLocalDate` and `durationMinutes` are recomputed, and the duplicate rule (airline + flight number + local departure date) is checked again (409).
    - On a time change, Member 2 calls Member 3's `syncFlightSchedule(flightId)` before the notification, so the bookings carry the new times (segment times, `datesStart`, `datesEnd`). A failure is logged and the edit still returns 200 (agreed with Member 3).
    - On a time change, Member 2 sends `notify(userIds, 'FLIGHT_SCHEDULE_CHANGED', { flightId, flightNumber, oldDeparture, newDeparture, oldArrival, newArrival, oldDepartureLocal, newDepartureLocal, oldArrivalLocal, newArrivalLocal, departureTimeZone, arrivalTimeZone })`. The first four times are in UTC; the `*Local` times are wall-clock times at each airport (`yyyy-MM-ddTHH:mm:ss`, no offset), with the airports' IANA time zones (GEN-06, M1 audit).
- **FLT-06:**
    - The flight must be own, Scheduled, before departure, and the request must carry `{ confirm: true }`.
    - The flight becomes Cancelled and drops out of search. Member 2 then calls Ali's `cancelAllForFlight`.
    - That function cancels the Confirmed bookings with a full refund (`issueRefund`, reason `PROVIDER_CANCELLATION`), releases the pending holds, and notifies the passengers.
    - **Safe retry:** if `cancelAllForFlight` fails after the flight is Cancelled, the endpoint returns the error and the moderator can call it again. A repeat call on a flight that is **already Cancelled** skips the status change and only re-runs `cancelAllForFlight`. That function is idempotent:
        - It only touches bookings that are still Confirmed or Pending Payment, each with a conditional update.
        - `issueRefund` is idempotent per booking.
        - It sends a notification only for a booking it actually changed.
        - So a second run finishes the remaining bookings and never refunds or notifies twice. (Agreed with Ali.)
- **FLT-08:** extra-bag price > 0, maximum extra bags >= 0. Each extra bag has the cabin's `maxBagWeightKg`. The baggage policy is optional on airline creation. An airline with **no policy allows no extra bags**, the same as a maximum of 0. `PUT /airlines/:id/baggage-policy` sets it later.
- **FLT-09:**
    - `daysRemaining = floor((departureUtc - now) / 24h)`. This value can be negative.
    - `refundPercent` picks the tier with the highest threshold that is <= the days remaining. If no tier applies, including negative days, the refund is 0%.
- **FLT-11 / FLT-12c / FLT-15:**
    - Search returns Scheduled flights with `departureTimeUtc > now` and an active airline, on that local date. Past dates are not rejected; they just return no results.
    - A cabin is listed if `seatsAvailable >= seatsNeeded` and it matches `cabinClass?` and the inclusive min/max price (400 if min > max).
    - A flight is **dropped** when none of its cabins match.
    - Results sort by price, duration or departure, 10 per page. For `sortBy=price`, each flight is sorted by its **cheapest matching cabin**. An empty result is `data: []`.
- **FLT-17:** details include the airline, flight number, airports, local times, duration, and each cabin's price, remaining seats and baggage. They also include the extra-bag policy and the cancellation tiers. For a **deactivated airline**, `GET /api/flights/:id` still returns 200 (not 404), and the response includes `airline.isActive: false`. Such a flight still cannot be booked (`assertBookable` returns 409). This follows team decision `docs/api/API-CONTRACTS.md` section 7.
- **FLT-30:** an `@Cron` every minute sets past Scheduled flights to Departed. It uses Member 6's single `ScheduleModule.forRoot()`. Search and edit also check `departureTimeUtc > now`.

## 7. Contracts with other members

Member 2 provides:

- **Member 1:** `AirlinesService.findById(id)`, which returns the airline (including `isActive`) or `null`. `AirlinesService.setActive(id, isActive)`, which returns `'changed' | 'unchanged' | 'not_found'`.
- **Member 3:**
    - `FlightsService.searchFlights(dto, seatsNeeded)`
    - `findBookable(flightId, cabinId)`, which checks the flight level only
    - `daysRemaining` and `refundPercent`
    - the Flight and Cabin schemas

Member 2 needs:

- **Member 1:** the decorators, `assertProviderModeratorOrThrow`, and `ProviderStatusService` (used by Ali).
- **Member 3:** `hasAnyBooking`, `getConfirmedPassengerUserIds` and `cancelAllForFlight`, plus a helper for `seatsNeeded`. Ali agreed that Kareem stubs these behind a token in the flights module until he implements them.
- **Member 6:**
    - `ReferenceDataService.findByIata` and `listAirports`
    - `notify()` and `uploads.replaceLogo(files, oldUrl, saveFn)`: saves the new file, runs our DB update, then deletes the old file; if our save fails the new file is deleted and the old logo stays. 413 over 5 MB, 415 not JPG/PNG, 400 for zero or several files.
    - `ScheduleModule.forRoot()`

- **Member 7 (Baraa), ITN-26:** `searchFlights(dto, seatsNeeded, options?: { toAirports?: string[] })`. When `toAirports` is given, the outbound leg searches `dto.from` to **any** of those airports, and the return leg any of them back to `dto.from`, in one query, so sorting and pagination stay correct. `dto.to` is ignored then (Baraa sets it to the first airport for DTO validation). Baraa gets a city's airports from Member 6's `ReferenceDataService`. Service-level only; the HTTP endpoint doesn't change. Agreed with Baraa on 8 Nov.

Search: `GET /api/flights/search` has one handler. It searches the outbound leg, and searches the return leg too when `returnDate` is set. The response is `{ outbound, return? }`, confirmed by Ali.

## 8. Team decisions that are not workbook rules

- A deactivated airline's moderator can still edit and cancel flights. A suspended moderator cannot log in.
- A deactivated airline's moderator can also create flights and add cabins (extends D3; confirmed by Member 1). Those flights stay hidden from search and can't be booked while the airline is inactive.
- A cabin can be added after bookings exist, on Scheduled flights only.
- Platform currency is USD, stored as integer cents.
- Search with `from == to` returns 200 with `data: []` (no extra rule; such flights can't exist).
- `SearchFlightsDto` rejects a `returnDate` before `date` with 400 (`returnDate cannot be before date`); the same day is allowed (FLT-12a, M1 audit; Ali informed).
- One `page` value applies to both legs of a round trip; each leg has its own `total` and `totalPages`.
- Flight details for a deactivated airline show the real cabin data plus `airline.isActive: false`; booking is refused by `assertBookable`.
- Flight edit (FLT-05): resending the stored airport is not an airport change, so it isn't blocked by bookings.
- Flight edit (FLT-05): the schedule-change notification is skipped when no passenger has a Confirmed booking; a failure in the passenger lookup is logged like a notify failure, and the edit still returns 200.
- Flight edit (FLT-05): a failed `syncFlightSchedule` is logged and not retried (agreed with Member 3). Sending the same times again is not a change, so the bookings keep the old times until the flight's times change again; the sync is safe to repeat, so that later change fixes them.
- Airline code format `/^[A-Z0-9]{2,3}$/` and a unique airline code (approved by Member 1).
- `daysRemaining` uses `floor` (whole days); Kareem's choice, because the workbook does not say how to count days.
- The duplicate flight-number check uses the local departure date (approved by Member 1: FLT-03 says "same departure date", and FLT-11 also searches by the local date).

## 9. Open items

- Due 15 Nov for Member 1: `AirlinesService.findById(id)` and `AirlinesService.setActive(id, isActive)`.
