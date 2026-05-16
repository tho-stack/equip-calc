# Equipment Estimator

Single-page recreation of the
[Equipment Estimator Google Sheet](https://docs.google.com/spreadsheets/d/1gPBaTFWlLP-wtE8nlwoYyOubfulPGNYP3qw4JW4LT5I).
Given your inventory of an item across rarity tiers (Epic → Mythic +4), it tells
you how many more exact copies + other items you still need to forge a chosen
target tier.

## Files

| File | Purpose |
|---|---|
| `panel.js` | The widget — math, UI, event wiring. Auto-mounts on `#panel-equipment-estimator`. ~9 KB IIFE, no deps. |
| `panel.css` | Supplemental styles (rarity pills, target row, hints, math-model prose, buttons). Scoped under `.ee-panel`. |
| `snippet.html` | The three paste snippets — empty panel `<div>`, sidebar nav-item, asset includes. |
| `embed-demo.html` | Standalone preview. Open in any browser to see the widget inside a CapyCalc-shaped chrome before touching your codebase. |
| `INTEGRATION.md` | Step-by-step inline integration guide. |

## Preview locally

```sh
# Any static server works. From this directory:
python3 -m http.server 8765
# Open http://127.0.0.1:8765/embed-demo.html
```

## Math model

### Cost table (cumulative from one Epic)

| Tier         | Exact copies | Other Epic mats | Total |
|--------------|-------------:|----------------:|------:|
| Epic         |            1 |               0 |     1 |
| Epic +1      |            1 |               1 |     2 |
| Epic +2      |            1 |               3 |     4 |
| Legendary    |            3 |               9 |    12 |
| Legendary +1 |            3 |              21 |    24 |
| Legendary +2 |            3 |              33 |    36 |
| Legendary +3 |            6 |              42 |    48 |
| Mythic       |           18 |             126 |   144 |
| Mythic +1    |           18 |             270 |   288 |
| Mythic +2    |           18 |             414 |   432 |
| Mythic +3    |           18 |             558 |   576 |
| Mythic +4    |           18 |             702 |   720 |

### Inventory accounting

For each inventory line at tier `X`:

- An **exact** copy of your target item embodies `exact[X]` exact mats and `other[X]` other mats. Both contribute.
- An **other** item (a different item at tier X) contributes its entire `total[X]` to the other pool only — none of its substance is an exact copy of your target.

```
exact_pool = Σ exact_count[X] * exact[X]
other_pool = Σ exact_count[X] * other[X]  +  Σ other_count[X] * total[X]
```

### Requirement satisfaction

```
exact_short    = max(0, exact_need - exact_pool)
exact_surplus  = max(0, exact_pool - exact_need)
other_short    = max(0, other_need - other_pool - exact_surplus)
```

Surplus exact mats spill into the other bucket because exact copies are fungible
upgrade material (they can satisfy any slot — exact-or-other). Other items can
only ever satisfy "other" slots, because by definition they aren't exact copies.

### Confirmed against the working sheet

| Inventory | Target | Sheet says | Estimator says |
|---|---|---|---|
| `Epic 15/1`, `Leg 0/1` | Mythic | 3 / 113 | **3 / 113** ✓ |
