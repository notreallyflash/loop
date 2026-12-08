# LOOP — development conventions

Household inventory & expiry tracking. React 19 + TypeScript + Vite + Tailwind v4 +
Supabase (Postgres, Auth, RLS) + TanStack Query + React Router. Vitest, Playwright, Vercel.

## Golden rules

- **Figma is read-only.** File `PA0IUzzXziK4g2fI5Dh110`. Never write to it. Hi-fi screens
  (UI-01..03) win; for unfinished screens use the wireframes (WF-xx) + tokens.
- **Brand palette is exact** — `forest #173D33`, `lime #D9F06A`, `ivory #F7F6F0`,
  `sage #DCE9DF`, `charcoal #26332D`. Never hardcode hex in components; use the
  Tailwind tokens in `src/styles/index.css`. Tailwind's default palette is disabled.
- **Date types stay distinct.** Use-by, Best-before and Expiry are never interchangeable,
  and copy never makes food-safety claims. All wording lives in `src/lib/expiry.ts`.
- **Urgency:** past = "Date passed", 0 days = "Use today", 1–3 = "Expiring soon",
  4+ = "Not urgent", no date = "No date recorded". Thresholds: `EXPIRY_THRESHOLDS`.
- **Local calendar dates only** for day maths (`parseLocalDate`), never UTC timestamps.
- **Money is KWD, 3 decimals** — `formatKWD`. DB column `numeric(10,3)`.
- **RTL-ready:** use logical utilities (`ps-/pe-/ms-/me-/start-/end-/border-e`), never
  `pl-/pr-/left-/right-`. Directional icons get `rtl-flip` (Icon does this for arrows).
- **Accessibility:** text must hit WCAG AA. Status colours are filled pills using the semantic
  `status-*` / `status-*-ink` tokens, never coloured text on sage. Muted text is `text-muted` (#5F6862), not Figma's greys.

## Structure

```
src/app/          router, AppShell (bottom nav < 1024px, sidebar >= 1024px)
src/components/   ui/ shared primitives · icons/ Icon (Figma SVGs as CSS masks)
src/features/     auth, today, items, inventory, insights, … (one folder per area)
src/lib/          expiry, format, supabase client — pure logic has *.test.ts beside it
src/types/        database.ts — generated, do not edit (npm run db:types)
supabase/         config.jsonc, migrations/, seed.sql
scripts/          seed-demo.ts (demo account via Auth admin API)
tests/            integration/ (RLS against local DB) · e2e/ (Playwright)
```

- Reuse `components/ui` before writing markup. New icons: export the SVG from Figma into
  `src/assets/icons/` unchanged and add the name to `IconName`.
- Data access goes through hooks in `features/*/api.ts` (TanStack Query). Components never
  call `supabase` directly except auth actions.
- Every item query key starts with `['items']`; item mutations invalidate that prefix so Today,
  Inventory, details and Insights stay in step. Used/discarded items are history, never deleted.
- Every table has `household_id` + RLS via `is_household_member()`. Schema changes = new
  migration file; then `npm run db:reset && npm run seed:demo && npm run db:types`.

## Local environment

Supabase runs in Docker with project id `loop` on ports **55321** (API), **55322** (DB),
**55323** (Studio). Other local projects use 5432/5433 — never stop, modify or remove
containers/volumes that are not `*_loop`. Dev server: **5175**.

The Supabase CLI publishes ports on all interfaces (no bind option). LAN access is blocked
by the Windows Firewall rule in `scripts/firewall-block-lan.ps1` (TCP 55321–55329, run
elevated once). Keep any new LOOP port inside that range.

## Commands

| Task                  | Command                                                 |
| --------------------- | ------------------------------------------------------- |
| Start DB / stop DB    | `npm run db:start` / `npm run db:stop`                  |
| Reset DB (migrations) | `npm run db:reset` then `npm run seed:demo`             |
| Dev server            | `npm run dev`                                           |
| Unit tests            | `npm test`                                              |
| DB target guard tests | `npm run test:guard` (36 tests; no DB or credentials)   |
| RLS integration tests | `npm run test:rls` (needs DB + demo seed)               |
| E2E                   | `npm run test:e2e` (needs DB + demo seed)               |
| Lint / types / format | `npm run lint` · `npm run typecheck` · `npm run format` |

Before finishing a change: `npm run lint && npm run typecheck && npm test`, plus
`test:rls` for schema/policy changes and `test:e2e` for user flows.
