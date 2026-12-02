# GIU Travel Planning and Booking Platform

**Software Project I — Winter 2026 | Milestone 1: Backend & API**

This repository is the shared team repository for the GIU Travel Planning and Booking Platform. Milestone 1 delivered the NestJS backend and API. Milestone 2 adds the Next.js frontend in `frontend/` (setup, route map and owners in [frontend/README.md](frontend/README.md); plan in Jira epic GPS-52).

## Source of truth

Before implementing a requirement, consult the official files in [`docs/`](docs/):
- `Official_Project_Specification.pdf` (updated highlighted revision, received 2026-11-04)
- `Official_Requirements.xlsx` (Mandatory and Bonus sheets)

The updated project specification supplied on 2026-11-04 replaces the earlier project-description PDF. The official requirements workbook remains the authority for individual requirement descriptions and acceptance criteria. The updated specification controls architecture, milestone scope, endpoint mappings, and project-wide rules. The official specification and requirements workbook take precedence over this README and any proposed API contract. Do not implement Bonus requirements as mandatory work. UI-only requirements GEN-14 through GEN-17 are tracked for the frontend milestone.

## Milestone 1 deliverables

- NestJS backend
- MongoDB Atlas integration using Mongoose
- REST API endpoints and business logic
- Request validation and consistent error handling
- Authentication and authorization where required
- Swagger/OpenAPI documentation
- README setup instructions
- Updated `AI_PROMPTS.txt`
- Git history demonstrating individual team contributions

Two commit authors in the history are not a member's name: `16001538` is Member 6 (Ahmed), whose author name was not set (5 commits on 2026-11-07: notifications, integration ports, reference data and shared setup), and `YOUR NAME` is the two initial project-setup commits (`b1110a9`, `56ed0ce`), made before the author name was configured. The history was not rewritten.

## Prerequisites

- Node.js LTS compatible with the NestJS version selected by the team
- npm
- MongoDB Atlas account and database
- Git

## Backend setup

```bash
cd backend
npm install
cp .env.example .env
# Edit .env with your own local development values.
npm run start:dev
```

