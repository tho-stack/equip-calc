# Inlining the Equipment Estimator into CapyCalc

Three pastes. No iframe, no postMessage. Theme switches automatically
because the widget uses your existing `:root` tokens.

> Math is verified end-to-end against the
> [source Google Sheet](https://docs.google.com/spreadsheets/d/1gPBaTFWlLP-wtE8nlwoYyOubfulPGNYP3qw4JW4LT5I).
> 79/79 Node smoketests pass.
> Confirmed against the working sheet: `Epic 15 exact / 1 other, Legendary 0 / 1 other, target Mythic → 3 / 113`.

---

## Step 1 — Drop the two assets in your tree

```
/css/panel.css      ← supplemental rules (rarity pills, target row, hints) scoped under .ee-panel
/js/panel.js        ← self-contained widget; math + UI; ~9 KB unminified, no deps
```

Both are MIT-licensed and require no build step.

## Step 2 — Add the panel container

Paste alongside the other `<div class="panel">…</div>` blocks in your
HTML:

```html
<div class="panel" id="panel-equipment-estimator"></div>
```

`panel.js` finds this id on `DOMContentLoaded`, injects the full panel
markup (page-title, target dropdown, "you still need" cards, inventory
table, cost reference, math model), and wires the events.

## Step 3 — Add a sidebar nav-item

Wire it into the same `.panel.active` tab-switcher you already use:

```html
<button class="nav-item" data-panel="equipment-estimator">⚒ Equipment</button>
```

(Pick whatever icon + label fits your nav style. The Equipment Estimator
sits naturally under your Tools group.)

## Step 4 — Load the CSS + JS

Near the end of `<body>`, after CapyCalc's existing scripts:

```html
<link rel="stylesheet" href="/css/panel.css">
<script src="/js/panel.js"></script>
```

Done. Hard-refresh, click the new sidebar item, and the panel renders.

---

## What's included

- **All math** — TIERS cost table, exact / other / total decomposition,
  spillover handling, input clamping. Pure JS, no dependencies.
- **All markup** — page-title, page-sub, target dropdown (12 tiers),
  result cards (live), inventory table (12 rows, 24 inputs), cost
  reference table, math-model prose.
- **All styling** — uses your existing CapyCalc classes: `page-title`,
  `page-sub`, `sec-hdr`, `wa-card`, `wa-card-body`, `wa-dropdown-row`,
  `wa-select`, `rt` + `th`/`td.rl`/`td.rc`, `fd-grid`, `fd-card`,
  `fd-hdr`, `fd-body`, `fd-val`, `fd-hint`. New additions (rarity
  pills, target-row highlight, the input styling for the inventory
  cells, math-model prose, button) are scoped under `.ee-panel` so
  they can't collide with anything you already have.

## What's NOT included

- No iframe, no postMessage, no theme-toggle button. The widget reads
  your existing tokens (`--bg`, `--bg2`, `--bg3`, `--bg4`, `--border`,
  `--border2`, `--text`, `--text2`, `--text3`, `--acc`, `--acc2`,
  `--acc3`, `--gold`, `--gold2`, `--gold3`) — your global theme toggle
  flips it for free.

## Re-mounting elsewhere

If you'd rather not use the auto-mount id, skip the
`<div class="panel" id="panel-equipment-estimator">` and call:

```js
EquipmentEstimator.init(document.querySelector('#my-container'));
```

The function is idempotent — calling it twice on the same element is
a no-op (it sets `data-ee-initialized="1"` after the first mount).

## Files in the bundle

| File | Required? | Purpose |
|---|---|---|
| `panel.js` | **yes** | The widget — math, UI, event wiring |
| `panel.css` | **yes** | Supplemental styles, scoped under `.ee-panel` |
| `snippet.html` | reference | The three paste snippets above, also as a file |
| `embed-demo.html` | reference | Open locally to preview the integrated look — mocks CapyCalc chrome around the widget |
| `INTEGRATION.md` | reference | This file |
| `README.md` | reference | Math model docs |
| `LICENSE` | — | MIT |

## Math model — short version

Each item at tier `X` embodies `exact[X]` exact mats + `other[X]` other
mats (cumulative from one Epic). For a chosen target tier:

```
exact_pool = Σ exact_count[X] × exact[X]
other_pool = Σ exact_count[X] × other[X]  +  Σ other_count[X] × total[X]

exact_short    = max(0, target.exact − exact_pool)
exact_surplus  = max(0, exact_pool − target.exact)
other_short    = max(0, target.other − other_pool − exact_surplus)
```

Surplus exact mats spill into the other pool because exact copies can
also serve as filler. Other items can only fill "other" slots.

## License

MIT. Take it, modify it, ship it.
