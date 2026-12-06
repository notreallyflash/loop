# Design tokens

Source: Figma `Design System` page and hi-fi screens UI-01..03. Implemented in
`src/styles/index.css` (Tailwind v4 `@theme`).

## Colour

| Token               | Hex               | Source              | Use                                                      |
| ------------------- | ----------------- | ------------------- | -------------------------------------------------------- |
| `forest`            | #173D33           | Palette             | Brand, primary buttons, active nav, text on status fills |
| `lime`              | #D9F06A           | Palette             | Accent, "Use today" fill, hero eyebrow                   |
| `ivory`             | #F7F6F0           | Palette             | Page background                                          |
| `sage`              | #DCE9DF           | Palette             | Cards, chips                                             |
| `charcoal`          | #26332D           | Palette             | Headings, body                                           |
| `line`              | #E5E8E3           | UI-02               | Dividers                                                 |
| `peach`             | #F4CBA8           | UI-02               | "Expiring soon" fill                                     |
| `sky`               | #C9DFEF           | UI-02               | "Not urgent" fill                                        |
| `muted`             | #5F6862           | **Fix**             | Replaces #737B75 / #87918A                               |
| `rose` / `rose-ink` | #F6DCD6 / #8C2F23 | **Added, approved** | "Date passed" status only                                |

### Contrast fixes (WCAG AA = 4.5:1 for small text)

| Figma usage                              | Ratio | Fix                      | New ratio |
| ---------------------------------------- | ----- | ------------------------ | --------- |
| Lime text on sage ("Use today")          | 1.01  | Lime fill + forest text  | 9.49      |
| Peach text on sage ("Expires in 2 days") | 1.20  | Peach fill + forest text | 7.97      |
| Blue text on sage ("Expires in 6 days")  | 1.10  | Sky fill + forest text   | 8.73      |
| #737B75 on sage                          | 3.48  | `muted` #5F6862          | 4.60      |
| #87918A nav labels on ivory              | 3.01  | `muted` #5F6862          | > 4.6     |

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
