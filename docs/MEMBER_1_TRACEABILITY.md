# Member 1 Traceability: Authentication, Accounts & Administration

Status as of 2026-11-06. **Done** means implemented and tested inside this module. **Partial** means this module's side is done, but the requirement needs another member's module to be complete.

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
| ACC-09 | Edit name, phone, preferred currency; save only if all valid | `users/users.service.ts`, `users/dto/update-profile.dto.ts` | `PATCH /api/users/me` | users-admin: ACC-09 | Partial: needs Member 6 currency list |
| ACC-10 | Send guest to login and return them to the action | Guard returns 401 | All protected routes | auth: ACC-04 | Partial: redirect belongs to the Milestone 2 frontend (proposed; see `docs/api/API-CONTRACTS.md`) |
| ACC-11 | Bookings and private itineraries restricted to owner | `auth/ownership.ts` | `GET /api/users/me` | ownership; users-admin | Partial: Members 3, 5, 7 must call the helper |
| ACC-12 | Deactivate after confirmation; blocked by upcoming Confirmed bookings; content hidden | `users/users.service.ts` | `DELETE /api/users/me` | users-admin: ACC-12 | Partial: needs Members 3, 5 (booking check), 5, 7, 8 (hide content, "Deleted user") |
| ACC-13 | Admin creates moderator linked to one provider; change password at first login | `admin/admin.service.ts` | `POST /api/admin/moderators` | users-admin: ACC-13 | Partial: airlines and hotels work through `integration/provider-directory.adapter.ts`; creating hotels needs Member 6's city lookup |
| ACC-14 | Paginated account list with search and filters | `admin/admin.service.ts` | `GET /api/admin/accounts` | users-admin: ACC-14 | Done |
| ACC-15 | Suspend moderators; deactivate providers; hidden from search; notifications | `admin/admin.service.ts`, `integration/provider-status.service.ts`, `integration/provider-directory.adapter.ts` | `PATCH /api/admin/accounts/:id/suspend`, `/reactivate`, `PATCH /api/admin/providers/:type/:id/deactivate`, `/reactivate` | users-admin: ACC-15 | Partial: needs Members 2, 4 (providers), 2, 3, 5 (search and booking checks), 6 (notifications) |
| ACC-16 | Suspend and reactivate users; bookings stay valid | `admin/admin.service.ts` | `PATCH /api/admin/accounts/:id/suspend`, `/reactivate` | users-admin: ACC-15 and ACC-16 | Done |
| ACC-17 | Read-only list of all bookings with filters | `admin/admin.service.ts` | `GET /api/admin/bookings` | users-admin: ACC-17 | Partial: needs Members 3, 5 data |
| ACC-18 | Admins created only by seeding | `scripts/seed-admin.ts`, `users/users.service.ts` | `npm run seed:admin` | users-admin: ACC-18; auth: ACC-01 | Done |
| ACC-19 | Tokens only in httpOnly, Secure, SameSite cookies; current user from `/auth/me` | `auth/cookies.ts`, `auth/auth.controller.ts` | `POST /api/auth/login`, `POST /api/auth/refresh`, `GET /api/auth/me` | auth: ACC-04, ACC-19 | Done |
| GEN-13 | Backend enforces validation and authorization; salted password hashes | `auth/password.ts`, `app.setup.ts`, global guards in `auth/auth.module.ts` | All | auth: GEN-13 | Done for this module |

## Until other modules integrate

Anything a decision depends on returns **501** instead of guessing: currency check, booking check, provider lookup and activation, and the admin booking list. Audit and notification events are only written to the server log until Member 6 provides GEN-07 and GEN-01. To integrate, replace the defaults in `backend/src/integration/integration.module.ts`; the interfaces are in `integration.ports.ts`.
