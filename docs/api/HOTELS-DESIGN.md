# M1-04 — Member 4: Hotels — Hotel Profile, Rooms, Availability & Policies (Mostafa Ayman)

Branch: `feature/HTL-03-room-management`. Milestone 1, backend only.
Requirements: HTL-01, HTL-03, HTL-04, HTL-05, HTL-06, HTL-08, HTL-09, HTL-10.
Status: **approved** by Member 1 (Mostafa E.) on 2026-11-08, including sections 5 and 9. Member 5 (Mohamed Nazmy) signed off on 2026-11-08 after checking sections 4, 5, 7 and 9 against this file. GPS-51 is closed.

## 1. Scope and ownership

| Area | Requirement IDs |
| --- | --- |
| Hotel profile, photos, ownership | HTL-01 |
| Rooms | HTL-03, HTL-05, HTL-06 |
| Bookable ranges and blocks | HTL-04, HTL-05, HTL-06 |
| Room status grid | HTL-08 |
| Check-in/out times and cancellation tiers | HTL-09, HTL-10 |

Not in this slice:

- **Member 5 (Mohamed):**
  - search (HTL-11, HTL-12), the hotel details page (HTL-02) and free rooms (HTL-15)
  - reservations, holds and the room-night lock collection (HTL-16 to HTL-22)
  - reviews (HTL-23, HTL-24)
  - the refund calculation for HTL-21. It uses the HTL-10 tiers with Kareem's `refundPercent()`.
- **Member 6 (Ahmed):** reference data (cities, countries), image uploads (GEN-08), notifications, the hold-expiry worker.
- **Member 1 (Mostafa E.):** auth, moderator accounts (ACC-13), provider deactivation routes and the `ProviderDirectory` adapter (ACC-15).

## 2. Data model

Cities and countries come from Member 6's reference data and are referenced by their official IDs (`cityId` such as `cairo`, `countryCode` such as `EG`). The hotels module defines only `hotels` and `rooms`. Policies, bookable ranges and blocks are embedded because each is bounded and owned by its parent.

```typescript
Hotel {                                   // HTL-01, HTL-09, HTL-10, ACC-15
  name: string                            // required
  address: string                         // required
  cityId: string                          // required, must exist in Cities.csv
  countryCode: string                     // taken from the city, never entered
  description?: string
  starClass: number                       // integer 1..5
  amenities: string[]                     // free text, no duplicates
  photos: [{ _id, url }]                  // at most 5 (GEN-08); _id is the :photoId
  isActive: boolean                       // default true; false = hidden from search, not bookable
  policy: HotelPolicy                     // embedded
}

HotelPolicy {                             // HTL-09, HTL-10
  checkInTime: string | null              // "HH:mm", 24-hour, hotel local time; null until set
  checkOutTime: string | null
  cancellationTiers: [{
    daysBefore: number                    // integer >= 0, unique in the array
    refundPercent: number                 // 0..100, decimals allowed (same as airline tiers)
  }]                                      // empty = 0% refund (FLT-09 rule)
}

Room {                                    // HTL-03..06
  hotelId: ObjectId                       // @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Hotel' })
  name: string                            // room number/name, unique within the hotel (case-insensitive)
  type: string                            // free text
  beds: number                            // integer >= 1
  maxOccupancy: number                    // integer >= 1
  pricePerNight: number                   // integer > 0, USD cents
  isActive: boolean                       // default true; false = excluded from search (HTL-06)
  availability: [{ _id, startDate, endDate }]   // HTL-04, never overlapping
  blocks:       [{ _id, startDate, endDate }]   // HTL-06
  rangesVersion: number                   // +1 on every change to availability or blocks
}
```

Indexes:

- `rooms { hotelId, name }`, unique, collation `{ locale: 'en', strength: 2 }` (HTL-03)
- `rooms { hotelId, isActive }`
- `hotels { cityId, isActive }` and `hotels { countryCode, isActive }`, for Member 5's search

## 3. Dates and ranges

