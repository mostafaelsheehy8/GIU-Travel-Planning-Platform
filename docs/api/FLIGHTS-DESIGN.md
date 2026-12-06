# M1-02 — Member 2: Flights — Airline, Flight Management & Search (Kareem Hany)

Jira: GPS-5 (planning GPS-17 to GPS-20). Milestone 1, backend only.
Requirements: FLT-01, FLT-02, FLT-03, FLT-04, FLT-05, FLT-06, FLT-08, FLT-09, FLT-11, FLT-15, FLT-17, FLT-30, GEN-06, plus the cabin-class filter FLT-12(c), and the bonus FLT-28 (seat selection, section 10).
Status: final. Approved by Member 1 (Mostafa). GPS-51 is closed and the auth code is on `develop`.

## 1. Scope and ownership

| Area | Requirement IDs | Jira |
| --- | --- | --- |
| Airline profile and airports | FLT-01, FLT-02 | GPS-17 |
| Flight creation and cabins | FLT-03, FLT-04, GEN-06 | GPS-18 |
| Flight edits, cancellation and policies | FLT-05, FLT-06, FLT-08, FLT-09, FLT-30 | GPS-19 |
| Search, filters, sorting and details | FLT-11, FLT-15, FLT-17, FLT-12(c) | GPS-20 |
| Seat selection: seat map and seat port (bonus, section 10) | FLT-28 | not created yet |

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
| GET | /airlines/:id/flights | AIRLINE_MODERATOR, own (ownership checked first: another airline is 403, 404 only if the own airline is gone). Query: optional `status` (Scheduled, Cancelled, Departed), `page`. Newest departure first, 10 per page, `Page<FlightResponseDto>`. For the M2 airline dashboard; index `{ airlineId, status, departureTimeUtc: -1 }` | FLT-03, FLT-05, FLT-06, FLT-30 |
| GET | /flights/:id/bookings | AIRLINE_MODERATOR, own; any flight status. Bookings from Member 3 through `BOOKINGS.listForFlight` | FLT-29 |
| GET | /flights/:id/passengers/export | AIRLINE_MODERATOR, own; CSV download. Passengers from `BOOKINGS.listPassengersForFlight` | FLT-29 |
| GET | /airports | @Public. Query: `q`, `page`. Returns `ReferenceDataService.listAirports` | FLT-02 |
| POST | /flights | AIRLINE_MODERATOR; airline taken from `user.assignedProvider` | FLT-03 |
| GET | /flights/search | @Public; one handler, owned by Member 2 | FLT-11, FLT-15, FLT-12 |
| GET | /flights/:id | @Public | FLT-17 |
| GET | /flights/:id/seats?cabinId= | @Public; seat map of one cabin (section 10.5) | FLT-28 (bonus) |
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

## 10. Seat selection (FLT-28, bonus)

Kareem Hany (Member 2) designed it, agreed with Ali Issa (Member 3, booking side of FLT-28). The workbook says only: "The system shall allow seat selection." (Registered User, depends on FLT-11). The specification lists only `PATCH /api/flight-bookings/:id/seat` (FLT-28, Optional). Everything else here is a team decision.

Status: approved by Ali on 2026-11-20. Member 2's part is on `feature/FLT-28-seat-selection`. The Jira key will be added when Mostafa creates the task.

### 10.1 Split of work and agreed rules

| Member 2 (Kareem) | Member 3 (Ali) |
| --- | --- |
| Seat map per cabin (storage, labels) | `PATCH /api/flight-bookings/:id/seat` (spec §8.4) |
| `GET /api/flights/:id/seats?cabinId=` | Which passenger sits where (stored in his booking) |
| `BOOKING_SEATS` port: `reserveSeats`, `confirmSeats`, `releaseSeats` | Counts: one seat per adult/child, none for infants, per segment |
| Keeping the map right on FLT-04/05/06 edits | Calling the port from hold, pay, expiry, cancel and FLT-27 |

Rules agreed with Ali:

- Seats are optional. A booking can have no seats, or seats for some passengers only.
- One seat per adult or child and none for infants, per segment. Each flight has its own map. Ali checks the counts; the map does not know about passengers.
- `seatsAvailable` (and `seatsHeld` / `seatsBooked`) stay the source of truth for capacity. The seat map is a layer on top: it never changes the counters, and they never change it.
- `reserveSeats` gives 409 only for seats held or booked by **another** booking. A booking may already hold some of the seats it lists, for example the old and the new seat during a change.
- `releaseSeats` with a list frees only the listed seats that belong to **this** booking and ignores the rest, so a retry or an outdated list can't free someone else's seat.

### 10.2 Data model

Only taken seats are stored, inside the cabin they belong to. Free seats are worked out from the layout.

