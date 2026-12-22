# Product decisions (approved 2026-12-06)

| #   | Topic              | Decision                                                                                                                                                  |
| --- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Desktop            | Extend the mobile design system: sidebar + wider content from 1024px.                                                                                     |
| 2   | Unfinished screens | Wireframes (WF-xx) + hi-fi tokens are the source of truth.                                                                                                |
| 3   | Urgency            | 0 days = Use today · 1–3 = Expiring soon · 4+ = Not urgent. Configurable later (`EXPIRY_THRESHOLDS`). Added: past = Date passed; none = No date recorded. |
| 4   | Date types         | Use-by, Best-before, Expiry stay distinct; no food-safety claims.                                                                                         |
| 5   | Users              | Single user in MVP; every row is household-scoped for future sharing.                                                                                     |
| 6   | Auth               | Email + password.                                                                                                                                         |
| 7   | Barcode            | Deferred until the core flow works.                                                                                                                       |
| 8   | Notifications      | In-app reminders only.                                                                                                                                    |
| 9   | Currency           | KWD, 3 decimals.                                                                                                                                          |
| 10  | Categories         | 13 predefined (system rows, `household_id is null`); custom per household later.                                                                          |
| 11  | Arabic/RTL         | Translation deferred; layout uses logical properties and mirrored icons.                                                                                  |

## Purchase price (approved 2026-12-22)

- The add and edit form has an optional **Purchase price (KWD, optional)** field after Date
  (WF-03; UI-03 v2, Figma frame `59:42`), with the hint "Total paid for this item". It is the
  total for the item, not a unit price, because Insights adds it up per item.
- Empty means "no price recorded" and is stored as null. Otherwise 0 or more, at most 3
  decimal places, within `numeric(10, 3)` (up to 9,999,999.999).
- Editing prefills the stored price and saves it back, so an edit never loses it.
- Only active items are edited. Used and discarded items get no price-only correction
  (ledger F7 stays unimplemented).

## Brand additions (approved 2026-12-06)

- **Date passed** uses the semantic status token `rose` (`#F0D1CF`) with `rose-ink`
  (`#742F2C`, 6.74:1). Not in Figma; approved as the only non-palette status fill.
  Refined 2026-12-07 from `#F6DCD6` / `#8C2F23` (6.33:1).
- **Status inks** (2026-12-07): each status fill has a paired text colour — peach →
  `#59351C` (7.15:1), sky → `#24445D` (7.42:1), rose → `#742F2C`; lime and the "Not
  urgent" fill keep forest text. See `docs/design-tokens.md`.
- **Favicon** — two interlocking rings (the "OO" in LOOP) in ivory and lime on a forest
  tile. Source: `public/favicon.svg`; PNGs via `node scripts/render-icons.ts`.
