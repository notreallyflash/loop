# LOOP — development conventions

Household inventory & expiry tracking. React 19 + TypeScript + Vite + Tailwind v4 +
Supabase (Postgres, Auth, RLS) + TanStack Query + React Router. Vitest, Playwright, Vercel.

## Golden rules

- **Figma is read-only.** File `PA0IUzzXziK4g2fI5Dh110`. Never write to it. Hi-fi screens
  (UI-01..03) win; for unfinished screens use the wireframes (WF-xx) + tokens.
  One authorised exception (2026-12-22): frame `59:42` (UI-03 · Add Item) gained the optional
  purchase-price field from WF-03 and the "Quantity" spelling fix; export in
  `design/references/UI-03 - Add Item v2.png`. It does not extend to any other write.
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
scripts/          demo-data.ts (demo fixtures) · seed-demo.ts · test-cleanup.ts (one run)
tests/            integration/ (RLS against local DB) · e2e/ (Playwright) · db/ (verify_loop)
                  cleanup/ (run-scoped cleanup + offline tests) · support/ (run IDs)
```

- Reuse `components/ui` before writing markup. New icons: export the SVG from Figma into
  `src/assets/icons/` unchanged and add the name to `IconName`.
- Data access goes through hooks in `features/*/api.ts` (TanStack Query). Components never
  call `supabase` directly except auth actions.
- Sign-out is current-device only: always `useSignOut` / `signOutThisDevice`
  (`features/auth/sign-out.ts`, scope `local`), never `supabase.auth.signOut()` (its default
  scope signs out every device). "Sign out everywhere" would be a separate, explicit action.
- Every item query key starts with `['items']`; item mutations invalidate that prefix so Today,
  Inventory, details and Insights stay in step. Used/discarded items are history, never deleted.
- Every table has `household_id` + RLS via `is_household_member()`. Schema changes = new
  migration file; then `npm run db:reset && npm run seed:demo -- --apply && npm run db:types`.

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
| Reset DB (migrations) | `npm run db:reset` then `npm run seed:demo -- --apply`  |
| Demo seed: plan only  | `npm run seed:demo` (dry run: local 55321 only)         |
| Demo shopping list    | `npm run seed:demo -- --shopping-only` (dry run)        |
| Dev server            | `npm run dev`                                           |
| Unit tests            | `npm test`                                              |
| Offline guard tests   | `npm run test:guard` (429 tests; no DB or credentials)  |
| RLS integration tests | `npm run test:rls` (needs DB + demo seed)               |
| E2E                   | `npm run test:e2e` (needs DB + demo seed)               |
| Clean up one test run | `npm run test:cleanup -- --run <run ID>` (dry run)      |
| DB verification suite | `npm run test:db` (`verify_loop` on 55326 only)         |
| Lint / types / format | `npm run lint` · `npm run typecheck` · `npm run format` |

Before finishing a change: `npm run lint && npm run typecheck && npm test`, plus
`test:guard`, plus `test:rls` for schema/policy changes and `test:e2e` for user flows.

`test:guard` covers the DB target guard (36), test cleanup (86), its Supabase adapter (10),
run IDs (41), run-ID propagation (21), the sign-out guards (37), the demo seed's safety rules
(167, shopping-only mode and plan binding included) and its Supabase adapter (31).

## Test accounts and cleanup

- Each E2E or RLS run makes one run ID (`lt-<utc>-<8 hex>`, `tests/support/test-run.ts`), printed
  at start. Every sign-up email is `testEmail(currentRunId(), label)`; never hand-write
  `@loop.test` addresses or `Date.now()` emails. An inherited `LOOP_TEST_RUN` is refused.
- RLS suites remove their own account in `afterAll` via `cleanupRunUsers`: each household first,
  then the user, only if every household is that user's alone (sole `owner`, not demo, nobody
  else's default). Anything unexpected refuses and deletes nothing.
- E2E accounts stay until you run `npm run test:cleanup -- --run <id>` (dry run), then add
  `--apply`. One exact run per call; nothing ever cleans earlier runs automatically.
- Demo credentials and fixture data come only from `scripts/demo-data.ts`.
- E2E never signs the demo account out, whatever the scope. Demo sign-ins go through
  `signInAsDemo` or `guardDemoSession` (`tests/e2e/demo-session.ts`), which blocks the request in
  the browser; sign-out (and the two-device check) uses run-scoped accounts.
  `tests/cleanup/demo-session.test.ts` enforces this and the app's single `local` sign-out.
- `seed:demo` is a dry run unless given `--apply`, reads only `.env.local` (a differing shell
  variable is refused) and seeds only `http://127.0.0.1:55321`, never a hosted project. It
  inserts and verifies before deleting (not atomic), so a failed run can leave duplicates
  (re-run `--apply`; a part-way delete reports "deleted X of Y") but never an empty demo.
  `--apply` refuses before any write if the rows changed since the plan it printed; add
  `--expect-plan=<fingerprint>` from the dry run you reviewed to bind it to that plan too.
  Rules: `scripts/seed-core.ts`.
- `seed:demo -- --shopping-only [--apply]` replaces ONLY the demo household's
  `shopping_list_items` with the fixture. It never reads or writes items, never creates or
  changes the account, profile, household, memberships or categories, and never touches another
  household: it gets a store without those methods (`shoppingOnlyStore`). Same target and
  sole-owner checks; insert and verify first, then delete only the recorded old entries.
