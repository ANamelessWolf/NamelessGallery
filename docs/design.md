# Design

The web and Android apps share one look: a dark "archive terminal". It is
black and graphite with a single orange accent. Corners are cut at an angle,
warning stripes and an orange slash mark sections, and small uppercase
"HUD" labels sit next to bold condensed titles. The mark is our own: an
orange slash next to the two-line NAMELESS / GALLERY wordmark. Third-party
logos, names or mottos are never used.

## Tokens

| Token | Value | Use |
| --- | --- | --- |
| `bg` | `#0A0B0E` | Page background |
| `surface` | `#121419` | Panels, cards, bars |
| `surface-2` | `#1A1D24` | Inputs, chips, hovered rows |
| `border` | `#2A2E37` | Panel and control borders |
| `text` | `#ECEDEF` | Body text |
| `muted` | `#8D919B` | Secondary text, HUD labels |
| `accent` | `#FF7A1A` | Active state, focus, primary action, section slash |
| `accent-soft` | accent at 12% | Background of active chips and panels |
| `ok` | `#3DDC84` | Online, done |
| `danger` | `#FF5A4E` | Errors, delete |

Fonts (bundled, never loaded from the internet): **Barlow Condensed** for
titles, section headings, counters and HUD labels; **Barlow** for body text.
Both are SIL Open Font License.

## Shapes and parts

- **Panel**: `surface`, 1px `border`, the bottom-right corner cut at 45°
  (10px). An active or hovered panel gets an orange border.
- **Section heading**: orange slash, uppercase condensed title, then a muted
  count or HUD label; actions on the right.
- **HUD label**: uppercase, 11–12px, letter-spacing 0.14em, `muted`.
- **Chip**: rounded rectangle (8px), `surface-2`, icon + label. When active
  it has an orange border, `accent-soft` background and orange text.
- **Stat tile**: panel with an orange icon, a big condensed number and a HUD
  label under it.
- **Status dot**: small square, `ok` when online, `danger` when offline.
- **Warning stripes**: orange 45° stripes, only as decoration in headers.
- **Navigation**: the active item is orange with a short orange bar under it.
  Bottom bar on phones, rail or top bar on wide screens.
- Photos keep their colors: no tint or overlay except a gradient where text
  sits on top.

## Where the parts live

| | Web | Android |
| --- | --- | --- |
| Tokens and fonts | `web/src/styles.scss` (CSS variables), fonts from `@fontsource` | `mobile/lib/core/theme.dart` (`Hud`, `buildTheme`), fonts in `mobile/assets/fonts` |
| Panel, section heading, HUD label, stat tile, status dot, stripes | Global classes `.panel` / `.card`, `.section-title`, `.hud`, `.stat`, `.dot`, `.stripes` | `mobile/lib/widgets/hud.dart` (`HudPanel`, `SectionHeader`, `HudLabel`, `StatTile`, `StatusDot`, `HazardStripes`) |
| Page header ("Archive /" over the title) | Global `.page-head` | App bar with `HudLabel` + condensed title |
| Mark | `shared/brand-mark.ts` | `BrandMark` in `hud.dart` |
| Icons | `shared/icon.ts` (line icons drawn for the app) | Material outlined icons |

## Status

Done in both apps: theme, mark and navigation; Search (kind chips with counts, filter chips, stat tiles, results count); Albums (cards with cover, count, date range and places; filter, sort, list view); Settings (status panel and grouped sections); the feed and album headers. The web Organize page uses the page header and panel titles.

The viewer, the map and the edit screens use the theme (colors, fonts, chips, buttons) without a layout of their own yet.

Not part of this look: app lock, cloud backup and archived albums from the first mockups.