Then load the reference data and the first admin (see [Admin account and testing](#admin-account-and-testing)) and open Swagger at `http://localhost:3000/api/docs`. All Milestone 1 modules are implemented and connected; the agreed contracts, team decisions and known limitations are in [`docs/api/API-CONTRACTS.md`](docs/api/API-CONTRACTS.md).

## Environment variables

See [`backend/.env.example`](backend/.env.example). Never commit `.env`, database credentials, Stripe secrets, API keys, or other secrets.

`FXRATES_API_KEY` is optional. It is the key for [FXRatesAPI](https://fxratesapi.com), which converts itinerary budget totals to one currency (ITN-18). Without it, or with the `replace_me` placeholder, the API is called without a key, which it allows. The key is only read by the backend and is never sent to the frontend.

### If MongoDB fails with `querySrv ECONNREFUSED`

Node.js could not look up the `mongodb+srv://` address. This can happen when Node sees a local DNS server such as `127.0.0.1`, even though other programs reach Atlas normally. To fix it, use the standard connection string in `MONGODB_URI`:

1. Find your cluster's three server names and its replica set name:

   ```bash
   nslookup -type=SRV _mongodb._tcp.<cluster-address>
   nslookup -type=TXT <cluster-address>
   ```

2. Replace `MONGODB_URI` in your local `.env` with this form, using your own values:

   ```text
   mongodb://<user>:<password>@<server-1>:27017,<server-2>:27017,<server-3>:27017/<database-name>?authSource=admin&replicaSet=<replica-set>&tls=true&retryWrites=true&w=majority
   ```

`<cluster-address>` is the part after `@` in the Atlas link, such as `cluster0.abc12.mongodb.net`. If the servers change, look them up again.

## Admin account and testing

```bash
cd backend
npm run seed:admin    # creates the admin from ADMIN_* in .env; safe to run again
npm run seed:reference # loads the official countries, currencies, cities, airports and attractions; safe to run again
npm test              # unit tests
npm run test:e2e      # API tests on an in-memory MongoDB (no Atlas needed)
```

Swagger UI is at `http://localhost:3000/api/docs`. Auth cookies are always `Secure`, so call the API from a browser on `localhost` or over HTTPS; tools that refuse `Secure` cookies over plain HTTP will not stay logged in.

Other modules should follow the authentication contract in [`docs/api/API-CONTRACTS.md`](docs/api/API-CONTRACTS.md).

### Email verification and password reset (bonus ACC-02, ACC-07)

A new user gets a verification link by email and cannot book flights or hotels until it is opened. `POST /api/auth/forgot-password` emails a reset link that works once for 30 minutes. The links point to `CLIENT_ORIGIN` (`/verify-email?token=…`, `/reset-password?token=…`); until the frontend exists, copy the token from the email into `POST /api/auth/verify-email` or `POST /api/auth/reset-password` in Swagger.

To see the emails in development, either leave `SMTP_HOST` empty (each email is printed in the server log), or run a test inbox such as [Mailpit](https://mailpit.axllent.org) (`docker run -p 8025:8025 -p 1025:1025 axllent/mailpit`), set `SMTP_HOST=localhost` and `SMTP_PORT=1025`, and open `http://localhost:8025`.

## Payments and shared services (Member 6)

| Module (`backend/src/`) | Requirements | What it does |
|---|---|---|
| `payments/` | PAY-01, PAY-02, PAY-04, GEN-11 | Policy acceptance, Stripe payments, retry, signed webhook, hold-expiry job (every minute) |
| `refunds/` | PAY-03 | Stripe refunds for cancelled bookings and late payments |
| `notifications/` | GEN-01 | In-app notifications and unread count |
| `audit-log/` | GEN-07 | Admin action log at `GET /api/admin/audit-logs` |
| `reference-data/` | GEN-12 | Official CSV data and `npm run seed:reference` |
| `uploads/` | GEN-08 | JPG/PNG images, 5 MB each, served at `/uploads` |
| `common/`, `integration/` | GEN-05 and shared | Pagination, error docs, currency (USD, integer cents), ports between modules |

The endpoints, payment flow and how other modules use these services are in the Member 6 section of [`docs/api/API-CONTRACTS.md`](docs/api/API-CONTRACTS.md).

Environment variables used: `STRIPE_SECRET_KEY` (test mode `sk_test_...`), `STRIPE_WEBHOOK_SECRET` and `UPLOAD_DIR`. Uploaded images go in `backend/uploads/` by default, which git ignores.

### Testing Stripe payments locally

Payments use Stripe test mode only. The automated tests use a fake Stripe, so they need no keys.

1. Install the [Stripe CLI](https://docs.stripe.com/stripe-cli) and run `stripe login`.
2. Forward webhooks to the running API. Recent Stripe CLI versions need the event list, and `--api-key` makes sure the CLI listens on the same Stripe account as your `STRIPE_SECRET_KEY`:

   ```bash
   stripe listen --api-key <your sk_test_ key> \
     --events payment_intent.succeeded,payment_intent.payment_failed,payment_intent.canceled,refund.created,refund.updated,refund.failed,charge.refund.updated \
     --forward-to localhost:3000/api/payments/webhook
   ```

   It prints a `whsec_...` signing secret. Put it in `STRIPE_WEBHOOK_SECRET` in your `.env` and restart the API. The secret changes if you log in to a different Stripe account, so copy it again after `stripe login`.
3. Check that signatures are verified by creating and paying a test PaymentIntent (`stripe trigger` may fail on newer Stripe API versions):

   ```bash
   stripe payment_intents create --api-key <your sk_test_ key> --amount 1000 --currency usd \
     --payment-method pm_card_visa --confirm true \
     -d "automatic_payment_methods[enabled]=true" -d "automatic_payment_methods[allow_redirects]=never"
   ```

   The `stripe listen` window should show `[200]` for each event (the API ignores PaymentIntents it did not create). `[400]` means `STRIPE_WEBHOOK_SECRET` does not match the secret `stripe listen` printed.
4. Full flow, once a booking module is connected: accept the policies, then `POST /api/payments`. The PaymentIntent id is the part of `clientSecret` before `_secret_`. Without a frontend, pay it with a test card:

   ```bash
   stripe payment_intents confirm <pi_id> --payment-method pm_card_visa              # succeeds; the booking becomes Confirmed
   stripe payment_intents confirm <pi_id> --payment-method pm_card_chargeDeclined    # fails; retry with POST /api/payments/:id/retry
   ```

## Team workflow

Recommended branches:
- `main`: stable integration/release branch
- `develop`: shared integration branch
- `feature/ACC-01-user-registration`
- `feature/FLT-03-flight-creation`
- `feature/FLT-22-seat-hold`
- `feature/HTL-03-room-management`
- `feature/HTL-18-multi-room-hold`
- `feature/PAY-01-stripe-payments`
- `feature/ITN-05-itinerary-days`
- `feature/BLG-01-create-post`

Each member should commit to their feature branch and open a pull request into `develop`. Protect `main`; do not push unfinished work directly to it. Agree on branch protection and review rules as a team.

## Project layout

```text
backend/       NestJS API
  src/         Application source
  test/        Tests
  .env.example Environment variable template
docs/          Official course specification and requirements
AI_PROMPTS.txt Shared instructions for AI-assisted work
docs/api/API-CONTRACTS.md Shared integration contracts
```

Feature modules should be added under `backend/src/` as the team agrees on the module structure. Avoid creating duplicate implementations of shared concerns such as authentication, notifications, validation, logging, and error handling.

## Definition of done (per requirement)

- The exact requirement ID is identified and assigned to one primary owner.
- Implementation follows the official acceptance criteria.
- DTO validation and authorization are implemented where applicable.
- Positive, negative, and boundary cases are tested.
- Swagger documentation is updated.
- No secrets or unrelated/bonus scope are committed.
- The owner provides a short handoff note and opens a reviewed pull request.
