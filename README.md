# LOOP

Household inventory and expiry tracking — _Own smarter. Waste less._

LOOP keeps track of the food and household items you have at home, shows what to check first,
and keeps an honest record of what was used and what was thrown away. It is a responsive web app
(mobile first, with a desktop layout from 1024px) built on React and Supabase, with row-level
security on every table.

**Status:** feature-complete MVP. Not deployed yet; run it locally with the steps below.

## Features

| Screen                | What it does                                                                                                                                                                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Today**             | "What needs your attention?": how many items need attention, by urgency, with a link to Reminders; a "Check first" list of up to four items (dates that have passed take at most two rows); and a "Before you shop" link to the shopping list. |
| **Inventory**         | Search, filter by storage (fridge, freezer, pantry) and sort by recently added, labelled date or name. Filters live in the URL, so they survive reloads and back/forward.                                                                      |
| **Add and edit item** | Name, category (13 predefined), quantity and unit, storage, the type of date on the label, and an optional purchase price in KWD (the total paid for the item, not a per-unit price). Validation runs in the form and again in the database.   |
| **Item details**      | The full record. Mark an item as **used** or **discarded**, with **Undo** to put it back. Used and discarded items stay as history; nothing is deleted.                                                                                        |
| **Shopping list**     | Add entries, tick them off and clear the ticked ones: "buy what you need, not what you have".                                                                                                                                                  |
| **Reminders**         | In-app reminders: items whose labelled date has passed, is today or is coming up, grouped by urgency.                                                                                                                                          |
| **Insights**          | What was used and discarded in the last 30 days or all history, with the recorded purchase value of discarded items in KWD. Nothing is estimated.                                                                                              |
| **Account**           | Sign-out on this device only; other devices stay signed in.                                                                                                                                                                                    |

Sign-up and sign-in use email and password (Supabase Auth). A new account gets its own household
automatically.

### Product rules

- **Three distinct date types.** _Use by_, _Best before_ and _Expiry date_ are never merged, and
  the app makes no food-safety claims.
- **One set of urgency labels everywhere:** _Date passed_, _Use today_, _Expiring soon_ (1–3
  days), _Not urgent_ (4+ days) and _No date recorded_. Day maths uses local calendar dates, not
  UTC timestamps.
- **Money in KWD with 3 decimals**, summed in fils so totals are exact.
- **Accessible and RTL-ready:** text meets WCAG AA contrast, status colours are filled pills with
  paired text colours, and layouts use logical properties with mirrored icons, ready for Arabic.

The approved decisions are in [`docs/product-decisions.md`](docs/product-decisions.md) and the
brand tokens in [`docs/design-tokens.md`](docs/design-tokens.md).

## Tech stack

| Area     | Technology                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------ |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, React Router, TanStack Query                         |
| Forms    | React Hook Form with Zod schemas                                                                 |
| Backend  | Supabase: PostgreSQL, Auth and row-level security (RLS)                                          |
| Testing  | Vitest and Testing Library, RLS integration tests, Playwright end-to-end (393px and 1280px wide) |
| Quality  | oxlint, Prettier, strict TypeScript, GitHub Actions CI                                           |
| Hosting  | Vercel (static single-page app) with a hosted Supabase project                                   |

## How it works

- **Household-scoped data.** Every table carries a `household_id`, and RLS policies allow access
  only to members of that household (`is_household_member()`). The MVP has one user per
  household; the model is ready for sharing later.
- **One data layer.** Components read and write through TanStack Query hooks in
  `src/features/*/api.ts`, never by calling Supabase directly. Every item query key starts with
  `['items']`, so a change on one screen updates Today, Inventory, details and Insights together.
- **History, not deletion.** Marking an item used or discarded changes its status; Insights is
  built from that history.
- **Database-enforced rules.** The schema repeats the form's limits as check constraints, so a
  bypassed client still cannot store an invalid row.

