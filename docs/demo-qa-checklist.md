# Demo QA checklist

A pass to tick off before the 20 Dec 2026 demo. Check every screen at both sizes:
**393 × 852** (iPhone frame, bottom bar + top-bar icon links) and **1280 × 800** (sidebar).

Tags used below:

- **[auto]** covered by automated tests (file named). Full E2E suite runs, both **78/78 passed**
  (39 at 393 × 852 and 39 at 1280 × 800) with no failures, retries or flaky tests:
  - **26 Dec 2026 (latest)**, run `lt-20261226t182709-3b158886`, on the integration branch (demo
    stabilisation, Today hero and "Check first" cap, purchase price, Category select fix, UI-03
    Add order): also checks the price, the hero and the Category select in the item lifecycle
    test, and reads the Insights counts sentence on its own (its earlier misreading could fail
    depending on the counts).
  - **10 Dec 2026**, run `lt-20261210t184708-ab0f475d`: includes the stabilisation work of
    10 Dec (Today, Reminders, Add/Edit, item details, refresh and error notices, error screens,
    page titles, scroll position, offline handling).
  - **9 Dec 2026 (historical)**, run `lt-20261209t111121-cff0f53d`: before that work. _Passed
    9 Dec_ below marks coverage from this run; all of those tests passed again on 10 Dec.

  The 10 Dec run exercised the stabilised app, but no E2E test checks failed-refresh notices, crash
  screens, page titles, scroll position or offline handling specifically: those rely on the unit
  tests named below. The mobile size is desktop Chrome at phone dimensions, so a real phone is
  still to be checked. After any further change, run `npm run test:e2e` again (needs the local DB
  and demo seed). An **[auto]** pass never replaces the **[browser]**, **[data]** and **[visual]**
  checks beside it; those are still to do.

- **[browser]** needs a person in a real browser.
- **[data]** depends on freshly seeded demo data.
- **[visual]** needs human visual inspection (layout, colour, polish).

## 1. Before you start: demo data freshness

Demo dates are day offsets from the day the seed ran, so urgency, "Added N d ago" and the Insights
"Last 30 days" figures shift every day after seeding.

- [ ] **[data]** Re-seed close to the demo (ideally the same morning): `npm run seed:demo` (dry run,
      local 55321 only), review the plan, then
      `npm run seed:demo -- --apply --expect-plan=<fingerprint from the dry run>`.
- [ ] **[data]** After seeding, Today shows Spinach as "Use today" and Hummus as "Date passed"
      (seed-day state). If not, the seed is stale.
- [ ] **[auto]** The E2E specs do not assume the seed day: date wording and pills are computed for
      today from the seed day read back from the demo (`inventory.spec.ts`) or checked as
      invariants (`foundation.spec.ts`, `reminders.spec.ts`, `insights.spec.ts`), so a stale seed
      does not fail them. Freshness for the demo itself is still the **[data]** check above.
- [ ] **[data]** Nobody has marked, edited or ticked anything in the demo household since seeding
      (E2E specs only read it: every change, including the simulated save failure, is made in a
      run-scoped account of its own; rehearsals may not be so careful).
- [ ] **[auto]** Fixture totals and shopping story: `src/test/demo-data.test.ts`; seed safety rules:
      `tests/seed/seed.test.ts`, `tests/seed/shopping-only.test.ts` (`npm run test:guard`).
- [ ] **[browser]** Leftover E2E accounts: run `npm run test:cleanup -- --run <id>` (dry run, then
      `--apply`) for each run ID printed by test runs you no longer need.

## 2. Sign in and demo entry

- [ ] **[auto]** Redirect to sign-in, wrong-password error, demo sign-in, new-user sign-up:
      `tests/e2e/foundation.spec.ts`. Demo walk-through (every screen, no sign-out)
      and a run-scoped sign-in → sign-out journey:
      `tests/e2e/demo-journey.spec.ts`. Both _passed 9 Dec_.
