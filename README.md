# GIU Travel Planning and Booking Platform

**Software Project I, Winter 2026. Milestone 2: Frontend and Final Integration.**

A full-stack travel platform: search and book flights and hotels, pay with Stripe, plan day-by-day itineraries with a budget, and share trips on a travel blog. Airline and hotel moderators manage their own provider, and an administrator manages accounts, providers and content.

| Part | Technology | Folder | Runs on |
|---|---|---|---|
| Backend (Milestone 1) | NestJS 11, MongoDB Atlas with Mongoose, Swagger | [`backend/`](backend/) | `http://localhost:3000` (API under `/api`, Swagger at `/api/docs`) |
| Frontend (Milestone 2) | Next.js 15 (App Router, TypeScript), Tailwind CSS v4, shadcn/ui | [`frontend/`](frontend/) | `http://localhost:3001` |

The browser only talks to the Next.js server, which forwards `/api/*` and `/uploads/*` to the backend. The login cookies stay on one origin and are `httpOnly`; no token is ever stored in JavaScript.

**Live deployment:** the frontend runs on Vercel at <https://giu-travel.vercel.app> and the backend on Railway (Swagger at <https://backend-production-06fcad1a.up.railway.app/api/docs>), both using the shared MongoDB Atlas database.

## Run the whole application

You need Node.js 20 or later (tested with Node.js 24), npm, Git, and a MongoDB Atlas database. A Stripe test account is needed only to take real test payments.

**1. Backend**

```bash
cd backend
npm install
cp .env.example .env      # then fill in your own values (see Environment variables)
npm run seed:reference    # official countries, currencies, cities, airports and attractions; safe to run again
npm run seed:admin        # the administrator from ADMIN_* in .env; safe to run again
npm run start:dev         # API on http://localhost:3000, Swagger on http://localhost:3000/api/docs
```

**2. Frontend**, in a second terminal:

```bash
cd frontend
npm install
cp .env.example .env.local   # BACKEND_URL and the Stripe publishable key
npm run dev                  # http://localhost:3001
```

Open `http://localhost:3001`. The backend's `CLIENT_ORIGIN` must be `http://localhost:3001` (the default in `.env.example`); the links in emails point there.

For a production build of the frontend: `npm run build`, then `npm run start` (also on port 3001).

### Accounts for a demo

- **Administrator:** the one created by `npm run seed:admin` (`ADMIN_EMAIL` and `ADMIN_PASSWORD` in `backend/.env`). Admins can only be created this way (ACC-18).
- **Traveller:** register at `/register`. Open the verification link before booking (ACC-02): without `SMTP_HOST` the email is printed in the backend's terminal.
- **Airline or hotel moderator:** as the admin, create the airline (`/admin/airlines/new`) or hotel (`/admin/hotels/new`), then the moderator at `/admin/moderators/new`. The moderator logs in with the temporary password and must change it first (ACC-13).

### Taking a test payment