```
src/app/          router and app shell (bottom navigation below 1024px, sidebar from 1024px)
src/components/   shared UI primitives and icons
src/features/     one folder per area: auth, today, inventory, items, shopping, reminders, insights
src/lib/          expiry rules, formatting, Supabase client (pure logic has tests beside it)
supabase/         config, migrations and seed
scripts/          demo data, demo seeding and test-account cleanup
tests/            RLS integration, Playwright end-to-end, database verification, offline guards
```

Development conventions are in [`CLAUDE.md`](CLAUDE.md).

## Quick start (local)

Requires Node 22+ and Docker.

```bash
npm install
npm run db:start              # isolated Supabase stack (project id "loop", ports 553xx)
npx supabase status -o env    # copy API_URL / PUBLISHABLE_KEY / SECRET_KEY into .env.local
npm run seed:demo             # dry run: checks the target and prints the plan
npm run seed:demo -- --apply  # creates demo@loop.test with a realistic household
npm run dev                   # http://localhost:5175
```

On Windows, run `scripts/firewall-block-lan.ps1` once from an elevated PowerShell: the
Supabase CLI exposes its ports on all network interfaces, and the rule keeps them
reachable from this machine only.

See `.env.example` for the variables. Demo login: `demo@loop.test` / value of
`DEMO_PASSWORD` (local default `loop-demo-2026`). Re-run `npm run seed:demo -- --apply` before a
demo to refresh dates relative to today. The dry run prints a plan fingerprint; adding
`--expect-plan=<fingerprint>` to `--apply` refuses, writing nothing, if anything has changed since.

To fix only the demo shopping list (inventory, account and household untouched):
`npm run seed:demo -- --shopping-only` shows the plan, and adding `--apply` replaces the list
with the five entries in `scripts/demo-data.ts`. Like the full seed, it targets the local
project only (`http://127.0.0.1:55321`) and refuses anything else.

## Tests

| Command              | What it covers                                                                  | Needs                        |
| -------------------- | ------------------------------------------------------------------------------- | ---------------------------- |
| `npm test`           | Unit and component tests (Vitest)                                               | Nothing                      |
| `npm run test:guard` | Offline safety tests: DB target guard, demo seed, test cleanup, sign-out guards | Nothing                      |
| `npm run lint`       | oxlint                                                                          | Nothing                      |
| `npm run typecheck`  | TypeScript project build                                                        | Nothing                      |
| `npm run test:rls`   | Row-level security against the local database                                   | Local Supabase + demo seed   |
| `npm run test:e2e`   | Playwright user journeys, mobile 393px and desktop 1280px                       | Local Supabase + demo seed   |
| `npm run test:db`    | Isolated database verification of the inventory-ledger design                   | Separate `verify_loop` stack |

CI runs lint, typecheck, unit tests, guard tests and the production build on pushes to `main`
and on pull requests. The manual demo checklist is in
[`docs/demo-qa-checklist.md`](docs/demo-qa-checklist.md).

## Build

```bash
npm run build     # type-check, then build to dist/
npm run preview   # serve dist/ on http://localhost:5175
```

The build needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (from `.env.local` or the
environment). Without them the app stops at start-up with a "Missing VITE_SUPABASE_URL" error,
and the bundle looks misleadingly small because everything after that check is dropped. Vendor
libraries are built into separately cached chunks (`react`, `supabase` and `vendor`), so an app
release changes only the app chunk.

## Deploy (Vercel)

1. Create a hosted Supabase project and run `npx supabase link` then `npx supabase db push`.
2. Import the repo in Vercel (framework: Vite). Set `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY`. `vercel.json` handles SPA routing.
3. `npm run seed:demo` seeds the local project only and refuses hosted URLs. Seeding a hosted
   demo account needs its own deliberate procedure (not provided); use a strong password.

## Scope

Deliberately not in the MVP (see [`docs/product-decisions.md`](docs/product-decisions.md)):
barcode scanning (the add screen shows it as "Coming soon"), Arabic translation (the layout is
already RTL-ready), shared multi-user households, custom categories and push notifications. A
future inventory ledger is designed and verified in isolation in
[`docs/inventory-ledger-architecture.md`](docs/inventory-ledger-architecture.md); it is not
implemented.