- [ ] **[auto]** E2E never signs the demo account out: every demo sign-in blocks the sign-out
      request in the browser (`tests/e2e/demo-session.ts`), enforced offline by
      `tests/cleanup/demo-session.test.ts` (passing). Sign-out is walked through with a run-scoped
      account in `tests/e2e/demo-journey.spec.ts` (_passed 9 Dec_).
- [ ] **[auto]** Sign out is current-device only (scope `local`) from both buttons, clears cached
      data, goes to /login, keeps protected pages behind it after a reload, never shows one user's
      household to the next, and reports a failed sign-out: `src/features/auth/sign-out.test.ts`,
      `session-flow.test.tsx`, `src/app/layouts/AppShell.test.tsx` (passing, mocked Supabase).
- [ ] **[browser]** Two devices (not provable offline): sign in as one run-scoped account in two
      browsers, sign out in one, then reload the other after its access token expires (automated
      in `demo-journey.spec.ts` "signing out on one device…", _passed 9 Dec_). The other must
      stay signed in; the signed-out one must not come back from its old session.
- [ ] **[browser]** "Explore the demo household" button appears only when `VITE_DEMO_EMAIL` and
      `VITE_DEMO_PASSWORD` are set for the build; confirm it signs in on the demo machine.
- [ ] **[browser]** Sign out works from Account (mobile) and from the sidebar (desktop). Covered
      for a run-scoped account by `demo-journey.spec.ts` (_passed 9 Dec_).

## 3. Today

- [ ] **[auto]** Unit: `src/features/today/TodayPage.test.tsx`. E2E (_passed 9 Dec_):
      `tests/e2e/foundation.spec.ts`: heading, greeting names the demo user (the greeting word is
      not checked), attention count, "Check first" order (called "Use first" on
      9 Dec; Hummus first with "Date passed", then Spinach with a pill that agrees with its date
      wording on any day), Primary nav; empty state for a new user: same file.
- [ ] **[auto]** Unit, added 11 Dec: passed dates take at most two "Check first" rows unless there
      is nothing else to show, while Reminders lists them all
      (`src/features/today/check-first.test.ts`, `TodayPage.test.tsx`); the hero's count, breakdown
      and action ("Review all", "Review" or "View inventory"; no link when the inventory is empty)
      (`TodayPage.test.tsx`). E2E since 26 Dec: the hero's count, breakdown and "Review" link to
      Reminders for a new item (`tests/e2e/items.spec.ts`). The cap itself has no E2E test: the
      demo has one passed date.
- [ ] **[data]** The attention count and the "Check first" list tell the intended story on demo day.
- [ ] **[visual]** Greeting, hero card, status pills (filled, readable), no sideways scroll.
- [ ] **[visual]** Hero: the 40px count isn't clipped (look at the "1" in "10"); at 393 × 852 all four
      rows still clear the bottom bar; at 1280 × 800 the action sits at the card's bottom end; the
      keyboard focus ring shows around the card.

## 4. Inventory: search, filters, sort

- [ ] **[auto]** Unit: `src/features/inventory/filter.test.ts`, `InventoryPage.test.tsx`. E2E
      (_passed 9 Dec_): list, storage filter, search, sort (the "Labelled date" option,
      chosen by its URL value `expiry`, and A–Z), URL-kept filters, no-results, loading,
      error/retry, empty: `tests/e2e/inventory.spec.ts`.
- [ ] **[auto]** Every demo row's date wording, status pill and "Added N d ago" are checked against
      the seed day read from Spinach's "Labelled date" on its details page, computed for today with
      `src/lib/expiry.ts`, so the spec passes on any day after seeding (`inventory.spec.ts`).
- [ ] **[data]** On demo day the rows tell the intended story; "Best before today" and "Added 2 d
      ago" on Spinach appear only on the seed day.
- [ ] **[visual]** Chips, search field and sort control line up at 393px; row text never clips badly.

