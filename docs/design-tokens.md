# Design tokens

Source: Figma `Design System` page and hi-fi screens UI-01..03. Implemented in
`src/styles/index.css` (Tailwind v4 `@theme`).

## Colour

### Palette (exact; components do not use status hues directly)

| Token                 | Hex               | Source              | Role                                               |
| --------------------- | ----------------- | ------------------- | -------------------------------------------------- |
| `forest`              | #173D33           | Palette             | Brand, primary buttons, active nav, key actions    |
| `lime`                | #D9F06A           | Palette             | Accent: "Use today", success, hero eyebrow — rare  |
| `ivory`               | #F7F6F0           | Palette             | Canvas                                             |
| `sage`                | #DCE9DF           | Palette             | Supporting surfaces, chips                         |
| `charcoal`            | #26332D           | Palette             | Headings, body                                     |
| `line`                | #E5E8E3           | UI-02               | Dividers                                           |
| `muted`               | #5F6862           | **Fix**             | Metadata, secondary text; replaces #737B75/#87918A |
| `peach` / `peach-ink` | #F4CBA8 / #59351C | UI-02 / added       | "Expiring soon"                                    |
| `sky` / `sky-ink`     | #C9DFEF / #24445D | UI-02 / added       | Information ("No date recorded")                   |
| `rose` / `rose-ink`   | #F0D1CF / #742F2C | **Added, approved** | "Date passed"; errors                              |

### Semantic tokens (what components use)

| Group    | Tokens                                                               | Maps to                          |
| -------- | -------------------------------------------------------------------- | -------------------------------- |
| Surface  | `canvas` · `surface` · `surface-muted`                               | ivory · white · sage             |
| Status   | `status-passed` · `-today` · `-soon` · `-later` · `-info` (+ `-ink`) | rose · lime · peach · sage · sky |
| Feedback | `success` / `success-ink` · `danger` / `danger-ink`                  | lime/forest · rose/rose-ink      |

Expiry labels and thresholds stay in `src/lib/expiry.ts`. A status is always shown as a
filled pill with its text label ("Date passed", "Use today", "Expiring soon", "Not urgent",
"No date recorded"), never by colour alone and never as coloured text on sage.

### Contrast (WCAG 2.x; AA = 4.5:1 for text at these sizes)

| Pair                               | Ratio              | Use                                     |
| ---------------------------------- | ------------------ | --------------------------------------- |
| charcoal on ivory / sage           | 12.17 / 10.52      | body and headings                       |
| forest on ivory                    | 11.07              | links, actions                          |
| `muted` on ivory / sage / white    | 5.32 / 4.60 / 5.76 | metadata (keep ≥ 11px)                  |
| #737B75 on ivory / white / sage    | 4.02 / 4.36 / 3.48 | **retired** — fails AA                  |
| #87918A on ivory / white           | 3.01 / 3.26        | **retired** (inactive nav uses `muted`) |
| lime on forest · sage on forest    | 9.49 · 9.57        | hero eyebrow, hero text                 |
| status-today: forest on lime       | 9.49               |                                         |
| status-soon: #59351C on peach      | 7.15               | was forest on peach, 7.97               |
| status-passed: #742F2C on rose     | 6.74               | was #8C2F23 on #F6DCD6, 6.33            |
| status-later: forest on sage       | 9.57               | was forest on sky, 8.73                 |
| status-info: #24445D on sky        | 7.42               | "No date recorded"; was muted, 5.40     |
| danger-ink on ivory (field errors) | 8.87               |                                         |

Figma's original status text was coloured on sage (lime 1.01, peach 1.20, blue 1.10); every
pair above replaces that with a fill and an ink.

**Surfaces (D1, approved 2026-12-07):** Inventory item cards are white (`surface`) with a 1px
`line` hairline (an inset ring, so card size is unchanged) on the ivory canvas; sage stays for
supporting surfaces (Today's "Check first" rows, tips, the item hero, chips). Against white, every
status fill separates from the card (1.25–1.50). On sage surfaces "Not urgent" (sage on sage)
relies on its label alone; "Check first" never shows that status.

### Elevation

No shadows. Hierarchy comes from surface colour (ivory canvas → white raised → sage
supporting → forest hero) and the `line` hairline.

## Typography

Space Grotesk (display/headings) and Plus Jakarta Sans (body/labels), self-hosted.

| Token          | Size | Figma role             |
| -------------- | ---- | ---------------------- |
| `text-display` | 40   | Display                |
| `text-h1`      | 24   | Page title, wordmark   |
| `text-h2`      | 20   | Card/section titles    |
| `text-body`    | 16   | Body                   |
| `text-item`    | 15   | Item names             |
| `text-sm`      | 14   | Secondary text         |
| `text-label`   | 13   | Labels, links, chips   |
| `text-xs`      | 12   | Eyebrows, field labels |
| `text-2xs`     | 11   | Nav labels, meta       |

Rules:

- Space Grotesk only for page titles (`h1`), section/card titles (`h2`/`h3`), the hero
  count and empty-state titles. Everything dense — item rows, metadata, forms, info lists,
  badges, navigation — is Plus Jakarta Sans.
- Quantities, prices, dates and counts use `tabular-nums` so columns of figures align.
- The labelled-date line in item rows is `text-xs` (12px): it is the key fact on the row. On
  Reminders it is `text-label` (13px, semibold) and the category line is `text-xs` instead.
  11px (`text-2xs`) is for secondary meta only ("Added 3 d ago", nav labels, badges).

Corrections from Figma: one item name used Inter, the › chevrons used Roboto Mono, and
chips used Space Grotesk Light, which is outside the type spec. All now use the two brand
families. Typos fixed: "Diary" → Dairy, "Quanity" → Quantity.

## Spacing & radius

Spacing 8 / 16 / 24 / 32 (Tailwind `2/4/6/8`); page gutter 20px (`px-5`).
Radii: card 12 · panel 16 · hero 20 · field/button 10 · pills full.

## Icons

22 SVGs exported unchanged from Figma into `src/assets/icons/`, rendered as CSS masks so
they take `currentColor`. Two Figma icons were bright off-palette greens (#00FF00 arrow,
#14AE5C leaf); they now render in palette colours.
