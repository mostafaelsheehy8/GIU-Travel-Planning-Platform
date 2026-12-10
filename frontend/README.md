# Frontend (Milestone 2)

Next.js 15 (App Router, TypeScript), Tailwind CSS v4 and shadcn/ui (Base UI). Plan and owners: Jira epic GPS-52.

## Run it

```bash
cd backend && npm run start:dev          # API on http://localhost:3000
cd frontend && cp .env.example .env.local && npm install && npm run dev
# open http://localhost:3001
```

The backend's `CLIENT_ORIGIN` is already `http://localhost:3001`. Checks before a PR:

```bash
npm run typecheck && npm run lint && npm run build
```

## How it talks to the API

The browser only calls this Next.js server. `next.config.ts` forwards `/api/*` and `/uploads/*` to the backend, so the httpOnly auth cookies stay on one origin. Never store tokens in JavaScript.

| Where | Use | Example |
|---|---|---|
| Client Component (`"use client"`) | `apiFetch` from `@/lib/api/client` | `await apiFetch<Post>("/api/posts", { method: "POST", json: dto })` |
| Server Component / page | `serverFetch` from `@/lib/api/server` | `const page = await serverFetch<Page<Hotel>>("/api/hotels/search?…")` |
| ISR page (public post, author page, public itinerary) | `publicFetch` from `@/lib/api/public` (no cookies) | `export const revalidate = 60;` then `const post = await publicFetch<Post>(url); if (!post) notFound();` |
| Who is signed in (server) | `getCurrentUser()` | null for a guest |
| Who is signed in (client) | `useAuth()` | `{ user, reload, logout }` |

`serverFetch` reads the visitor's cookies, so a page that calls it is rendered per request (dynamic); use `publicFetch` on ISR pages and put anything that depends on the visitor (likes, edit buttons) in a Client Component. `apiFetch` and `serverFetch` throw `ApiError` for any non-2xx response: `error.message` is the API's message, `error.fieldErrors` maps a field to its messages (GEN-02). `apiFetch` refreshes the cookies once on a 401 and retries; `serverFetch` sends the visitor to `/auth/refresh`, which does the same and comes back.

## Protecting pages

- Areas `/account`, `/admin`, `/airline` and `/hotel-manage` already have a layout with `requireUser(...)`: a guest goes to login and returns afterwards (ACC-10), a temporary password must be changed first (ACC-07a, ACC-13), a wrong role sees `/forbidden`. Add your pages inside them and you get this for free.
- On public pages, gate actions with `useRequireAuth()`: `requireAuth(() => openBookingForm())` sends a guest to login and back. If the action opens another page, pass it too, so the guest lands there: `requireAuth(() => router.push(href), href)`.
- This only shapes the UI. The backend authorizes every request.

## Where your pages go

| Route | Owner | Rendering (spec §9) |
|---|---|---|
| `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`, `/account/profile`, `/account/password`, `/admin` (accounts, moderators, providers, bookings, analytics) | Member 1 | Forms: Client · Admin: Dynamic SSR |
| `/flights`, `/flights/[id]`, `/airline` (profile, policies, flights, cabins) | Member 2 | Dynamic SSR |
| `/flights/[id]/book`, `/account/bookings`, `/account/bookings/[id]`, `/airline/flights/[id]/bookings` | Member 3 | Dynamic SSR + Client |
| `/hotel-manage` (profile, rooms, availability, policies), `/admin/hotels/new`, `/account/favourites` | Member 4 | Dynamic SSR + Client |
| `/hotels`, `/hotels/[id]`, `/hotels/[id]/reserve`, `/account/reservations`, `/hotel-manage/reservations`, `/hotel-manage/reviews` | Member 5 | Dynamic SSR |
| `/pay/[type]/[id]`, `/account/notifications`, `/admin/audit-log`; shared components | Member 6 | Payment: Client |
| `/itineraries` (public search), `/itineraries/[id]` (public, ISR), `/account/itineraries`, `/account/itineraries/[id]` (editor) | Member 7 | ISR · Dynamic SSR · SSR + Client |
| `/blog`, `/blog/[id]` (ISR), `/blog/new`, `/account/posts`, `/authors/[id]` (ISR), `/admin/reports`, `/admin/content` | Member 8 | ISR · Dynamic SSR · Client |

Put module components in `components/<module>/` (for example `components/flights/`). Only Member 1 changes `app/layout.tsx`, `middleware.ts`, `lib/api/*` and `lib/auth/*`; ask first. Shared building blocks: `components/ui` (shadcn, do not restyle per page) and `components/shared` (Member 6: field errors, confirm dialog, empty state, pagination, upload, pickers).

Every page needs loading, error and empty states, field errors from the API, and a confirmation before a delete or cancel (GEN-02 to GEN-05). Write your rendering choice and why in your PR; you will be asked about it.

## Git

Branch `feature/<ID>-<desc>` from the latest `develop`, small PRs to `develop`, requirement IDs in commit messages, and an `AI_PROMPTS.txt` entry for each PR.