Set `STRIPE_SECRET_KEY` (backend) and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (frontend) to your Stripe **test** keys, and run `stripe listen` as in [Testing Stripe payments locally](#testing-stripe-payments-locally) so the booking is confirmed by the webhook. Pay with Stripe's test card `4242 4242 4242 4242`, any future date and any CVC.

## What the frontend contains

Every page has loading, error and empty states, shows the API's field errors next to the inputs, and asks for confirmation before a delete or cancel. Route protection in the frontend only shapes the interface: the backend validates and authorizes every request.

| Area | Main pages | Owner |
|---|---|---|
| Accounts and admin | `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`, `/account/profile`, `/account/password`, `/admin` (accounts, moderators, providers, bookings, analytics) | Member 1 |
| Flights and airlines | `/flights`, `/flights/[id]`, `/airline` (profile, policies, flights, cabins), `/admin/airlines/new` | Member 2 |
| Flight bookings | `/flights/[id]/book`, `/account/bookings`, `/airline/flights/[id]/bookings` | Member 3 |
| Hotel management and favourites | `/hotel-manage` (profile, rooms, availability, policies), `/admin/hotels/new`, `/account/favourites` | Member 4 |
| Hotel reservations and reviews | `/hotels`, `/hotels/[id]`, `/hotels/[id]/reserve`, `/account/reservations`, `/hotel-manage/reservations`, `/hotel-manage/reviews` | Member 5 |
| Payments, notifications, audit log | `/pay/[type]/[id]`, `/account/notifications`, `/admin/audit-log` | Member 6 |
| Itineraries | `/itineraries`, `/itineraries/[id]`, `/account/itineraries`, `/account/itineraries/[id]` | Member 7 |
| Blog and moderation | `/blog`, `/blog/[id]`, `/blog/new`, `/account/posts`, `/authors/[id]`, `/admin/reports`, `/admin/content` | Member 8 |

How the frontend calls the API, protects pages and chooses each page's rendering (static, ISR, dynamic SSR or Client Components, specification section 9) is in [`frontend/README.md`](frontend/README.md). The agreed API contracts, team decisions and known limitations are in [`docs/api/API-CONTRACTS.md`](docs/api/API-CONTRACTS.md).

## Source of truth

The official files are in [`docs/`](docs/):

- `Official_Requirements.xlsx`: each requirement's behaviour and acceptance criteria (Mandatory and Bonus sheets). It is the authority for individual requirements.
- `Official_Project_Specification.pdf` (revision received 2026-11-04): architecture, milestone scope, endpoint mappings and project-wide rules.

Both take precedence over this README and the API contract. `docs/DESIGN.md` is the frontend design guide.

## Environment variables

**Backend** ([`backend/.env.example`](backend/.env.example)): `MONGODB_URI`, `SESSION_SECRET`, `CLIENT_ORIGIN`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `FXRATES_API_KEY`, the `SMTP_*` email settings, `UPLOAD_DIR`, and `ADMIN_*` for the admin seed.

**Frontend** ([`frontend/.env.example`](frontend/.env.example)): `BACKEND_URL` and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (the publishable key is safe to expose; the secret key stays in the backend).

Never commit `.env`, `.env.local`, database credentials, Stripe secrets, API keys or other secrets.

`FXRATES_API_KEY` is optional. It is the key for [FXRatesAPI](https://fxratesapi.com), which converts itinerary budget totals to one currency (ITN-18). Without it, or with the `replace_me` placeholder, the API is called without a key, which it allows. The key is only read by the backend.

`BREVO_API_KEY` is optional. When set, the backend sends emails through Brevo's API instead of SMTP (needed on hosts that block SMTP, such as Railway's Hobby plan); `MAIL_FROM` must be a verified Brevo sender.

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

## Tests and checks

```bash
cd backend
npm test              # unit tests
npm run test:e2e      # API tests on an in-memory MongoDB (no Atlas needed)
npm run lint && npm run typecheck

cd ../frontend
npm run typecheck && npm run lint && npm run build
```

Auth cookies are always `Secure`, so call the API from a browser on `localhost` or over HTTPS; tools that refuse `Secure` cookies over plain HTTP will not stay logged in.

### Emails in development (ACC-02, ACC-07, GEN-01-B)

Registration emails a verification link, `/forgot-password` emails a reset link that works once for 30 minutes, and creating a moderator emails an invitation. The links point to `CLIENT_ORIGIN` (`/verify-email?token=…`, `/reset-password?token=…`), which opens the frontend page.

To see the emails in development, either leave `SMTP_HOST` empty (each email is printed in the backend's terminal), or run a test inbox such as [Mailpit](https://mailpit.axllent.org) (`docker run -p 8025:8025 -p 1025:1025 axllent/mailpit`), set `SMTP_HOST=localhost` and `SMTP_PORT=1025`, and open `http://localhost:8025`.

## Payments and shared services (Member 6)

| Module (`backend/src/`) | Requirements | What it does |
|---|---|---|
| `payments/` | PAY-01, PAY-02, PAY-04, GEN-11 | Policy acceptance, Stripe payments, retry, signed webhook, hold-expiry job (every minute) |
| `refunds/` | PAY-03 | Stripe refunds for cancelled bookings and late payments |
| `notifications/` | GEN-01 | In-app notifications and unread count |
| `audit-log/` | GEN-07 | Admin action log at `GET /api/admin/audit-logs` |
| `reference-data/` | GEN-12 | Official CSV data and `npm run seed:reference` |
| `uploads/` | GEN-08 | JPG/PNG images, 5 MB each, served at `/uploads` |
| `common/`, `integration/` | GEN-05 and shared | Pagination, error docs, currency (EGP, integer cents), ports between modules |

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
4. Through the API only (Swagger): accept the policies, then `POST /api/payments`. The PaymentIntent id is the part of `clientSecret` before `_secret_`. Pay it from the CLI with a test card:

   ```bash
   stripe payment_intents confirm <pi_id> --payment-method pm_card_visa              # succeeds; the booking becomes Confirmed
   stripe payment_intents confirm <pi_id> --payment-method pm_card_chargeDeclined    # fails; retry with POST /api/payments/:id/retry
   ```

## Team workflow

- `main`: stable milestone releases. Nothing is developed on it directly.
- `develop`: the integration branch.
- Short-lived branches from the latest `develop`, named after the Jira task and requirement ID (for example `feature/ACC-01-user-registration`, `fix/GEN-09-itinerary-report`), merged into `develop` through reviewed pull requests. Commit messages name the requirement IDs.
- At each milestone, `develop` is merged into `main` once it is tested.

Planning and ownership are in Jira (project GPS; Milestone 2 epic GPS-52). Every prompt that materially contributed to the code is recorded in [`AI_PROMPTS.txt`](AI_PROMPTS.txt). [`AGENTS.md`](AGENTS.md) holds the rules every team member's AI tool follows.

Two commit authors in the history are not a member's name: `16001538` is Member 6 (Ahmed), whose author name was not set (5 commits on 2026-11-07: notifications, integration ports, reference data and shared setup), and `YOUR NAME` is the two initial project-setup commits (`b1110a9`, `56ed0ce`), made before the author name was configured. The history was not rewritten.

## Project layout

```text
backend/                 NestJS API
  src/                   One folder per module (auth, users, admin, flights, hotels, payments, itineraries, blog, ...)
  test/                  End-to-end API tests
  .env.example           Backend environment template
frontend/                Next.js application
  app/                   Pages (App Router), one folder per route
  components/            Components per module, plus shared/ and ui/ (shadcn)
  lib/                   API helpers (lib/api), auth helpers (lib/auth) and module helpers
  middleware.ts          Session refresh and the current path for protected pages
  .env.example           Frontend environment template
docs/                    Official specification and requirements, design guide, traceability
  api/API-CONTRACTS.md   Agreed contracts between modules
AI_PROMPTS.txt           AI prompt log
```
