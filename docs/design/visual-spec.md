# CleanConnect SF visual spec and class-name contract

Owner: Sable. Builders: Kai (app, `public/`) and Ezra (console, `console/`). Use these class names exactly; ask Sable before adding a color, size or class.
Files: `public/css/tokens.css` (tokens), `public/css/app.css` (app components), `console/public/css/tokens.css` (identical copy), `console/public/css/console.css` (console components). Load order in HTML: `tokens.css` then `app.css` (or `console.css`). No fonts, no CDNs, no inline styles (CSP). Style hooks for dynamic values (rating width) use a class plus a data attribute set from JS via `element.style.setProperty` (CSSOM is allowed under `style-src 'self'`; inline `style=""` attributes in HTML are not).

## 1. Principles
- **Glass only on the navigation layer**: `.topbar`, `.tabbar`, `.sidenav`, `.sheet`, `.dialog`, `.toast`, `.console-bar`, `.approve-bar`. Always add the `glass` class to those elements. Content (cards, forms, text, tables) is solid.
- Never place body text or inputs directly on glass: sheets and dialogs wrap content in a solid `.sheet__body` / `.dialog__body`.
- Fallbacks are built in: solid surface without `backdrop-filter`, with `prefers-reduced-transparency`, and with `prefers-contrast: more`. Blur is never animated. Reduced motion shortens every duration to about 0 and stops shimmer and spinners.
- Color is never the only signal: pills have a shape, diffs have `+`/`-` markers, errors have a warning glyph, selected chips have a check.
- Dark mode follows `prefers-color-scheme`; no JS needed. `<meta name="color-scheme" content="light dark">` plus two `theme-color` metas (light `#0E7C86`, dark `#0E1418`, via `media="(prefers-color-scheme: dark)"`) are recommended; `manifest.theme_color` stays `#0E7C86`.
- Brand: `#0E7C86` is kept. White on it is 5.1:1, so it works as a button fill. As text on light surfaces it is darkened to `--color-brand-text` `#0A6169`; in dark mode text uses `#5CCBD5`.

## 2. Tokens (see `tokens.css`)
| Family | Names |
|---|---|
| Color | `--color-brand, -brand-hover, -brand-active, -on-brand, -brand-text, -brand-tint, -bg, -surface, -surface-2, -text, -text-2, -text-3, -border, -border-strong, -focus, -scrim, -success(-bg), -warning(-bg), -danger, -danger-fg, -danger-bg, -on-danger, -info(-bg), -neutral(-bg), -star, -diff-add(-bg), -diff-del(-bg)` |
| Glass | `--glass-bg, -glass-bg-solid, -glass-border, -glass-edge, -glass-blur (20px), -glass-saturate, -glass-text, -glass-text-2, -glass-brand, -glass-highlight` |
| Type | `--font-sans, --font-mono, --text-xs..2xl` (13/15/17/22/28/34 px in rem), `--weight-*`, `--leading-*` |
| Space | `--space-1..8` (4, 8, 12, 16, 20, 24, 32, 48 px) |
| Shape | `--radius-s/m/l/xl/pill` (8/12/16/24/999) |
| Elevation | `--shadow-1..3` |
| Motion | `--duration-fast/base/slow` (150/250/350 ms), `--ease-spring`, `--ease-standard` |
| Layout | `--target` 44px, `--bar-height` 56px, `--sidenav-width`, `--content-max`, `--safe-*` |

Use text colors only on their intended surfaces: `--color-text-3` is for meta/placeholder text; `--glass-*` text colors only on glass; `--color-danger-fg` (not `--color-danger`) for red text; `--color-danger` is a fill with `--color-on-danger` text.

## 3. Components