```typescript
Cabin {                                     // FLT-04, plus:
  ...
  seatAssignments: [{                       // FLT-28; default []; _id: false
    seat: string                            // label, e.g. "12C", unique within the cabin
    bookingId: ObjectId                     // Ali's FlightBooking document (one leg)
    state: 'held' | 'booked'
    updatedAt: Date
  }]
}
```

The seats are embedded in the cabin for three reasons:

- A cabin's seats are bounded and owned by the cabin, like the cabins themselves (section 2).
- The counters, `totalSeats` and the seats are in **one document**, so every seat change is one atomic `updateOne`, with no transaction. The test database is a standalone MongoMemoryServer, which has no transactions.
- Only taken seats are stored, so a cabin holds at most `seatsHeld + seatsBooked` entries, however large `totalSeats` is.

The layout (rows and letters) is not stored. It is derived from `class` and `totalSeats` each time (10.3), so there is nothing to migrate. A schema validator also rejects a duplicate `seat` within one cabin, as a second safety net; the atomic filter (10.6) is the real guard. Responses build cabins field by field, so `seatAssignments` and booking ids never appear in the flight responses.

### 10.3 Seat labels

`flights/seat-map.ts` holds pure functions: `seatLabels(cabinClass, totalSeats)`, `seatIndex`, `removedLabels` and `buildSeatRows`.

- **Letters per row:** Economy and Premium Economy use `A–F` (6). Business and First use `A–D` (4).
- **Rows start at 1 in each cabin.** A seat is identified by `cabinId` + label, so "1A" in Business and "1A" in Economy are different seats. Aircraft-wide numbering was not used, because adding a cabin (allowed by FLT-04 after bookings exist) would shift every label.
- **Seat _i_** (0-based) is row `floor(i / k) + 1`, letter `letters[i % k]`, where `k` is the letters per row. The last row can be partial: Economy with 100 seats has rows 1–16 full and row 17 `A–D`.
- **Labels are stable.** Raising `totalSeats` adds seats at the end, and lowering it removes seats from the end. An existing label never changes meaning.
- **Format:** uppercase, `^[1-9][0-9]*[A-F]$`, checked against the cabin's layout. "40A" in a 100-seat Economy cabin, or "1E" in Business, is invalid (400).

### 10.4 Flights created before this change

Flights created before this change have no `seatAssignments` field. Nothing is migrated, because:

- the schema default `[]` fills the field when Mongoose reads a document;
- the condition `seatAssignments.seat: { $nin: [...] }` matches a missing field, and `$push` creates it, so the first reservation on an old flight works like any other;
- lean reads use `cabin.seatAssignments ?? []`.

Old bookings simply have no seats.

### 10.5 Endpoint: `GET /api/flights/:id/seats?cabinId=` (FLT-28)

- **Access:** `@Public`, like FLT-17 details, because the map holds no personal data. It is declared in `FlightsController` with the other `:id/...` routes.
- **`cabinId`:** required, and must be an ObjectId (`ParseObjectIdStringPipe`). Otherwise 400.
- **404:** an unknown flight, or a cabin that is not on this flight.
- **Any flight status:** returns 200, with `flightStatus` in the body, the same as FLT-17. A Cancelled flight shows every seat free (10.8).

```json
{
  "flightId": "...", "flightStatus": "Scheduled",
  "cabinId": "...", "cabinClass": "Economy",
  "totalSeats": 100, "letters": ["A","B","C","D","E","F"],
  "rows": [
    { "row": 1, "seats": [ { "seat": "1A", "status": "free" }, { "seat": "1B", "status": "held" } ] }
  ]
}
```

- `status` is `free`, `held` (a Pending Payment booking) or `booked` (paid). `bookingId` is never returned.
- A `free` seat can still be unbookable for a **new** booking when `seatsAvailable` is 0. Passengers without a chosen seat take capacity but no label. The map is for choosing a seat inside a booking that already holds capacity. It is not an availability check.

### 10.6 Port for Member 3: `BOOKING_SEATS`

The token and interface are in `flights/booking-seats.port.ts`. They are bound with `useExisting: FlightSeatsService` and exported by `FlightsModule`, which Ali already imports. All ids are strings, and no method touches the counters. A malformed id gives 400 in all three methods.

**`reserveSeats(flightId, cabinId, seats[], bookingId): Promise<void>`** makes sure this booking has every listed seat.

- **Own seats:** a seat this booking already has is not an error, and its state is kept, so a `booked` seat stays `booked`. Only free seats are added, as `held`.
- **Errors:**
  - 400: an empty list, duplicate labels, a malformed id, or a label outside the cabin's layout.
  - 404: an unknown flight or cabin.
  - 409: the flight is not Scheduled or has departed, or any listed seat is held or booked by **another** booking. The message names those seats. Nothing is added, even if the other seats in the list were free.
