# Shared API and Integration Contracts

**Status: Draft for team agreement.** These are integration decisions to confirm together, not additional course requirements. The official project specification and requirements workbook remain authoritative.

## 1. API conventions

- Base path: `/api`
- Resource names: plural nouns; use consistent kebab-case paths.
- JSON request and response bodies unless an endpoint explicitly handles file upload.
- Document every endpoint in Swagger/OpenAPI.
- Use DTOs and server-side validation; reject unknown fields.
- Agree on pagination, filtering and sorting parameters before modules implement list endpoints.

## 2. Error response proposal

Agree on one shared format. Proposed shape:

```json
{
  "statusCode": 400,
  "message": "Validation failed",
  "error": "Bad Request",
  "details": []
}
```

Do not return stack traces or secrets to clients.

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

### Proposed by Member 1 (2026-11-06), not yet agreed

Nothing below is agreed until the team closes Jira GPS-51. Target dates come from GPS-12 where it sets one; "With GPS-51" means it has no date of its own.

| Decision | Decision owner | Must agree | Target |
|---|---|---|---|
| Shared error shape: `statusCode`, `message`, `error`, and `details: [{ field, messages }]` on validation failures. | Member 1 (Mostafa Elsheehy) | Member 6 (Ahmed) | 07 Nov (GPS-12) |
| Add `POST /api/auth/refresh`. ACC-19 requires a refresh token, but the specification's endpoint table has no route that uses it. | Member 1 | All members | With GPS-51 |
| ACC-10: the backend returns 401; the redirect back to the action belongs to the Milestone 2 frontend. | Member 1 | All members | With GPS-51 |
| ACC-04: login returns the `role`; the frontend chooses the role's home page. | Member 1 | All members | With GPS-51 |
| ACC-07a: the admin supplies the temporary password, as in ACC-13, and it must follow the password rules. | Member 1 | All members | With GPS-51 |
| Admins cannot be suspended or reset through admin endpoints. Self-deactivated accounts cannot be reactivated by an admin. | Member 1 | All members | With GPS-51 |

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

**Content visibility (ACC-12, ACC-16).** For `DEACTIVATED` authors:

| Owner | Must do |
|---|---|
| Member 5 (Mohamed Nazmy) | Show their reviews as "Deleted user" |
| Member 7 (Baraa Tantawy) | Hide their public itineraries |
| Member 8 (Ali Sherif) | Hide their posts; show their comments as "Deleted user" |

`SUSPENDED` authors' content stays visible unless hidden through GEN-10.

**Provider-active contract (ACC-15).** Members 2 (Kareem Hany) and 4 (Mostafa Ayman) own the active flag on airlines and hotels. Member 2 and Member 5 hide inactive providers from search, and Members 3 (Ali Issa) and 5 refuse new bookings for them. Existing Confirmed bookings stay valid.

**What Member 1 needs from others** is defined in `backend/src/integration/integration.ports.ts`. Agreement target for all of these: with GPS-51.

| Owner | Interface | Used by |
|---|---|---|
| Members 2, 4 | `ProviderDirectory`: `exists`, `setActive` | ACC-13, ACC-15 |
| Members 3, 5 | `BookingActivity`: `hasUpcomingConfirmedBookings` | ACC-12 |
| Members 3, 5 | `AdminBookingsSource`: `list` | ACC-17 |
| Member 6 | `CurrencyCatalog`: `isSupported` | ACC-09 |
| Member 6 | `Notifications`: `publish`; `AuditLog`: `record` | ACC-15, ACC-16, GEN-01, GEN-07 |

**Admin routes owned elsewhere (Jira GPS-11):** Member 8 owns `/api/admin/reports` and `/api/admin/content`; Member 6 owns `/api/admin/audit-logs`.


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
