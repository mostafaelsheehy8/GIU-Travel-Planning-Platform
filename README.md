# GIU Travel Planning and Booking Platform

**Software Project I — Winter 2026 | Milestone 1: Backend & API**

This repository is the shared team repository for the GIU Travel Planning and Booking Platform. Milestone 1 is focused on the backend and API; frontend implementation is outside this milestone unless the official course staff updates the scope.

## Source of truth

Before implementing a requirement, consult the official files in [`docs/`](docs/):
- `Official_Project_Specification.pdf` (updated highlighted revision, received 2026-11-04)
- `Official_Requirements.xlsx` (Mandatory and Bonus sheets)
- `8_Member_Handbook.docx` (team allocation and implementation guidance)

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

The initial scaffold is intentionally minimal. Review `docs/SPECIFICATION_CHANGELOG.md` before implementing modules; it records important changes in the updated project description. The team should agree on module boundaries, shared DTO conventions, authentication strategy, error format, and API contracts before parallel implementation.

## Environment variables

See [`backend/.env.example`](backend/.env.example). Never commit `.env`, database credentials, Stripe secrets, API keys, or other secrets.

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
npm test              # unit tests
npm run test:e2e      # API tests on an in-memory MongoDB (no Atlas needed)
```

Swagger UI is at `http://localhost:3000/api/docs`. Auth cookies are always `Secure`, so call the API from a browser on `localhost` or over HTTPS; tools that refuse `Secure` cookies over plain HTTP will not stay logged in.

Other modules should follow the authentication contract in [`docs/api/API-CONTRACTS.md`](docs/api/API-CONTRACTS.md).

## Team workflow

Recommended branches:
- `main`: stable integration/release branch
- `develop`: shared integration branch
- `feature/member-1-auth`
- `feature/member-2-flights`
- `feature/member-3-flight-bookings`
- `feature/member-4-hotels`
- `feature/member-5-hotel-bookings`
- `feature/member-6-payments`
- `feature/member-7-itineraries`
- `feature/member-8-blog`

Each member should commit to their feature branch and open a pull request into `develop`. Protect `main`; do not push unfinished work directly to it. Agree on branch protection and review rules as a team.

## Project layout

```text
backend/       NestJS API
  src/         Application source
  test/        Tests
  .env.example Environment variable template
docs/          Official course specification, requirements and team handbook
AI_PROMPTS.txt Shared instructions for AI-assisted work
docs/api/API-CONTRACTS.md Shared integration contracts to complete as a team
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