### App shell (`.app-shell`)
Classes: `.app-shell`, `.app-shell--public`, `.skip-link`, `.topbar.glass` (`__brand`, `__title`, `__actions`), `.tabbar.glass` (`__item`), `.sidenav.glass` (`__item`), `.app-main`.
Behavior: below 52rem a sticky top bar and a floating bottom tab bar (3 to 5 items, `<nav aria-label>`); from 52rem the tab bar hides and the side nav shows. Current page: `aria-current="page"`. `.app-main` already pads for the tab bar and safe areas. One `h1` per view inside `.app-main`. Put the offline banner above `.topbar`.
```html
<body><a class="skip-link" href="#main">Skip to content</a>
<div class="app-shell">
  <div class="banner banner--offline" role="status" hidden>You are offline. Showing saved data.</div>
  <header class="topbar glass"><a class="topbar__brand" href="/">CleanConnect SF</a>
    <div class="topbar__actions"><div class="lang-switch" role="group" aria-label="Language">
      <button aria-pressed="true" lang="en">EN</button><button aria-pressed="false" lang="es">ES</button></div></div></header>
  <nav class="sidenav glass" aria-label="Main"><a class="sidenav__item" href="/" aria-current="page">Home</a></nav>
  <main class="app-main" id="main" tabindex="-1"><h1>Find a cleaner</h1></main>
  <nav class="tabbar glass" aria-label="Main"><a class="tabbar__item" href="/" aria-current="page"><svg aria-hidden="true">...</svg>Home</a></nav>
</div>
```
States: tab item default, hover (sidenav), active (pressed tint), `aria-current`, focus-visible (3px ring).

### Buttons (`.btn`)
Variants: `.btn--primary`, `.btn` (secondary, default), `.btn--destructive`, `.btn--ghost`. Modifiers: `.btn--block`, `.btn--small`, `.btn--icon` (needs `aria-label`). Min 44x44. States: hover, active (scale 0.98, darker), focus-visible, `disabled`/`aria-disabled="true"` (flat grey), loading = `aria-busy="true"` (spinner appended, clicks ignored; keep the label text). One primary per screen; use `.sticky-cta` wrapper for a bottom primary action.
```html
<button class="btn btn--primary btn--block" type="submit">Book cleaning</button>
<button class="btn btn--primary" aria-busy="true">Booking...</button>
```

### Forms
Classes: `.field`, `.field__label`, `.field__hint`, `.field__error`, `.input`, `.select`, `.textarea`, `.check`, `.search`, `.form-error-summary`.
Error state: set `aria-invalid="true"` on the control (or `.field--error` on `.field`), put the message in `.field__error` with an id, link it via `aria-describedby`, and focus the first invalid control (or a `role="alert"` `.form-error-summary`). Inputs are 16px minimum so iOS does not zoom. Use real `autocomplete`, `inputmode`, allow paste.
```html
<div class="field field--error"><label class="field__label" for="email">Email</label>
  <input class="input" id="email" type="email" autocomplete="email" aria-invalid="true" aria-describedby="email-err">
  <p class="field__error" id="email-err">Enter an email like name@example.com.</p></div>
```

### Cards, cleaner card, avatar, price
Classes: `.card` (`--link`, `__title`, `__meta`, `__footer`), `.cleaner-card` (add to `.card`), `.cleaner-card__head`, `.avatar` (`--l`), `.price`, `.badges`. Make the whole card a link with `<a class="card card--link">` only when it holds no other interactive element; otherwise put the CTA as a `.btn`.
```html
<article class="card cleaner-card">
  <div class="cleaner-card__head"><img class="avatar" src="..." width="56" height="56" alt="">
    <div><h3 class="card__title">Maria S.</h3>
      <span class="rating" role="img" aria-label="4.8 out of 5, 126 reviews"><span class="rating__stars" data-rating="4.8"></span><span class="rating__value">4.8</span> (126)</span></div></div>
  <div class="badges"><span class="badge badge--success">Background check: verified</span><span class="badge badge--info">Speaks Spanish</span></div>
  <div class="card__footer"><span class="price">$38<small>/hr</small></span><a class="btn btn--primary" href="/cleaners/123">View profile</a></div>
</article>
```
Background check badges: verified = `badge--success`, pending = `badge--warning`, not verified/failed = `badge--neutral` (never hide the text).

### Rating stars
`.rating > .rating__stars + .rating__value`. Container gets `role="img"` and an `aria-label` with the number and count. JS sets the fill: `el.style.setProperty('--pct', (rating / 5 * 100) + '%')`. Default is 90%.