## 5. Add, edit, details

- [ ] **[auto]** Unit: `src/features/items/item-schema.test.ts`, `navigation.test.ts`,
      `errors.test.ts`, `ItemDetailsPage.test.tsx`, `src/components/ui/ChoiceGroup.test.tsx`,
      `ConfirmDialog.test.tsx`, `AddItemPage.test.tsx`, `EditItemPage.test.tsx`,
      `ItemForm.fields.test.tsx` (one help line per date type, the same on Add and Edit; red border
      on invalid fields), `ItemForm.test.tsx` (optional purchase price: saved as null or with 3
      decimals, prefilled and kept on edit, invalid amounts explained; the Category select keeps
      the item's own category while categories load). E2E (_passed 9 Dec_): add → edit → used →
      undo → discard → restore, validation, save error (in a new run-scoped account: the save is
      answered by the test, which checks it was intercepted and that the inventory stayed empty),
      details not-found/error: `tests/e2e/items.spec.ts`.
- [ ] **[browser]** Date picker ("Open calendar") works by mouse, touch and keyboard.
- [ ] **[browser]** During the demo, add/edit only in a throwaway account, or re-seed afterwards.
- [ ] **[visual]** "Scan a product · Coming soon" card, above "Or add manually" and the form as in
      UI-03, reads as deliberately inactive.
- [ ] **[visual]** Item details: at 393 × 852 the actions (active: Mark as used, Edit item, Mark as
      discarded; used or discarded: Move back to inventory) show without scrolling, above "Item
      information". From 1024px they sit under it in the second column.

## 6. Shopping list

- [ ] **[auto]** Unit: `src/features/shopping/*.test.ts(x)`. E2E (_passed 9 Dec_): opened
      from the top-bar "More" nav (mobile) or the sidebar (desktop), demo "already in stock" card,
      add/tick/clear/remove in a new household, load error, failed change rolled back:
      `tests/e2e/shopping.spec.ts`. RLS: `tests/integration/shopping-list-rls.test.ts`.
- [ ] **[data]** If only the list needs refreshing: `npm run seed:demo -- --shopping-only` (dry
      run), then `--apply`.
- [ ] **[visual]** Ticked rows are crossed out in place; "In stock" hints are readable.

## 7. Reminders

- [ ] **[auto]** Unit: `src/features/reminders/group.test.ts`, `RemindersPage.test.tsx`.
      E2E (_passed 9 Dec_): `tests/e2e/reminders.spec.ts`: groups use the shared urgency
      labels in order Date passed → Use today → Expiring soon, heading counts match rows, a reminder
      opens its item and Back returns, new-household empty state, load error with retry.
- [ ] **[data]** Which groups appear depends on days since seeding; check the mix on demo day.
- [ ] **[visual]** Group headings with a line of guidance under each, counts and pills; the labelled
      date stands out on each row; the "No date recorded" panel.

## 8. Insights

- [ ] **[auto]** Unit: `src/features/insights/summary.test.ts`, `api.test.tsx`,
      `InsightsPage.test.tsx`. E2E (_passed 9 Dec_): `tests/e2e/insights.spec.ts`: period
      toggle, all-history used/discarded counts and recorded value from the fixture, "Price
      recorded for N of M", newest history first, details and Back, empty history, an unpriced
      discarded item, load error with retry.
- [ ] **[data]** "Last 30 days" figures depend on days since seeding; check they look right on
      demo day.
- [ ] **[browser]** A mixed case (some discarded items priced, some not): add two items, one with a
      purchase price and one without, discard both, and check "Price recorded for 1 of 2" and
      "Items without a price aren’t included".
- [ ] **[visual]** Forest counts card, KWD shown with 3 decimals, no estimated savings anywhere.

## 9. Not found (404)

- [ ] **[auto]** Unit: `src/features/not-found/NotFoundPage.test.tsx`. E2E (_passed 9 Dec_):
      `tests/e2e/not-found.spec.ts`: unknown and nested unknown addresses, no "Coming soon",
      Go to Today / Open inventory links, signed-out visitors sent to sign in.
- [ ] **[visual]** 404 card centred at both sizes, navigation still present.

## 10. Loading, empty and error states

- [ ] **[auto]** (_passed 9 Dec_) Loading: inventory skeleton (`inventory.spec.ts`).
      Error/retry (route interception, browser-only): inventory, item details, shopping list,
      reminders and insights. Empty: Today, inventory, shopping list, reminders and insights for a
      new account.
- [ ] **[browser]** With DevTools throttled to Slow 3G, every screen shows a skeleton or spinner,
      never a blank page or a flash of the empty state.
- [ ] **[auto]** Unit: a failed refresh keeps what was already loaded (`TodayPage`,
      `InventoryPage`, `RemindersPage`, `ItemDetailsPage` and `EditItemPage` tests); a screen that
      crashes shows "Something went wrong" with the navigation still there
      (`src/app/layouts/RouteError.test.tsx`).
- [ ] **[auto]** Unit: reads and saves still go to the backend while the browser reports itself
      offline, and real failures show their error (`src/lib/query-client.test.tsx`).
- [ ] **[browser]** With the local Supabase stopped, a data screen not loaded yet shows its error
      with "Try again" (after about 15 seconds of automatic retries); one already loaded keeps its
      content under a "couldn’t refresh" message;
      a save reports that it failed. After restarting it, "Try again" recovers. LOOP always needs
      its backend: it has no offline mode.
- [ ] **[browser]** On the demo machine, with the local Supabase running and Wi-Fi off: screens
      load and changes save as usual (save only in a throwaway account). DevTools "Offline" is not
      the same test: it blocks the local backend too.

## 11. Keyboard, focus and accessibility

- [ ] **[auto]** Confirm dialog focus and Escape: `tests/e2e/items.spec.ts` (_passed 9 Dec_),
      `src/components/ui/ConfirmDialog.test.tsx`; first invalid field focused on save: `items.spec.ts`.
- [ ] **[browser]** Tab through every screen: order follows the layout, nothing is skipped or trapped.
- [ ] **[visual]** A visible focus ring on every link, button, chip, checkbox and field (on ivory,
      sage and forest surfaces).
- [ ] **[browser]** Screen reader spot-check (NVDA or VoiceOver): nav names "Primary" / "More",
      icon links announce "Shopping list", "Reminders", "Account"; status pills read their label.

## 12. Responsive navigation

- [ ] **[auto]** Unit: `src/app/layouts/AppShell.test.tsx`. E2E (_passed 9 Dec_): Primary
      nav and current page (`foundation.spec.ts`); top-bar and sidebar links to Shopping list,
      Reminders, Insights, Account at both sizes (`demo-journey.spec.ts`, `shopping.spec.ts`,
      `reminders.spec.ts`, `insights.spec.ts`).
- [ ] **[auto]** Unit: page titles and scroll position (Inventory and Reminders return to where they
      were, other screens open at the top): `src/app/layouts/RootLayout.test.tsx`,
      `src/app/router.test.ts`.
- [ ] **[visual]** Resize across 1024px: bottom bar ↔ sidebar switch cleanly; bottom bar never
      covers the last row of content; no sideways scroll at 393px.
- [ ] **[visual]** Active tab/link is clearly marked in both layouts.

## 13. Console and network

- [ ] **[auto]** Uncaught page errors during the demo walk-through: `demo-journey.spec.ts`
      (_passed 9 Dec_).
- [ ] **[browser]** DevTools Console: no errors or React warnings on any screen, at either size.
- [ ] **[browser]** DevTools Network: no failed (4xx/5xx) requests on a normal walk-through; REST
      calls go only to the local Supabase (`127.0.0.1:55321`).
