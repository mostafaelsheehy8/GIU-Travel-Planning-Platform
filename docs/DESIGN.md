# Design guide (Milestone 2)

One page of rules for every frontend page, so the site looks like one product whoever builds it, by hand or with any AI tool. The look itself (colours, Geist font, radius) is the shared theme in `frontend/app/globals.css` (#104). Polish your **own** pages within these rules; no polish PRs after the 9 Dec freeze, only bug fixes.

## 1. Colours: theme tokens only

Never write a colour (`#hex`, `rgb()`, `text-blue-600`). Use the token for the job, so light and dark mode both work:

| Job | Token (Tailwind class) |
|---|---|
| Page and main text | `bg-background`, `text-foreground` |
| Secondary text: hints, dates, counts | `text-muted-foreground` |
| Panels, list rows, cards | `bg-card` with `border` |
| Quiet fill: chips, inner rows, hover | `bg-muted`, `bg-secondary` |
| The one main action of a page | `bg-primary` (the default `Button`) |
| Delete, cancel, errors | `destructive` (`text-destructive`, `variant="destructive"`) |
| Lines and inputs | `border`, `border-input` |

Use the primary colour for **one** thing per view: the main action. Everything else stays quiet.

## 2. Layout and spacing

- **Width:** forms and editors `max-w-3xl`, lists and search results `max-w-4xl`/`max-w-5xl`, centred with `mx-auto`. Text lines stay under about 80 characters.
- **Rhythm:** a page is a `grid` with `gap-6` between sections, `gap-3` inside a section, `gap-2` between a label and its input. The layout already pads every page, so pages add no outer padding of their own.
- **Page header:** `h1` with `text-2xl font-semibold tracking-tight`, a one-line `text-sm text-muted-foreground` description under it, and the main action on the right (it wraps under on a phone).
- **Phone first:** every page works at 360 px wide with no sideways scroll. Rows use `flex-wrap`; long names use `break-words` or `truncate`.
- **Hierarchy over decoration:** show what matters by size, weight and order, not by extra boxes, shadows, gradients or icons. Don't wrap everything in identical cards; a plain list with dividers (`divide-y`) is often clearer.

## 3. Every page's states (GEN-02 to GEN-05, GEN-16)

Use the shared components in `components/shared` (see `SHARED-COMPONENTS.md`), never your own copies:

| State | Use |
|---|---|
| Loading | `loading.tsx` with `LoadingState` (same shape as the content); `Spinner` inside a busy button |
| Empty | `EmptyState` that says what to do next, with the action button |
| Error | `error.tsx` or `ErrorState` with "Try again"; say what failed and what to do |
| Field errors | the API's messages under each input with `FieldErrors`, `FormAlert` above the form |
| Delete or cancel | `ConfirmDialog` that says what is lost and whether it can be undone |
| Success | a short `toast.success(...)` that uses the action's own verb ("Saved", "Deleted") |
| Money, dates, places | `formatMoney`, `formatDate`, `AirportPicker`, `CityPicker`, `CountryPicker`, `CurrencyPicker` |

## 4. Small details that make it feel right

- **Feedback on press and focus** comes with the shared `Button`. For your own clickable rows or links, add a hover colour and keep the keyboard focus ring visible with the same ring as the shared `Button` (`focus-visible:ring-3 focus-visible:ring-ring/50`); never remove `outline` without a replacement.
- **Motion only when it explains a change:** a dialog opening, a row added or removed. Keep it short (150 to 250 ms), use `transition-colors` or `transition-opacity` with named properties (never `transition-all`), and never animate keyboard actions or things people do many times a minute.
- **Respect "reduce motion":** use `motion-safe:` for any movement.
- **No layout jumps:** reserve space for content that loads (skeletons the same size, `tabular-nums` for numbers that change).
- **Words:** sentence case, plain verbs, the button says what happens ("Delete itinerary", not "Submit"), and the toast uses the same verb. Errors say what happened and how to fix it, without apologising.

## 5. Don't

- Add packages (UI kits, animation libraries, icon sets): `lucide-react`, shadcn `components/ui` and Tailwind are enough.
- Edit `components/ui/*`, `app/globals.css` or another member's pages; ask the owner instead.
- Restyle per page: no new fonts, colours, radii or shadows.
- Hide information or actions only to make a page look cleaner.