### Badges and booking status pills
Badges: `.badge` plus `--success|--warning|--danger|--info|--brand|--neutral`. Pills: `.pill.pill--requested|accepted|declined|in_progress|completed|cancelled`, text label always visible (`Requested`, `Accepted`...). Each has a different leading shape (dot, hollow ring, rounded square, diamond).
| Status | Look |
|---|---|
| requested | amber, dot |
| accepted | green, dot |
| declined | red, diamond |
| in_progress | blue, hollow ring |
| completed | green, rounded square |
| cancelled | red, diamond |

### Chips and filters
`.chips` (scrolling row) > `button.chip` with `aria-pressed="true|false"` (toggle) or `role="radio"` + `aria-checked`. Selected state shows a check mark and a tinted fill. 44px tall.

### List rows
`ul.list > li > a.list-row` (or `button.list-row`) with `.list-row__main` (`__title`, `__sub`) and optional `.list-row__chevron`. Rows are at least 56px tall.

### Tabs
`div.tabs[role=tablist] > button.tab[role=tab][aria-selected][aria-controls]`, panels `div.tabpanel[role=tabpanel]`. Arrow keys move between tabs (JS). Disabled: `disabled`.

### Sheets and dialogs
Use native `<dialog class="sheet glass">` + `showModal()` (focus trap and Esc built in; return focus to the trigger on close). Inside: `.sheet__handle`, `.sheet__body` (solid), `.sheet__title`, `.sheet__actions` (Cancel is always present; primary last). Bottom sheet below 40rem, centered card above. Destructive confirmations use `.btn--destructive` and say what will be lost.

### Toasts
Single `.toast-region[aria-live="polite"]` in the shell; append `.toast.glass` (`--success`, `--error`, optional `.toast__action`). Auto-dismiss after at least 6 s (never for errors with actions); errors that block progress should use `role="alert"` or an inline banner instead.

### Banners
`.banner` (info), `--offline` (full-width, `role="status"`, shown from the `offline` event), `--error`, `--success`, `--install` (install hint: solid card above the tab bar with text, an Install `.btn--primary.btn--small`, and a Dismiss `.btn--ghost.btn--small`; remember dismissal; iOS shows the Share > Add to Home Screen instructions as text).

### Empty states and skeletons
`.empty` (`__icon` SVG, `__title`, text, then one `.btn`). Skeletons: `.skeleton` plus `--text|--avatar|--card`, wrapped in a container with `aria-busy="true"`; hide from AT with `aria-hidden="true"`. Shimmer stops under reduced motion.

### Availability grid and time slots
`.avail` (7 columns) with `.avail__head` day labels and `button.avail__cell` days: `aria-pressed="true"` selected, `disabled` booked/unavailable (strikethrough, not color only), `.avail__cell--today`. Time slots: `.slots > button.chip`. Each cell's `aria-label` must have the full date ("Tuesday, March 4"). Provide the same selection via a plain date/time input as a fallback.

### Stat tiles
`.stats > .stat` with `.stat__label`, `.stat__value`, optional `.stat__delta` (`--down`). Put the label first in the DOM.

### Tables
`.table-wrap > table.table.table-cards`; every `td` has `data-label="Column name"`. Under 40rem rows become stacked cards with label/value pairs. Keep `<thead>` (hidden visually on mobile, still read by AT).

### Language switcher
`.lang-switch[role=group][aria-label]` with two `button[aria-pressed]` and `lang` attributes on each. Works on and off glass.

### Page helpers
`.hero`, `.section-title`, `.steps` (ordered list with numbered circles, for How It Works), `.review`, `.grid` (auto-fill card grid), `.stack`, `.row`, `.visually-hidden`, `.text-2`, `.text-3`.

## 4. Console components (`console.css`)
Shared classes with the same contract as above: `.btn*`, `.field*`, `.input`, `.textarea`, `.badge`, `.card`, `.banner`, `.toast`, `.empty`, `.skeleton`, `.glass`, `.visually-hidden`. Console-only:

