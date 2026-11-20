# Member 4 Traceability: Hotels and Rooms

Status as of 2026-11-20. **Done** means implemented and tested, and merged into `develop`. **Partial** means this module's side is done, but the requirement needs another member's change to be complete.

Allocation source: Jira GPS-<task number>. The design was approved by Member 1 and signed off by Member 5 on 2026-11-08 (GPS-51); team decisions that are not workbook rules are in `docs/api/HOTELS-DESIGN.md` section 9.

The code is in `backend/src/hotels`; paths below are relative to it. Member 5's routes in `HotelsController` (HTL-02, HTL-11, HTL-12, HTL-15, HTL-22, HTL-24) are his requirements and are not listed here.

Test files (the short name before each is used in the table):

- e2e, in `backend/test/`: `hotels.e2e-spec.ts` (hotels, with fake city lookup and reservation inventory), `hotels-integration.e2e-spec.ts` (integration, the whole app with Member 5's and Member 6's real services), `hotel-photos.e2e-spec.ts` (photos, real files in a temporary folder).
- unit, in `backend/src/hotels/`: `hotels.service.spec.ts` (service), `hotel-photos.service.spec.ts` (photo-service), `hotel-reads.spec.ts` (reads), `room-status.spec.ts` (room-status), `date-ranges.spec.ts` (date-ranges), `schemas/room.schema.spec.ts` (room-schema).

| ID | Requirement (summary; see workbook for full text) | Implementation | Endpoint(s) | Tests | Status |
|---|---|---|---|---|---|
| HTL-01 | Admin creates a hotel profile; its moderator edits name, address, city and country, description, photos, star class, amenities | `hotels.service.ts`, `hotel-photos.service.ts`, `dto/hotel.dto.ts`, `schemas/hotel.schema.ts` | `POST /api/hotels`, `PATCH /api/hotels/:id`, `POST /api/hotels/:id/photos`, `DELETE /api/hotels/:id/photos/:photoId` | hotels: POST, PATCH (HTL-01); integration: hotel cities; photos; service; photo-service | Done (the city must be in Member 6's GEN-12 data and the country is taken from it; at most 5 JPG/PNG photos of 5 MB through Member 6's GEN-08 upload service; admins create but do not edit) |
| HTL-03 | Add a room with a name unique in the hotel, type, beds, maximum occupancy >= 1 and price per night > 0 | `rooms.service.ts`, `dto/room.dto.ts`, `schemas/room.schema.ts` | `POST /api/hotels/:id/rooms`, `GET /api/hotels/:id/rooms` | hotels: Rooms (HTL-03, HTL-05); room-schema | Done (duplicate name in the same hotel, ignoring case, is 409; price in USD cents, at least 1) |
| HTL-04 | Define non-overlapping bookable date ranges for a room | `room-inventory.service.ts`, `date-ranges.ts`, `dto/availability.dto.ts` | `POST /api/hotels/:id/rooms/:roomId/availability` | hotels: POST …/availability (HTL-04); date-ranges | Done (ranges are `[startDate, endDate)` over nights; an overlap is 409; adjacent ranges are allowed) |
| HTL-05 | Edit beds, occupancy, price and availability; price changes do not affect existing reservations; availability cannot be removed for dates with Confirmed reservations | `rooms.service.ts`, `room-inventory.service.ts` | `PATCH /api/hotels/:id/rooms/:roomId`, `PATCH /api/hotels/:id/rooms/:roomId/availability` (action `removeRange`) | hotels: PATCH …/rooms/:roomId, removeRange (HTL-05) | Done (Member 5's reservation keeps its own copy of the price; removing nights held by a Confirmed reservation, or by an unexpired Pending Payment hold (team decision), is 409, using Member 5's room-night locks) |
| HTL-06 | Block date ranges, deactivate or delete a room; refused over Confirmed or Pending Payment reservations; deactivated rooms excluded from search; delete only if never reserved | `room-inventory.service.ts`, `rooms.service.ts` (`findRoomsForHotels`) | `PATCH …/availability` (actions `block`, `unblock`), `PATCH /api/hotels/:id/rooms/:roomId` with `isActive: false`, `DELETE /api/hotels/:id/rooms/:roomId` | hotels: block, deactivation, DELETE (HTL-06); integration: real hold refuses block, deactivate and delete | Done (blocks take Member 5's room-night locks, so a block and a hold can never share a night; deactivation checks reservations from today on; search reads only active rooms; deletion uses Member 5's `hasEverBeenReserved`, any status) |
| HTL-08 | View each room's status for a date range as Available, Booked (with reference) or Blocked | `room-status.ts`, `room-inventory.service.ts` (`statusGrid`) | `GET /api/hotels/:id/availability?from=&to=` | hotels: GET …/availability (HTL-08); integration: hold shown as Booked; room-status | Partial: Confirmed stays and unexpired holds are shown as Booked (a hold with no reference, team decision), plus Not bookable outside every range. Stays that are already Completed show as Available (or Not bookable) until Member 5 adds Completed to `findOverlapping` (Baraa's report, agreed 2026-11-20) |
| HTL-09 | Set check-in and check-out times, shown on the hotel page and the booking summary | `hotels.service.ts` (`setPolicy`), `dto/hotel.dto.ts` | `PUT /api/hotels/:id/policies` | hotels: PUT …/policies (HTL-09, HTL-10); service | Done (`HH:mm`; Member 5 shows them on `GET /api/hotels/:id` and copies them onto each reservation) |
| HTL-10 | Cancellation tiers with a unique whole-day threshold >= 0 and a refund of 0 to 100%, applied with the FLT-09 rule | `hotels.service.ts` (`setPolicy`), `dto/hotel.dto.ts` | `PUT /api/hotels/:id/policies` | hotels: PUT …/policies (HTL-09, HTL-10) | Done (a repeated threshold is 400; Member 5 applies the tiers at cancellation with Member 2's FLT-09 `refundPercent()`; existing reservations keep the tiers they were made under) |

## Integration

Both ports in `hotels.ports.ts` are bound to the owners' services, so no hotel route returns 501:

- `CITY_LOOKUP`: Member 6's `ReferenceDataService.findCity` (`useExisting`; the cities are seeded on Atlas by Member 6).
- `RESERVATION_INVENTORY`: Member 5's `ReservationInventoryService` (room-night locks, overlapping reservations, `hasEverBeenReserved`). `HotelsModule` and Member 5's module import each other through `forwardRef`; the integration e2e test starts the whole app to check this.

Photos use Member 6's `UploadsService`, imported through `UploadsModule` so that Member 5's specs, which use a fake `IntegrationModule`, can still build `HotelsModule`. Member 1 reads hotels through `HotelsService` for moderators (ACC-13) and deactivation (ACC-15).
