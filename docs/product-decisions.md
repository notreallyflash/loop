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

## Brand additions (approved 2026-12-06)

- **Date passed** uses the semantic status token `rose` (`#F6DCD6`) with `rose-ink`
  (`#8C2F23`, 6.7:1). Not in Figma; approved as the only non-palette status colour.
- **Favicon** — two interlocking rings (the "OO" in LOOP) in ivory and lime on a forest
  tile. Source: `public/favicon.svg`; PNGs via `node scripts/render-icons.ts`.
