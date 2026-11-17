# Member 1 Traceability: Authentication, Accounts & Administration

Status as of 2026-11-11. **Done** means implemented and tested inside this module. **Partial** means this module's side is done, but the requirement needs another member's module to be complete.

Allocation source: Jira GPS-4. This code was written before team sign-off, which the team gave on 2026-11-07 (GPS-51). A status here reports test results, not a review of the code by the team.

Test files: `backend/test/auth.e2e-spec.ts` (auth), `backend/test/users-admin.e2e-spec.ts` (users-admin), `backend/src/auth/ownership.spec.ts` (ownership), `backend/src/auth/guards/jwt-auth.guard.spec.ts` (guard).

| ID | Acceptance criterion (summary; see workbook for full text) | Implementation | Endpoint(s) | Tests | Status |
|---|---|---|---|---|---|
| ACC-01 | Register with name, unique email, valid password, mandatory consent | `users/users.service.ts`, `auth/dto/auth.dto.ts`, `auth/password.ts` | `POST /api/auth/register` | auth: ACC-01 | Done |
| ACC-04 | Log in; generic failure message; suspended message; role returned | `auth/auth.service.ts` | `POST /api/auth/login`, `GET /api/auth/me` | auth: ACC-04 | Done (frontend chooses the home page from `role`) |
| ACC-05 | Lock for 15 minutes after 5 consecutive failures; success resets | `users/users.service.ts` | `POST /api/auth/login` | auth: ACC-05 | Done |
| ACC-06 | Logout clears cookies and revokes refresh token; 30-minute idle expiry | `auth/sessions/sessions.service.ts`, `auth/guards/jwt-auth.guard.ts` | `POST /api/auth/logout` | auth: ACC-06 | Done |
| ACC-07a | Admin sets temporary password; new password required at next login | `admin/admin.service.ts`, `auth/guards/jwt-auth.guard.ts` | `POST /api/admin/users/:id/reset-password` | users-admin: ACC-07a | Done |
| ACC-08 | Change password with current password and valid new one | `auth/auth.service.ts` | `PATCH /api/auth/change-password` | auth: ACC-08 | Done |
| ACC-09 | Edit name, phone, preferred currency; save only if all valid | `users/users.service.ts`, `users/dto/update-profile.dto.ts` | `PATCH /api/users/me` | users-admin: ACC-09 | Done (currencies from Member 6's reference data) |
| ACC-10 | Send guest to login and return them to the action | Guard returns 401 | All protected routes | auth: ACC-04 | Partial: redirect belongs to the Milestone 2 frontend (proposed; see `docs/api/API-CONTRACTS.md`) |
| ACC-11 | Bookings and private itineraries restricted to owner | `auth/ownership.ts` | `GET /api/users/me` | ownership; users-admin | Partial: Members 3, 5, 7 must call the helper |
| ACC-12 | Deactivate after confirmation; blocked by upcoming Confirmed bookings; content hidden | `users/users.service.ts`, `integration/booking-sources.adapter.ts` | `DELETE /api/users/me` | users-admin: ACC-12, Member 3's flight bookings, Member 5's hotel reservations; `integration/booking-sources.adapter.spec.ts` | Done: upcoming Confirmed flights (Member 3) and Confirmed stays with check-out today or later (Member 5, HTL-20 Upcoming rule) block it; Members 5, 7, 8 hide content and show "Deleted user" |
| ACC-13 | Admin creates moderator linked to one provider; change password at first login | `admin/admin.service.ts` | `POST /api/admin/moderators` | users-admin: ACC-13 | Done (airlines and hotels through `integration/provider-directory.adapter.ts`) |
| ACC-14 | Paginated account list with search and filters | `admin/admin.service.ts` | `GET /api/admin/accounts` | users-admin: ACC-14 | Done |
| ACC-15 | Suspend moderators; deactivate providers; hidden from search; notifications | `admin/admin.service.ts`, `integration/provider-status.service.ts`, `integration/provider-directory.adapter.ts` | `PATCH /api/admin/accounts/:id/suspend`, `/reactivate`, `PATCH /api/admin/providers/:type/:id/deactivate`, `/reactivate` | users-admin: ACC-15 | Partial: needs Members 2, 4 (providers), 2, 3, 5 (search and booking checks), 6 (notifications) |
| ACC-16 | Suspend and reactivate users; bookings stay valid | `admin/admin.service.ts` | `PATCH /api/admin/accounts/:id/suspend`, `/reactivate` | users-admin: ACC-15 and ACC-16 | Done |
| ACC-17 | Read-only list of all bookings with filters | `admin/admin.service.ts`, `integration/booking-sources.adapter.ts` | `GET /api/admin/bookings` | users-admin: ACC-17, Member 3's flight bookings, Member 5's hotel reservations; `integration/booking-sources.adapter.spec.ts` | Done: flight bookings (Member 3) and hotel reservations (Member 5) in one list, latest start first, with user, airline and hotel names |
| ACC-18 | Admins created only by seeding | `scripts/seed-admin.ts`, `users/users.service.ts` | `npm run seed:admin` | users-admin: ACC-18; auth: ACC-01 | Done |
| ACC-19 | Tokens only in httpOnly, Secure, SameSite cookies; current user from `/auth/me` | `auth/cookies.ts`, `auth/auth.controller.ts` | `POST /api/auth/login`, `POST /api/auth/refresh`, `GET /api/auth/me` | auth: ACC-04, ACC-19 | Done |
| GEN-13 | Backend enforces validation and authorization; salted password hashes | `auth/password.ts`, `app.setup.ts`, global guards in `auth/auth.module.ts` | All | auth: GEN-13 | Done for this module |

## Until other modules integrate

Every Member 1 integration point is now bound to the real modules. The ACC-12 check and the ACC-17 list combine Member 3's flight sources and Member 5's hotel sources in `backend/src/integration/booking-sources.adapter.ts`, wired in `integration.module.ts`. No Member 1 route returns 501 any more, so 501 is no longer listed in their Swagger errors. If a source fails, the ACC-12 check fails with that error instead of answering "no bookings", unless another source already found an upcoming booking.