| Component | Classes | States |
|---|---|---|
| Shell | `.console-shell`, `.console-bar.glass` (`__title`), `.console-main`, `.console-split` > `.console-split__side` + content | side column sticky from 60rem |
| Agent card | `button.agent-card` (`__head`, `__name`, `__role`, `__persona`), `.agent-grid` | `aria-pressed="true"` selected; `disabled` |
| Model badge | `.badge.badge--opus` / `--sonnet` / `--haiku` | text is the model name |
| Chat | `.chat[role=log]`, `.msg.msg--user` / `.msg--agent` / `.msg--error` / `.msg--streaming`, `.msg__who`, `.chat-form` | streaming adds a caret (static under reduced motion). Announce once on completion |
| Diff | `.diff` > `.diff__file` + `pre.diff__body` > `.diff__line.diff__line--add|del|ctx|hunk` each holding `.diff__num`, `.diff__mark`, code text | marker `+`/`-` drawn by CSS; deleted lines are also struck through |
| Proposals | `ul.proposals > li.proposal` (`__head`, `__check`, `__title`, `__meta`, `__verdicts`, `__flag`) | `aria-current="true"` selected |
| Verdicts | `.badge.badge--pass|fail|pending` | glyph + text ("Security: PASS") |
| Approve bar | `.approve-bar.glass` with the Approve `.btn--primary` | Approve `disabled` until security + QA PASS (also set `aria-describedby` explaining why) |
| Approve dialog | `dialog.dialog.glass > .dialog__body` + `.field` + `.input.input--code` + `.dialog__actions` | code input: `inputmode="numeric"`, `autocomplete="one-time-code"`, allow paste, `aria-invalid` on wrong code |
| Deploy counter | `.deploy-banner.deploy-banner--normal|--warning|--stop` with `__count` (e.g. "11 / 20"), `__text`, optional `.meter > span` | normal < 14, warning 14 to 19, stop at 20 and above; icon and text change, not only color |

```html
<section class="deploy-banner deploy-banner--warning" role="status">
  <span class="deploy-banner__count">14 / 20</span><span class="deploy-banner__text">Production deploys this month. Batch your changes.</span></section>
<div class="diff"><div class="diff__file"><span>public/css/app.css</span><span class="badge">+2 -1</span></div>
<pre class="diff__body"><code>
<span class="diff__line diff__line--del"><span class="diff__num">12</span><span class="diff__mark"></span><span>color: red;</span></span>
<span class="diff__line diff__line--add"><span class="diff__num">12</span><span class="diff__mark"></span><span>color: var(--color-text);</span></span>
</code></pre></div>
```
(Build each diff line as a `<span>` (grid) and keep the `<pre>` whitespace trimmed so line breaks come from the grid, not from newlines between spans: use `<div class="diff__body" role="group">` instead of `<pre>` if lines are separate blocks.)

## 5. Accessibility results
Run `node docs/design/contrast-check.mjs`. It checks 100 pairs in light and dark (text 4.5:1, UI and focus 3:1), glass text over worst-case pure white and pure black content plus the solid fallback, and that console tokens equal app tokens. Current result: all 100 pass. Notes:
- Glass opacity is 0.84, not lower, so brand text on glass reaches 4.5:1 even over black; going lower fails.
- Focus ring `#0058D0` (light) / `#7DB4FF` (dark), 3px, offset 2px, 3:1 or more on bg, surface and surface-2.
- If you add or change a color token, rerun the script; the tokens must stay literal values (no `var()`) for the script to parse them.
- Targets: all controls 44px minimum. Checkboxes are 24px inside a 44px `.check` row.
- Zoom: rem-based type, reflow at 320px (grids use `min()`), tables stack on mobile.

## 6. Performance notes
`app.css` is about 28 KB raw / 6 KB gzip (budget 50 KB). Only five fixed layers use `backdrop-filter` (top bar, tab bar or side nav, plus one open sheet and toasts); do not add `.glass` elsewhere, and do not nest glass in glass. No animated blur, no web fonts, no images in CSS.