- Every date is a `YYYY-MM-DD` string. "Today" is `todayInPlatformZone()` (Africa/Cairo), following the team's decision for date-only rules.
- **A range is half-open over nights: `[startDate, endDate)`.** A block from `2026-12-01` to `2026-12-03` covers the nights of the 1st and 2nd. This is the same rule as a stay `[checkIn, checkOut)`. Agreed with Member 5.
- Two ranges overlap when `a.start < b.end && b.start < a.end`. Adjacent ranges do not overlap. Together they cover a stay that crosses from one to the other (Member 5's search).
- `endDate` must be after `startDate` (400). New bookable ranges and new blocks cannot start before today (400).
- **A room with no bookable range is not bookable** (HTL-04). Agreed with Member 5.

## 4. Concurrency: room-night locks (agreed with Member 5)

Member 5 owns a lock collection with one document per room per night and a unique index. A hold writes its reservation and its locks in one transaction. Member 4 uses the same locks, so a block and a hold can never both succeed for the same night.

Methods Member 5 provides through the `RESERVATION_INVENTORY` token in `hotels/hotels.ports.ts`:

- `lockNights(roomId, from, to, owner)`: on a conflict it returns the clashing reservation or block. Locks of an **expired** hold count as free and are released. The hold's status is left to Ahmed's worker, because that worker also cancels the PaymentIntent.
- `unlockNights(owner)`.
- `findOverlapping(roomIds, from, to?)` returns `{ roomId, reservationId, reference | null, status, checkIn, checkOut }` for Confirmed and Completed reservations and **unexpired** Pending Payment holds only. A stay is only Completed once its check-out is before today, so a check from today on never sees it. It returns reservations only, never block or maintenance locks; blocks come from `Room.blocks`. If `to` is left out, there is no end date. A reservation and its locks become visible together.
- `hasEverBeenReserved(roomId)`: true for any status, including Expired and Cancelled.

Here `owner` is a reservation, or `{ kind: 'BLOCK', blockId }`, or `{ kind: 'MAINTENANCE', opId }` for a temporary lock.

How each change stays safe:

| Operation | Steps | Why it is safe |
| --- | --- | --- |
| Hold (Member 5) | Commit the reservation and its locks, **then** check that each room exists, is active and is covered by a bookable range. If a check fails, release the locks and reject. | The checks run after commit, so they see a deactivation or removal that committed earlier. |
| Block (HTL-06) | Generate `blockId` → `lockNights(..., BLOCK)` → push the block to `Room.blocks`. If the push fails, `unlockNights`. | The unique index lets only one of a block and a hold take a night. |
| Unblock | Pull the block from `Room.blocks` → `unlockNights(BLOCK)`. | Releasing only frees nights. |
| Add bookable range (HTL-04) | One `updateOne` that only matches when no existing range overlaps (`$not $elemMatch`) → `$push`. | Atomic on a single document. Adding a range never conflicts with a reservation. |
| Remove bookable range (HTL-05) | `lockNights(..., MAINTENANCE)` on the nights being removed → a compare-and-set update of `availability` → `unlockNights`. | A held or booked night makes the lock fail, which returns 409. |
| Deactivate a room (HTL-06) | Save `isActive: false` → `findOverlapping([room], today)` with no end date → if anything is found, set `isActive: true` back and return 409. | Either the hold's after-commit check sees the deactivation, or `findOverlapping` sees the hold. |
| Delete a room (HTL-06) | Save `isActive: false` → `hasEverBeenReserved` → if true, restore and return 409; otherwise delete the room. | Same reasoning as deactivation. |

Two changes to the same room's ranges at the same moment (for example two overlapping "add range" requests) are kept apart by `rangesVersion`: a change is saved only if the version is still the one it read, otherwise it re-reads the room (up to 3 times) and then returns 409.

The TypeScript shapes are in `backend/src/hotels/hotels.ports.ts`, for Member 5 to implement:

```ts
type LockOwner =
  | { kind: 'RESERVATION'; reservationId: string }
  | { kind: 'BLOCK'; blockId: string }
  | { kind: 'MAINTENANCE'; opId: string };
type LockResult =
  | { ok: true }
  | { ok: false; conflict: { night; owner: LockOwner; reference?: string | null; status?: BookingStatus } };
```

None of Member 4's checks run inside an open transaction. Member 5's transactions need a replica set: Atlas has one, and his tests use `MongoMemoryReplSet`. Member 4's rule tests (`test/hotels.e2e-spec.ts`) use a fake `RESERVATION_INVENTORY`; `test/hotels-integration.e2e-spec.ts` boots the whole `AppModule` on a replica set with Member 5's real service.

The token is bound to Member 5's `ReservationInventoryService` (`useExisting`), with `forwardRef` imports between `HotelsModule` and `HotelBookingsModule`.

## 5. Endpoints (all under /api)

One `HotelsController`, owned by Member 4. "Own" means the service loads the hotel and calls `assertProviderModeratorOrThrow(user, ProviderType.HOTEL, hotelId)`. A room that does not belong to the hotel in the path returns 404. The moderator of a deactivated hotel can still edit it (team decision).

Member 4:

| Method | Path | Access | Req |
| --- | --- | --- | --- |
| POST | /hotels | @Roles(ADMIN) | HTL-01 |
| PATCH | /hotels/:id | HOTEL_MODERATOR, own | HTL-01 |
| POST | /hotels/:id/photos | HOTEL_MODERATOR, own; multipart | HTL-01, GEN-08 |
| DELETE | /hotels/:id/photos/:photoId | HOTEL_MODERATOR, own | HTL-01 |
| PUT | /hotels/:id/policies | HOTEL_MODERATOR, own | HTL-09, HTL-10 |
| GET | /hotels/:id/availability | HOTEL_MODERATOR, own. Query: `from`, `to`, `page` | HTL-08 |
| GET | /hotels/:id/rooms | HOTEL_MODERATOR, own; includes inactive rooms; paginated | HTL-03 |
| POST | /hotels/:id/rooms | HOTEL_MODERATOR, own | HTL-03 |
| GET | /hotels/:id/rooms/:roomId | HOTEL_MODERATOR, own; includes an inactive room | HTL-03 |
| PATCH | /hotels/:id/rooms/:roomId | HOTEL_MODERATOR, own | HTL-05, HTL-06 |
| DELETE | /hotels/:id/rooms/:roomId | HOTEL_MODERATOR, own | HTL-06 |
| POST | /hotels/:id/rooms/:roomId/availability | HOTEL_MODERATOR, own | HTL-04 |
| PATCH | /hotels/:id/rooms/:roomId/availability | HOTEL_MODERATOR, own | HTL-05, HTL-06 |

Member 5's handlers live in the same controller and call his service (agreed 2026-11-08). He exports the DTOs and response classes used in Swagger:

| Method | Path | Access | Req |
| --- | --- | --- | --- |
| GET | /hotels/search | @Public (guests can browse, ACC-10) | HTL-11, HTL-12 |
| GET | /hotels/:id | @OptionalAuth: open to guests; hidden reviews are shown to their author and admins (Member 5, 2026-11-09) | HTL-02 |
| GET | /hotels/:id/rooms/available | @Public | HTL-15 |
| GET | /hotels/:id/reservations | @Roles(HOTEL_MODERATOR); Member 5's service checks the moderator manages this hotel | HTL-22 |
| GET | /hotels/:id/reviews | @OptionalAuth (hidden reviews are shown to their author and admins, GEN-10) | HTL-24 |

Route order: `/hotels/search` is declared before `/hotels/:id`, and `/hotels/:id/rooms/available` before any `/hotels/:id/rooms/:roomId` route.

The photo routes, `GET /hotels/:id/rooms` and `GET /hotels/:id/rooms/:roomId` are not in the specification's table. They are added as the specification allows (section 8).

- Errors use `{ statusCode, message, error, details? }`. Lists use `{ data, page, pageSize: 10, total, totalPages }`.
- Status codes: 400 validation or a broken rule; 401 not logged in; 403 wrong role or not your hotel; 404 hotel, room, photo or block not found; 409 duplicate room name, overlapping range, or a change blocked by reservations; 413 photo over 5 MB; 415 photo not JPG/PNG. No hotel route returns 501: both ports are bound to the owners' services.
- Swagger: every endpoint, DTO, response and important error, using `ApiErrors`. Photo upload uses `@ApiConsumes('multipart/form-data')`.

## 6. DTOs (class-validator, unknown fields rejected)

- `CreateHotelDto`: `name`, `address`, `cityId`, `starClass` (integer 1..5), `description?`, `amenities?` (string[], unique)
- `UpdateHotelDto`: the same fields, all optional (`IsOmittable`, so `null` cannot erase a required field)
- `HotelPolicyInputDto` (PUT, full replace): `checkInTime`, `checkOutTime` (`/^([01]\d|2[0-3]):[0-5]\d$/`), `cancellationTiers[]` of `{ daysBefore: integer >= 0, refundPercent: number 0..100 }`, with no duplicate `daysBefore`
- `CreateRoomDto`: `name`, `type`, `beds` (integer >= 1), `maxOccupancy` (integer >= 1), `pricePerNight` (integer > 0, cents)
- `UpdateRoomDto`: `beds?`, `maxOccupancy?`, `pricePerNight?`, `isActive?`. Name and type are not editable, because HTL-05 lists only beds, occupancy, price and availability.
- `AddAvailabilityDto`: `startDate`, `endDate`
- `UpdateAvailabilityDto`, discriminated by `action`:
  - `{ action: 'removeRange', startDate, endDate }`: removes those nights; it can split a range
  - `{ action: 'block', startDate, endDate }`
  - `{ action: 'unblock', blockId }`
- `RoomStatusQueryDto` (extends `PageQueryDto`): `from`, `to`

## 7. Business rules

- **HTL-01:**
  - An admin creates a hotel. Only that hotel's moderator edits it. Admins do not edit, matching Member 2's FLT-01.
  - `cityId` must exist in the reference data (400), and `countryCode` is set from the city.
  - A hotel can have at most 5 photos. Each must be a JPG or PNG of at most 5 MB, checked by Member 6's upload service: 413 for a file that is too large, 415 for the wrong type, 400 for too many photos.
  - Photos (`HotelPhotosService`): `POST /hotels/:id/photos` takes 1 to 5 files in the `images` field and returns 201 with the hotel. The files are saved first, then added with one conditional update that only matches while the hotel has room for all of them, so two uploads at once can never pass 5; if it does not match, the saved files are deleted and the answer is 400. `DELETE /hotels/:id/photos/:photoId` removes the photo from the hotel first, then deletes the file; if deleting the file fails, the error is logged and the answer is still 204, since only an unused file is left. The photo id is the subdocument `_id`, which Member 5's details already return.
- **HTL-03:** a duplicate room name in the same hotel returns 409. The same name is fine in another hotel.
- **HTL-04:** a new range that overlaps an existing range of the same room returns 409.
- **HTL-05:**
  - Price, beds and occupancy edits apply to new reservations only. Member 5 stores each room's details, including its price per night, on the hold, so existing reservations never depend on `findRooms`.
  - Removing bookable nights that are held by a Confirmed reservation **or an unexpired Pending Payment hold** returns 409. The workbook only says Confirmed; the stricter rule is a team decision, see section 9.
  - Lowering occupancy or beds is allowed even if an existing reservation has more guests, because reservations keep their own data.
- **HTL-06:**
  - Blocking, deactivating or deleting a room returns 409 if it overlaps a Confirmed or unexpired Pending Payment reservation. For deactivation, "overlaps" means any such reservation with nights from today on.
  - Deactivated rooms are excluded from search (Member 5 reads only active rooms).
  - Deletion is allowed only if `hasEverBeenReserved` is false.
  - Unblocking (`action: 'unblock'` with `blockId`) and reactivating (`isActive: true`) are allowed (section 9) and need no reservation check: they only make nights or a room bookable again.
  - A block may cover nights outside the bookable ranges.
  - Two blocks cannot share a night: the second one's locks fail (409).
  - A block is at most 365 nights (400 on `endDate`, before any lock is written). A block writes one lock per night, so this bounds one request; a longer closure uses several blocks. Team decision, audit #13 (2026-12-10); the workbook sets no maximum.
- **HTL-04 and HTL-05 details:**
  - Ranges in `removeRange` cannot start in the past, the same as new ranges and blocks.
  - `removeRange` locks only the nights that were bookable. If none of the nights were bookable, nothing changes (200).
- **HTL-08:** for each room on the page (10 rooms) and each night in `[from, to)`, the status is one of:
  - `Available`
  - `Booked`, with `reference` and `reservationStatus: 'Confirmed'`
  - `Booked`, with `reference` and `reservationStatus: 'Completed'` for a past stay
  - `Booked`, with `reference: null` and `reservationStatus: 'Pending Payment'` for an unexpired hold
  - `Blocked`, with `blockId`
  - `Not bookable`, for a night outside every bookable range

  Each room also returns `isActive`. If a night matches more than one status, the first one in this order wins: Booked, then Blocked, then Not bookable, then Available. `to` must be after `from` (400).
- **HTL-09:** times are shown as entered, with no time-zone conversion. Changing them does not affect existing reservations, because Member 5 stores the policies on the hold.
- **HTL-10:**
  - Thresholds must be unique (400).
  - The refund uses the tier with the highest threshold that is not above the days left before check-in; if no tier applies, the refund is 0%. This is the same rule as FLT-09.
  - Days left = check-in date minus today (Africa/Cairo).
  - Member 5 applies this in HTL-21 by calling Kareem's `refundPercent()` from `flights/flight-policy.ts`, and rounds the amount down to whole cents.

## 8. Contracts with other members

Member 4 provides:

- **Member 1 (ACC-13, ACC-15), due 15 Nov:** `HotelsService.findById(id)`, which returns the hotel including `isActive`, or `null` (also for an invalid id). `HotelsService.setActive(id, isActive)`, which returns `'changed' | 'unchanged' | 'not_found'`. It uses one conditional update (`isActive: { $ne: isActive }`), the same as `AirlinesService.setActive`. Member 1 writes the `ProviderDirectory` adapter.
- **Member 5:**
  - `findById(hotelId)`: profile, photos and amenities for HTL-02
  - `findSearchableHotels({ cityId?, countryCode? })`: active hotels only
  - `findRooms(hotelId)` and `findRoomsForHotels(hotelIds)`: active rooms with `availability[]` and `blocks[]`
  - `getPolicy(hotelId)`: `{ checkInTime, checkOutTime, cancellationTiers }`

Member 4 needs:

- **Member 1:** the decorators, `assertProviderModeratorOrThrow`, and the `ProviderDirectory` adapter wired in `integration.module.ts`.
- **Member 5:** `RESERVATION_INVENTORY` (section 4), the five handlers in section 5, and `forwardRef` imports between `HotelsModule` and his module.
- **Member 6:**
  - an upload service for GEN-08, on `develop` since PR #20. Agreed errors: 413 for a file over 5 MB, 415 for anything that isn't JPG/PNG, 400 when the count is over the limit; Member 4 passes `existingCount`. Member 4 asked for: files kept in memory until the save call, a delete method, several files per call, and a JPG/PNG check based on the file's bytes. Member 4 also re-checks the 5-photo limit with one conditional update and deletes the saved files if it fails.
  - `ReferenceDataService.findCity(cityId)`, returning `{ cityId, name, countryCode }` or `null`. `CITY_LOOKUP` is bound to it with `useExisting`, since the shape matches `CityRef`.

## 9. Team decisions that are not workbook rules

Agreed with Member 5 on 2026-11-08:

- Ranges are `[startDate, endDate)` over nights. Adjacent ranges together cover a stay.
- A room with no bookable range is not bookable.
- Removing bookable nights is also rejected over an unexpired Pending Payment hold.
- Room-night locks are shared by holds, blocks and removals. Expired holds' locks count as free.
- Tiers are `{ daysBefore, refundPercent }`. `refundPercent` is 0..100 and may have decimals. Times are `"HH:mm"`.
- HTL-08 has two extra statuses: `Booked` with `reservationStatus: 'Pending Payment'` and `Not bookable`. Each room in the grid also has an `isActive` flag.
- `HotelsController` is shared; Member 4 owns it.
- Room names are unique per hotel, ignoring case.
- New ranges and blocks cannot start before today.
- `findRooms` and `findRoomsForHotels` return active rooms only.
- Lowering occupancy is allowed despite existing reservations.
- `MAINTENANCE` lock owners and the `RESERVATION_INVENTORY` token.

Approved by Member 1 (Mostafa E.) on 2026-11-08:

- Room `type` and hotel `amenities` are free text. `beds` is an integer >= 1. `starClass` is an integer from 1 to 5. Hotel names need not be unique.
- Unblocking and reactivating a room are allowed.
- Deactivating a room checks reservations from today with no end date.
- Separate photo routes; admins create hotels but do not edit them.
- HTL-08 accepts at most 92 nights per request, documented in Swagger; 400 above that.
- `removeRange` cannot start in the past, the same as new ranges and blocks (section 7).

From the team decisions in `API-CONTRACTS.md` section 7:

- A deactivated hotel's moderator can still edit it ("A deactivated provider's moderator can still edit and cancel").

Agreed between Member 4 and Member 5 on 2026-11-20:

- Completed stays are shown as Booked in the HTL-08 grid (Baraa's issue, agreed with Member 5).

## 10. Open items

None.

Done: Member 5's `findOverlapping` returns Completed stays, so past stays show as Booked in the HTL-08 grid; Member 5's `GET /hotels/search` is declared before every `:id` route; the photo routes use Member 6's `UploadsService` (`test/hotel-photos.e2e-spec.ts`); `CITY_LOOKUP` uses Member 6's `ReferenceDataService` (cities seeded on Atlas by Member 6); `RESERVATION_INVENTORY` uses Member 5's service; the startup e2e test Member 1 asked for is `test/hotels-integration.e2e-spec.ts`; Member 5's `GET /hotels/:id`, `:id/rooms/available`, `:id/reservations` and `:id/reviews` are in `HotelsController`.