- **How it writes:** the service reads the cabin and splits the list into `own` (already this booking's) and `toAdd` (free). Then it runs one `updateOne`.
  - Filter:
    ```
    { _id, status: 'Scheduled', departureTimeUtc: { $gt: now },
      cabins: { $elemMatch: { _id: cabinId, totalSeats: <value read>,
        'seatAssignments.seat': { $nin: toAdd },
        seatAssignments: { $all: own.map(seat => ({ $elemMatch: { seat, bookingId } })) } } } }
    ```
  - Update: `{ $push: { 'cabins.$.seatAssignments': { $each: toAdd as held } } }`.
  - It is all or nothing: one push adds every new seat. The filter matches only if the new seats are still free, the "own" seats are still this booking's, and `totalSeats` is unchanged.
  - With no match, the service reads again and splits again (`WRITE_ATTEMPTS = 2`, as `updateCabin` does). A seat now taken by another booking gives 409. After the last attempt it gives 409 "changed meanwhile".
  - A repeated call that already succeeded finds every seat in `own` and returns without changing anything.
- **Not checked here:** the booking's status, owner and counts. Those are Ali's.

**`confirmSeats(flightId, bookingId): Promise<number>`** turns this booking's `held` seats on this flight into `booked`, in every cabin.

- One `findOneAndUpdate` with `$set: { 'cabins.$[].seatAssignments.$[seat].state': 'booked' }` and `arrayFilters: [{ 'seat.bookingId': id, 'seat.state': 'held' }]`.
- It returns how many seats changed, counted from the document as it was just before that same atomic update. It is idempotent: a booking with no seats, a second call, or an unknown flight returns 0 with no error.

**`releaseSeats(flightId, bookingId, seats?): Promise<void>`** frees this booking's seats on this flight: all of them, or only the listed ones.

- One `$pull` on `cabins.$[].seatAssignments` with `{ bookingId, seat: { $in: seats } }`, or `{ bookingId }` when no list is given.
- Only this booking's seats are freed. A listed seat that is free, or belongs to another booking, is ignored without an error.
- Idempotent, in any flight status. An unknown flight is a no-op, so release flows never fail.

### 10.7 How Member 3 uses it

**Hold** (`createPending`), when seats are sent:
- Member 3 creates the booking id **before** the counter `hold`, so it can be passed to `reserveSeats`.
- Call `reserveSeats` per segment, after the counter `hold`.
- A round trip has one booking per leg, so each leg uses its own `bookingId`.
- If a reserve fails, release the counters and every seat already reserved for that booking. For a round trip this includes the first leg's seats.

**Payment** (`confirmPaid`): after `inventory.confirm`, call `confirmSeats` per segment.

**Expiry, user cancellation, FLT-06 `cancelAllForFlight`, FLT-27 change:** call `releaseSeats(flightId, bookingId)` wherever the counters are released.

**`PATCH /api/flight-bookings/:id/seat`:**
- Reserve the new seat list first; seats the booking already has are fine. Then release the seats no longer used.
- If the reserve fails, nothing has changed and the booking keeps its old seats.
- On a Confirmed booking, call `confirmSeats` straight after the reserve.
- Swapping seats between two passengers of the same booking changes only the passenger mapping. The reserve finds both seats already the booking's.

**Invariant both sides rely on:** a booking's seats on a flight are never more than its held or booked counter seats there.
- So there are always enough free labels for a booking's passengers: free labels = `totalSeats` − assigned ≥ (held + booked) − assigned.
- This holds as long as seats are released whenever counters are.

### 10.8 Flight edits (FLT-04, FLT-05, FLT-06, FLT-30)

- **FLT-04, add a cabin:** the new cabin starts with `seatAssignments: []`. The other cabins' labels don't change, because rows are per cabin.
- **FLT-05, price, time or airport change:** no effect on seats.
- **FLT-05, `totalSeats` raised:** new labels are added at the end.
- **FLT-05, `totalSeats` lowered:** the existing rule (not below booked + held) stays. In addition (team decision):
  - The edit is refused with **409** if any removed label is chosen. The message names the seats: "totalSeats cannot remove seats chosen by passengers: 30A, 30B".
  - The check is in the same atomic `updateCabin` filter: `'seatAssignments.seat': { $nin: removedLabels }` is added inside its existing `$elemMatch`, so a seat reserved at the same moment cannot slip through.
- **FLT-06, cancel:**
  - The `updateOne` that sets Cancelled also sets `cabins.$[].seatAssignments` to `[]`, so the flight and its seats change together.
  - The retry path (flight already Cancelled) needs nothing more.
  - Ali's `releaseSeats` calls inside `cancelAllForFlight` then do nothing, which is safe.
  - `reserveSeats` refuses non-Scheduled flights.
- **FLT-30, Departed:** seats are kept as history, and `reserveSeats` refuses.
- **FLT-29:** unchanged. Its "seats" stay counts.

### 10.9 Concurrency

- **Two users, the same seat:** both requests are one `updateOne` on the same flight document. MongoDB applies them one after the other and checks the filter again for the second, which matches nothing and gets 409. There is never a read followed by an unconditional write (section 2).
- **Partly overlapping requests** (A wants 12A+12B, B wants 12B+12C): one push wins completely, and the other gets 409 with nothing reserved.
- **A seat change racing a release of the same booking:** the filter also requires the "own" seats to still be the booking's. If one was released meanwhile, the reserve reads again and adds it as a free seat, or gets 409 if another booking took it.
- **A stale release:** `releaseSeats` pulls only entries with this `bookingId`. A late release of 12A after 12A went to another booking does nothing.
- **Reserve while a moderator lowers `totalSeats`:** both filters include `totalSeats` as read, so one retries and sees the other's result.
- **Reserve while the flight is cancelled:** the reserve needs Scheduled, and the cancel clears seats. Either order ends with no seats.
- **A release that fails** (Member 3 closes this): if `releaseSeats` fails after a booking becomes Expired or Cancelled, its seats would otherwise stay taken.
  - Member 3 keeps a `seatsReleased` flag on each booking and sets it once `releaseSeats` succeeds.
  - His completion job runs every 5 minutes. It calls `releaseSeats` again for Expired or Cancelled bookings whose flag is still false.
  - `releaseSeats` is idempotent and frees only the booking's own seats, so repeated calls are safe.

### 10.10 Swagger and tests

**Swagger:**
- `GET /api/flights/:id/seats`: `@ApiOperation` naming FLT-28; `@ApiQuery cabinId` (required); `@ApiOkResponse(SeatMapResponseDto)` with the status enum; `ApiErrors(400, 404)`. No 401, since the route is public.
- `PATCH /api/flights/:id/cabins/:cabinId`: its 409 also covers "would remove a seat a passenger has chosen".
- The port is documented here and in `booking-seats.port.ts`.

**Tests** (in `backend`, `npm test` and `npm run test:e2e`):
- `seat-map.spec.ts`: labels per class and a partial last row; label↔index round trip; invalid labels (`0A`, `1E` in Business, `12`, `101A` in a 100-seat cabin); raising `totalSeats` keeps the old labels.
- `schemas/flight.schema.spec.ts`: an empty list on a new cabin; reading a flight without the field; duplicate seat, label format and state validation.
- `flight-seats.service.spec.ts`:
  - Reserve gives `held`, and confirm gives `booked` with the count.
  - Release one seat, then all, and a repeat release.
  - Own seats: state kept, old + new, a repeat call.
  - 409 for another booking's seat with nothing added.
  - 400 and 404 errors; 409 on a Cancelled or departed flight.
  - Release ignores another booking's seat.
  - A flight without the field.
  - Parallel reserves of one seat (exactly one wins), overlapping requests (no partial reserve), different seats at the same time.
  - The counters stay unchanged.
- `flights.service.create.spec.ts` (where the cabin tests are):
  - A new cabin has an empty map.
  - Lowering `totalSeats` over a chosen seat gives 409 and changes nothing; over free seats it works.
  - A seat chosen between the read and the write gives 409.
  - An old cabin can still be lowered.
- `flights.service.cancel.spec.ts`: cancel clears every cabin before `cancelAllForFlight` runs; the counters are left to Member 3; an old flight; the retry path, with no seat choosable afterwards.
- `test/flights-seats.e2e-spec.ts`:
  - A guest gets the map, with its shape and statuses, and no booking ids.
  - 400 for a missing or bad `cabinId` or flight id.
  - 404 for an unknown flight, or a cabin of another flight.
  - A Cancelled flight returns 200.
  - The flight details don't show `seatAssignments`.
- `test/flights-swagger.e2e-spec.ts`: the route's responses, and `cabinId` as a required query parameter.

### 10.11 Needed from Member 3 (Ali)

- 10.6 and 10.7 approved by Ali on 2026-11-20.
- Create the booking id before the counter hold, and pass it to `reserveSeats` (10.7).
- Call the port from `createPending`, `confirmPaid`, `expireHolds`, `cancelPendingWithoutRefund`, `cancelConfirmed`, `cancelAllForFlight`, FLT-27 and the seat PATCH.
- Keep a `seatsReleased` flag on each booking, set when `releaseSeats` succeeds. The completion job (every 5 minutes) retries `releaseSeats` for Expired or Cancelled bookings whose flag is false (10.9).
- Store the passenger↔seat mapping.
- Show seats in the booking views and the e-ticket.

The team decisions above will also go into `docs/api/API-CONTRACTS.md`, after telling the team (it is a shared file).
