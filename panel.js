/*!
 * Equipment Estimator — drop-in widget for CapyCalc.
 *
 * Usage:
 *   <div class="panel" id="panel-equipment-estimator"></div>
 *   <button class="nav-item" onclick="showPanel('equipment-estimator',this)">⚒ Equipment</button>
 *   <link rel="stylesheet" href="panel.css">
 *   <script src="panel.js"></script>
 *
 * Layout: Steps + Ladder hybrid. "What to do" steps on the left,
 * "Where you stand" tier ladder on the right, editable inventory grid
 * at the bottom. Math is unchanged from the source-sheet model.
 *
 * MIT licensed. Math verified against
 * https://docs.google.com/spreadsheets/d/1gPBaTFWlLP-wtE8nlwoYyOubfulPGNYP3qw4JW4LT5I
 */
(function () {
  'use strict';

  // ── Cost table (cumulative Epic-equivalents) ───────────────────────────
  const TIERS = [
    { id: 'epic', name: 'Epic',         rarity: 'epic',      exact: 1,  other: 0,   total: 1   },
    { id: 'e1',   name: 'Epic +1',      rarity: 'epic',      exact: 1,  other: 1,   total: 2   },
    { id: 'e2',   name: 'Epic +2',      rarity: 'epic',      exact: 1,  other: 3,   total: 4   },
    { id: 'l0',   name: 'Legendary',    rarity: 'legendary', exact: 3,  other: 9,   total: 12  },
    { id: 'l1',   name: 'Legendary +1', rarity: 'legendary', exact: 3,  other: 21,  total: 24  },
    { id: 'l2',   name: 'Legendary +2', rarity: 'legendary', exact: 3,  other: 33,  total: 36  },
    { id: 'l3',   name: 'Legendary +3', rarity: 'legendary', exact: 6,  other: 42,  total: 48  },
    { id: 'm0',   name: 'Mythic',       rarity: 'mythic',    exact: 18, other: 126, total: 144 },
    { id: 'm1',   name: 'Mythic +1',    rarity: 'mythic',    exact: 18, other: 270, total: 288 },
    { id: 'm2',   name: 'Mythic +2',    rarity: 'mythic',    exact: 18, other: 414, total: 432 },
    { id: 'm3',   name: 'Mythic +3',    rarity: 'mythic',    exact: 18, other: 558, total: 576 },
    { id: 'm4',   name: 'Mythic +4',    rarity: 'mythic',    exact: 18, other: 702, total: 720 },
  ];
  const TIER_BY_ID = Object.create(null);
  for (const t of TIERS) TIER_BY_ID[t.id] = t;

  const TIER_TEXT_CLASS = {
    epic:      'qual-epic',
    legendary: 'qual-legendary',
    mythic:    'qual-mythic',
  };
  const RARITY_DOT_CLASS = {
    epic:      'epic',
    legendary: 'legendary',
    mythic:    'mythic',
  };

  function clampCount(n) {
    const v = Number(n);
    if (!Number.isFinite(v) || v < 0) return 0;
    return Math.floor(v);
  }

  function compute(inventory, targetId) {
    const target = TIER_BY_ID[targetId];
    if (!target) throw new Error('Unknown tier: ' + targetId);

    const inv = inventory || {};
    let exactMats = 0, otherMats = 0, totalMats = 0;
    for (const t of TIERS) {
      const slot = inv[t.id] || {};
      const ex = clampCount(slot.exact);
      const ot = clampCount(slot.other);
      exactMats += ex * t.exact;
      otherMats += ex * t.other;
      otherMats += ot * t.total;
      totalMats += (ex + ot) * t.total;
    }

    const exactNeed = target.exact;
    const otherNeed = target.other;
    const exactShort = Math.max(0, exactNeed - exactMats);
    const exactSurplus = Math.max(0, exactMats - exactNeed);
    const otherShort = Math.max(0, otherNeed - otherMats - exactSurplus);

    return { target, exactNeed, otherNeed, exactMats, otherMats, totalMats, exactShort, otherShort, exactSurplus };
  }

  function fmt(n) { return n.toLocaleString('en-US'); }

  // ── Item-equivalent decompositions ────────────────────────────────────
  function decomposeExact(mats) {
    if (mats <= 0) return [];
    const byExact = new Map();
    for (const t of TIERS) {
      if (t.exact > 0 && mats >= t.exact && mats % t.exact === 0) {
        const cur = byExact.get(t.exact);
        if (!cur || cur.total > t.total) byExact.set(t.exact, t);
      }
    }
    const sortedDesc = [...byExact.values()].sort((a, b) => b.exact - a.exact);
    const top = sortedDesc.slice(0, 2).map((t) => (mats / t.exact) + ' ' + t.name);
    const epicBaseline = mats + ' Epic';
    if (!top.includes(epicBaseline)) top.push(epicBaseline);
    return top;
  }

  function decomposeOther(mats, target) {
    if (mats <= 0) return '';
    const baseTier = (target.rarity === 'mythic')    ? TIER_BY_ID.m0
                   : (target.rarity === 'legendary') ? TIER_BY_ID.l0
                   : TIER_BY_ID.epic;
    const unit = baseTier.total;
    const unitName = baseTier.name;

    const parts = [];
    let rem = mats;
    const count = Math.floor(rem / unit);
    if (count > 0) { parts.push(count + ' ' + unitName); rem -= count * unit; }
    if (rem > 0) {
      if (target.rarity === 'mythic') {
        const l = Math.floor(rem / 12);
        if (l > 0) { parts.push(l + ' Legendary'); rem -= l * 12; }
      }
      if (rem > 0) parts.push(rem + ' Epic');
    }
    return parts.join(' + ');
  }

  function highestCovered(inv) {
    const valid = TIERS.filter((t) => t.id !== 'epic');
    for (let i = valid.length - 1; i >= 0; i--) {
      const r = compute(inv, valid[i].id);
      if (r.exactShort === 0 && r.otherShort === 0) return valid[i];
    }
    return null;
  }

  // ── Step plan ──────────────────────────────────────────────────────────
  // Full merge path from base Epic up to the target tier. One step per
  // tier transition, derived from the cost-table delta. Recipes spell
  // out the items consumed at each step.
  // Recipes recommend the EFFICIENT path: same-item items are precious
  // (you need 18 same-item Epic-equivalents to ever produce a Mythic
  // of your target weapon, and each "merge two same-items" costs you
  // 1 same-credit converted to other-credit). So within-tier upgrades
  // always recommend an OTHER-item as fodder; tier-promotion steps
  // (l0, m0) require same-item by game rule.
  const STEP_DEFS = {
    e1: { title: 'Forge Epic +1',
          recipe: 'Merge 1 same-item Epic + 1 other-item Epic into 1 Epic +1. Avoid combining two same-item Epics — that wastes 1 of your 18 needed for Mythic.' },
    e2: { title: 'Forge Epic +2',
          recipe: 'Merge 1 same-item Epic +1 + 1 other-item Epic +1 into 1 Epic +2.' },
    l0: { title: 'Forge base Legendary',
          recipe: 'Combine 3 same-item Epic +2s into 1 base Legendary (tier promotion — same-item only, no substitution).' },
    l1: { title: 'Upgrade Legendary → Legendary +1',
          recipe: 'Sacrifice 1 other-item base Legendary into your base Legendary.' },
    l2: { title: 'Upgrade Legendary +1 → Legendary +2',
          recipe: 'Sacrifice 1 other-item base Legendary into your Legendary +1. Higher plus-level fodder overshoots the recipe cost.' },
    l3: { title: 'Upgrade Legendary +2 → Legendary +3',
          recipe: 'Add 1 same-item Legendary to your same-item Legendary +2 (sub-tier promotion needs same-item).' },
    m0: { title: 'Forge base Mythic',
          recipe: 'Combine 3 same-item Legendary +3s into 1 base Mythic (tier promotion — same-item only, no substitution).' },
    m1: { title: 'Upgrade Mythic → Mythic +1',
          recipe: 'Sacrifice 1 other-item base Mythic into your base Mythic.' },
    m2: { title: 'Upgrade Mythic +1 → Mythic +2',
          recipe: 'Sacrifice 1 other-item base Mythic into your Mythic +1. Higher plus-level Mythics overshoot the recipe cost.' },
    m3: { title: 'Upgrade Mythic +2 → Mythic +3',
          recipe: 'Sacrifice 1 other-item base Mythic into your Mythic +2.' },
    m4: { title: 'Upgrade Mythic +3 → Mythic +4',
          recipe: 'Sacrifice 1 other-item base Mythic into your Mythic +3.' },
  };

  function getSteps(target) {
    // Walk every tier transition from Epic +1 up to the target,
    // inclusive. Epic itself is the base (drops, not a forge step).
    const targetIdx = TIERS.findIndex((t) => t.id === target.id);
    return TIERS.slice(1, targetIdx + 1).map((t) => ({
      id: t.id,
      title: STEP_DEFS[t.id].title,
      recipe: STEP_DEFS[t.id].recipe,
      tier: t,
    }));
  }

  // ── Per-step recipe inputs ────────────────────────────────────────────
  // What each step consumes, denominated in physical items at the
  // prerequisite tier. `same` = same-item copies of the target weapon.
  // `other` = items of any DIFFERENT weapon at the same tier. The two
  // counts are strict: within-tier upgrades demand exactly 1 same +
  // 1 other (combining two same-items is wasteful — it converts a
  // same-credit to an other-credit). Tier-promotion steps (l0, m0)
  // demand 3 same-item items; the sub-promotion step (l3) demands
  // 1 same-item L+2 base + 1 same-item Legendary fodder.
  const STEP_INPUTS = {
    e1: [{ tier: 'epic', same: 1, other: 1 }],
    e2: [{ tier: 'e1',   same: 1, other: 1 }],
    l0: [{ tier: 'e2',   same: 3, other: 0 }],
    l1: [{ tier: 'l0',   same: 1, other: 1 }],
    // Within-tier upgrades past +1: base sits at the current tier; the
    // fodder is one BASE Legendary/Mythic (mat-optimal — feeding higher
    // plus-levels overshoots the cost-table delta).
    l2: [{ tier: 'l1',   same: 1, other: 0 }, { tier: 'l0', same: 0, other: 1 }],
    l3: [{ tier: 'l2',   same: 1, other: 0 }, { tier: 'l0', same: 1, other: 0 }],
    m0: [{ tier: 'l3',   same: 3, other: 0 }],
    m1: [{ tier: 'm0',   same: 1, other: 1 }],
    m2: [{ tier: 'm1',   same: 1, other: 0 }, { tier: 'm0', same: 0, other: 1 }],
    m3: [{ tier: 'm2',   same: 1, other: 0 }, { tier: 'm0', same: 0, other: 1 }],
    m4: [{ tier: 'm3',   same: 1, other: 0 }, { tier: 'm0', same: 0, other: 1 }],
  };

  function hasSameItemAtOrAboveTier(inv, tier) {
    const idx = TIERS.findIndex((t) => t.id === tier.id);
    for (let i = idx; i < TIERS.length; i++) {
      if ((inv[TIERS[i].id]?.exact || 0) > 0) return true;
    }
    return false;
  }

  // Highest tier where the user actually owns a same-item — including
  // the base Epic, which isn't a forge step but IS where the user
  // stands when they only have drops. Used to label "at <tier>" in
  // the step summary so the BASE EPIC starting state is visible.
  function highestSameItemTier(inv) {
    for (let i = TIERS.length - 1; i >= 0; i--) {
      if ((inv[TIERS[i].id]?.exact || 0) > 0) return TIERS[i];
    }
    return null;
  }

  // What is the user still missing to forge this step optimally?
  // Returns a human-readable string ("1 more other-item Epic"), or
  // '' if they have the recommended items in inventory.
  function missingForStep(stepId, inv) {
    const inputs = STEP_INPUTS[stepId] || [];
    const parts = [];
    for (const inp of inputs) {
      const slot = inv[inp.tier] || { exact: 0, other: 0 };
      const tier = TIER_BY_ID[inp.tier];
      const missingSame  = Math.max(0, (inp.same  || 0) - slot.exact);
      const missingOther = Math.max(0, (inp.other || 0) - slot.other);
      if (missingSame > 0)  parts.push(missingSame  + ' more same-item ' + tier.name);
      if (missingOther > 0) parts.push(missingOther + ' more other-item ' + tier.name);
    }
    return parts.join(' + ');
  }

  function stepStatuses(steps, inv) {
    // Three states beyond 'done': the first undone step is 'next';
    // any further step whose tier sits at or below the user's chain
    // reach (the highest tier they could fully forge given current
    // raw mats) is 'ready' — they can chain to it without farming
    // more drops. Beyond the chain reach, steps are 'locked'.
    const annotated = steps.map((step) => {
      const isDone = hasSameItemAtOrAboveTier(inv, step.tier);
      return Object.assign({}, step, { isDone });
    });
    const firstUndoneIdx = annotated.findIndex((s) => !s.isDone);
    const reach = highestCovered(inv);
    const reachIdx = reach ? TIERS.findIndex((t) => t.id === reach.id) : -1;
    return annotated.map((s, i) => {
      if (s.isDone) return Object.assign({}, s, { status: 'done', inReach: true });
      const stepTierIdx = TIERS.findIndex((t) => t.id === s.tier.id);
      const inReach = stepTierIdx <= reachIdx;
      let status;
      if (i === firstUndoneIdx)        status = 'next';
      else if (inReach)                 status = 'ready';
      else                              status = 'locked';
      return Object.assign({}, s, { status, inReach });
    });
  }

  // ── Unique ids for multi-mount safety ──────────────────────────────────
  let _eeInstance = 0;

  // ── Markup template ────────────────────────────────────────────────────
  function panelHTML(uid) {
    const targetId = 'ee-target-' + uid;
    return [
      '<div class="page-title">Equipment Estimator</div>',
      '<div class="page-sub">',
        'Two rules. <strong>Same-item copies</strong> = drops of the specific weapon or armor; no substitution. ',
        '<strong>Any-item fodder</strong> = any other Epic-tier-or-higher items, tier-locked at each merge. ',
        '<a href="https://docs.google.com/spreadsheets/d/1gPBaTFWlLP-wtE8nlwoYyOubfulPGNYP3qw4JW4LT5I" target="_blank" rel="noopener">Math from the source sheet</a>.',
      '</div>',

      // Top row: target + 2 stat cards
      '<div class="sec-hdr"><span>Target</span></div>',
      '<div class="ee-top">',
        '<div class="ee-stat ee-target">',
          '<div class="ee-stat-h">Goal</div>',
          '<label for="', targetId, '" class="ee-vh">You want</label>',
          '<select id="', targetId, '" data-ee="target"></select>',
        '</div>',
        '<div class="ee-stat" data-ee="result-exact">',
          '<div class="ee-stat-h">Items of the same type still needed</div>',
          '<div class="ee-stat-v" data-ee="exact-need">0</div>',
          '<div class="ee-stat-e" data-ee="exact-hint"></div>',
        '</div>',
        '<div class="ee-stat" data-ee="result-other">',
          '<div class="ee-stat-h">Items of any other type still needed</div>',
          '<div class="ee-stat-v" data-ee="other-need">0</div>',
          '<div class="ee-stat-e" data-ee="other-hint"></div>',
        '</div>',
      '</div>',

      // Single progress bar — % of total raw-mat budget the user has
      // accumulated toward the target (same-pool capped at need, other-
      // pool capped at need with same-surplus spillover).
      '<div class="ee-progress">',
        '<div class="ee-progress-bar"><div class="ee-progress-fill" data-ee="progress-fill"></div></div>',
        '<div class="ee-progress-meta">',
          '<span class="ee-progress-pct" data-ee="progress-pct">0%</span>',
          '<span class="ee-progress-lbl" data-ee="progress-lbl">to goal</span>',
        '</div>',
      '</div>',

      '<div class="ee-toptip" data-ee="overshoot" hidden></div>',

      // Side-by-side on desktop, stacked on mobile (inventory first so
      // the user enters data, then sees the plan below).
      '<div class="ee-grid">',
        '<div class="ee-grid-inv">',
          '<div class="sec-hdr"><span>Your inventory</span><span class="ee-hint">how many you own at each tier — same type vs any other type</span></div>',
          '<div class="ee-inv-hint" data-ee="inv-hint" hidden></div>',
          '<div class="ee-inv">',
            '<div class="ee-inv-grid" data-ee="inv-grid"></div>',
            '<div class="ie-btn-row">',
              '<button class="ie-btn ie-btn-secondary" data-ee="reset">Reset inventory</button>',
            '</div>',
          '</div>',
        '</div>',
        '<div class="ee-grid-steps">',
          '<div class="sec-hdr"><span>What to do</span><span class="ee-hint" data-ee="steps-summary"></span></div>',
          '<div class="ee-steps" data-ee="steps"></div>',
        '</div>',
      '</div>',

      // Cost reference + math model (collapsed by default)
      '<details class="ee-details">',
        '<summary>Cost reference & math model</summary>',
        '<div class="results-wrap">',
          '<table class="rt">',
            '<thead><tr>',
              '<th>Tier</th>',
              '<th class="rc">Same-type items</th>',
              '<th class="rc">Other items</th>',
              '<th class="rc">Total items</th>',
            '</tr></thead>',
            '<tbody data-ee="cost-body"></tbody>',
          '</table>',
        '</div>',
        '<div class="ee-prose-pad">',
          '<p class="ee-prose">Each item at tier <em>X</em> carries <code>same[X]</code> same-type Epic copies + <code>other[X]</code> other-type Epic copies in its merge history. A same-type item contributes to both pools; an other-type item contributes its full <code>total[X]</code> to the other pool only.</p>',
          '<p class="ee-prose">The target\'s same-type requirement is only satisfied by same-type items. Surplus same-type items spill into the other pool as filler. Per game rule, same-tier fodder is required at each within-tier upgrade — Mythic cannot downgrade to Legendary, Legendary cannot downgrade to Epic.</p>',
        '</div>',
      '</details>',
    ].join('');
  }

  // ── Helpers to build inventory rows / cost table rows ──────────────────
  function tierCellContent(t) {
    const dot = document.createElement('span');
    dot.className = 'qual-dot ' + RARITY_DOT_CLASS[t.rarity];
    const text = document.createElement('span');
    text.className = TIER_TEXT_CLASS[t.rarity];
    text.textContent = t.name;
    const frag = document.createDocumentFragment();
    frag.appendChild(dot);
    frag.appendChild(document.createTextNode(' '));
    frag.appendChild(text);
    return frag;
  }

  function init(root) {
    if (!root) return;
    if (root.dataset.eeInitialized === '1') return;
    root.dataset.eeInitialized = '1';
    root.classList.add('ee-panel');

    const uid = ++_eeInstance;
    root.innerHTML = panelHTML(uid);

    const q = (sel) => root.querySelector(sel);
    const qa = (sel) => Array.from(root.querySelectorAll(sel));

    // Target dropdown. Default to Mythic — the canonical goal — and let
    // the step list walk the user through the full path up from Epic.
    const targetSel = q('[data-ee="target"]');
    for (const t of TIERS.slice(1)) {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.name;
      targetSel.appendChild(opt);
    }
    targetSel.value = 'm0';

    // Inventory grid: 3 rarity columns (Epic | Legendary | Mythic), tiers
    // flowing top-to-bottom within each column. Each row: tier label + same
    // input + any-other input. The "same | any other" labels live in each
    // column's sub-header rather than repeated on every row.
    const invGrid = q('[data-ee="inv-grid"]');
    const RARITIES = [
      { id: 'epic',      label: 'Epic tier'      },
      { id: 'legendary', label: 'Legendary tier' },
      { id: 'mythic',    label: 'Mythic tier'    },
    ];
    for (const rarity of RARITIES) {
      const col = document.createElement('div');
      col.className = 'ee-inv-col';

      const head = document.createElement('div');
      head.className = 'ee-inv-col-h';
      head.textContent = rarity.label;
      col.appendChild(head);

      const sub = document.createElement('div');
      sub.className = 'ee-inv-col-sub';
      sub.innerHTML = '<span></span><span>Same</span><span>Any other</span>';
      col.appendChild(sub);

      for (const t of TIERS.filter((x) => x.rarity === rarity.id)) {
        const row = document.createElement('div');
        row.className = 'ee-inv-row';
        row.dataset.id = t.id;

        const lbl = document.createElement('div');
        lbl.className = 'ee-inv-label';
        lbl.appendChild(tierCellContent(t));
        row.appendChild(lbl);

        ['exact', 'other'].forEach((bucket) => {
          const cell = document.createElement('div');
          cell.className = 'ee-inv-cell';

          const minus = document.createElement('button');
          minus.type = 'button';
          minus.className = 'ee-inv-step';
          minus.textContent = '−';
          minus.dataset.step = '-1';
          minus.setAttribute('aria-label', 'Decrease ' + t.name + ' ' + (bucket === 'exact' ? 'same-type' : 'any-other-type'));

          const input = document.createElement('input');
          input.type = 'number';
          input.className = 'num';
          input.min = '0';
          input.step = '1';
          input.value = '0';
          input.dataset.id = t.id;
          input.dataset.bucket = bucket;
          input.setAttribute('aria-label', t.name + ' — ' + (bucket === 'exact' ? 'same-type items' : 'any-other-type items'));

          const plus = document.createElement('button');
          plus.type = 'button';
          plus.className = 'ee-inv-step';
          plus.textContent = '+';
          plus.dataset.step = '1';
          plus.setAttribute('aria-label', 'Increase ' + t.name + ' ' + (bucket === 'exact' ? 'same-type' : 'any-other-type'));

          cell.appendChild(minus);
          cell.appendChild(input);
          cell.appendChild(plus);
          row.appendChild(cell);
        });

        col.appendChild(row);
      }

      invGrid.appendChild(col);
    }

    // Cost reference rows
    const costBody = q('[data-ee="cost-body"]');
    for (const t of TIERS) {
      const tr = document.createElement('tr');
      const tdName = document.createElement('td');
      tdName.className = 'rl';
      tdName.appendChild(tierCellContent(t));
      const tdExact = document.createElement('td'); tdExact.className = 'rc'; tdExact.textContent = fmt(t.exact);
      const tdOther = document.createElement('td'); tdOther.className = 'rc'; tdOther.textContent = fmt(t.other);
      const tdTotal = document.createElement('td'); tdTotal.className = 'rc'; tdTotal.textContent = fmt(t.total);
      tr.appendChild(tdName); tr.appendChild(tdExact); tr.appendChild(tdOther); tr.appendChild(tdTotal);
      costBody.appendChild(tr);
    }

    // ── Read inventory ─────────────────────────────────────────────────
    function readInventory() {
      const inv = {};
      for (const t of TIERS) inv[t.id] = { exact: 0, other: 0 };
      qa('.ee-inv-row input.num').forEach((el) => {
        inv[el.dataset.id][el.dataset.bucket] = clampCount(el.value);
      });
      return inv;
    }

    // ── Render: top stats, steps, ladder ────────────────────────────────
    function render() {
      const inv = readInventory();
      const targetId = targetSel.value;
      const r = compute(inv, targetId);

      // Top stats — when met, show "✓ have N of M (in raw mats)" so the
      // user sees we have enough drops, but the wording doesn't claim
      // the merges are done. When short, show what's still missing as
      // an item-form decomposition.
      const exactEq = decomposeExact(r.exactShort);
      if (r.exactShort === 0) {
        q('[data-ee="exact-need"]').innerHTML =
          '<span class="ee-met-mark">✓</span> have ' + fmt(r.exactMats) + ' of ' + fmt(r.exactNeed);
        q('[data-ee="exact-hint"]').textContent =
          r.exactSurplus > 0
            ? 'Enough same-type drops — ' + fmt(r.exactSurplus) + ' will spill into the other-type pool when merged.'
            : 'Exactly enough same-type drops. Perform the merges below.';
      } else {
        q('[data-ee="exact-need"]').textContent = exactEq[0];
        const alt = exactEq.slice(1).filter(Boolean);
        q('[data-ee="exact-hint"]').textContent =
          (alt.length ? 'or ' + alt.join(', or ') + ' — ' : '') + 'all of THIS weapon. Drops only.';
      }

      if (r.otherShort === 0) {
        const eff = r.otherMats + r.exactSurplus;
        q('[data-ee="other-need"]').innerHTML =
          '<span class="ee-met-mark">✓</span> have ' + fmt(eff) + ' of ' + fmt(r.otherNeed);
        q('[data-ee="other-hint"]').textContent =
          r.exactSurplus > 0
            ? fmt(r.otherMats) + ' direct + ' + fmt(r.exactSurplus) + ' from same-type surplus.'
            : 'Enough other-type drops to fuel every within-tier upgrade.';
      } else {
        q('[data-ee="other-need"]').textContent = decomposeOther(r.otherShort, r.target);
        q('[data-ee="other-hint"]').textContent = 'of any item type (Mythic upgrades need Mythic-tier fodder; Legendary needs Legendary; etc.).';
      }
      q('[data-ee="result-exact"]').classList.toggle('zero', r.exactShort === 0);
      q('[data-ee="result-other"]').classList.toggle('zero', r.otherShort === 0);

      // Overshoot banner
      const overshootEl = q('[data-ee="overshoot"]');
      if (r.exactShort === 0 && r.otherShort === 0) {
        const top = highestCovered(inv);
        if (top && top.id !== r.target.id && top.total > r.target.total) {
          overshootEl.innerHTML = 'Your inventory already covers <strong>' + top.name + '</strong> for this item. Change the target above to push further.';
          overshootEl.removeAttribute('hidden');
        } else {
          overshootEl.setAttribute('hidden', '');
        }
      } else {
        overshootEl.setAttribute('hidden', '');
      }

      // Steps
      const steps = stepStatuses(getSteps(r.target), inv);
      const stepsEl = q('[data-ee="steps"]');
      stepsEl.textContent = '';

      const doneCount = steps.filter((s) => s.status === 'done').length;
      const nextStep = steps.find((s) => s.status === 'next');
      // "Chainable" = steps the user can perform RIGHT NOW from raw
      // mats. Always includes 'ready' steps; only includes 'next' if
      // it's actually in reach (with empty inventory the next step
      // is still 'next' as a sequence position but isn't doable yet).
      const chainable = steps.filter((s) => s.status === 'ready' || (s.status === 'next' && s.inReach)).length;
      // "at <tier>" reflects the user's actual standing — derived from
      // the highest tier they own a same-item at (including base Epic),
      // not from how many forge steps are done. Owning Epic drops with
      // nothing forged yet is still "at Epic".
      const atTier = highestSameItemTier(inv);
      const summaryBits = [
        steps.length + ' step' + (steps.length > 1 ? 's' : ''),
        atTier ? 'at ' + atTier.name : 'no items yet',
        doneCount + ' done',
      ];
      if (chainable > 0)                     summaryBits.push(chainable + ' chainable');
      else if (doneCount === steps.length)   summaryBits.push('target reached');
      q('[data-ee="steps-summary"]').textContent = summaryBits.join(' · ');

      steps.forEach((step, i) => {
        const node = document.createElement('div');
        // The tier-rarity class drives the per-rarity accent color so
        // each step's marker, border, and pill take on the rarity hue
        // (Epic purple, Legendary gold, Mythic red) for the next/ready
        // states. done/locked stay neutral.
        node.className = 'ee-step ' + step.status + ' ee-r-' + step.tier.rarity;
        const marker = document.createElement('div');
        marker.className = 'ee-step-marker';
        marker.textContent =
            step.status === 'done' ? '✓'
          : String(i + 1);
        const body = document.createElement('div');
        body.className = 'ee-step-body';
        const head = document.createElement('div');
        head.className = 'ee-step-head';
        const title = document.createElement('div');
        title.className = 'ee-step-title';
        title.textContent = step.title;
        const pill = document.createElement('div');
        pill.className = 'ee-step-pill';
        pill.textContent =
            step.status === 'done'  ? 'Done'
          : step.status === 'next'  ? 'Do this next'
          : step.status === 'ready' ? 'Chainable'
          : 'Need drops';
        head.appendChild(title); head.appendChild(pill);
        const recipe = document.createElement('div');
        recipe.className = 'ee-step-recipe';
        recipe.textContent = step.recipe;
        body.appendChild(head); body.appendChild(recipe);

        // For the NEXT step, point at the specific items the user still
        // needs to perform THIS merge (not cumulative tier-level shortfall).
        if (step.status === 'next') {
          const ask = document.createElement('div');
          ask.className = 'ee-step-ask';
          const missing = missingForStep(step.id, inv);
          ask.textContent = missing
            ? '→ To do this next: get ' + missing + '.'
            : '→ You have the items — perform the merge in-game, then increase the next-tier inventory below.';
          body.appendChild(ask);
        }

        node.appendChild(marker); node.appendChild(body);
        stepsEl.appendChild(node);
      });

      // Inventory hint: point at the specific items the NEXT step needs.
      const invHintEl = q('[data-ee="inv-hint"]');
      if (nextStep) {
        const missing = missingForStep(nextStep.id, inv);
        if (missing) {
          invHintEl.innerHTML =
            'Next step needs: <strong>' + missing.replace(/\bsame-item\b/g, 'same-type').replace(/\bother-item\b/g, 'any-other-type') +
            '</strong>. Bump the matching cells below.';
          invHintEl.removeAttribute('hidden');
        } else {
          invHintEl.innerHTML = 'You have the items for the next step — perform the merge in-game, then bump the next-tier row.';
          invHintEl.removeAttribute('hidden');
        }
      } else {
        invHintEl.setAttribute('hidden', '');
      }

      // Progress bar — fraction of the target's total Epic-equivalent
      // budget the user has met. Same-pool capped at need (overflow
      // spills into the other pool via exactSurplus); other-pool
      // capped at need. Clamped to [0, 100].
      const usedExact = Math.min(r.exactMats, r.exactNeed);
      const exactSpill = Math.max(0, r.exactMats - r.exactNeed);
      const usedOther = Math.min(r.otherMats + exactSpill, r.otherNeed);
      const pct = Math.min(100, Math.round(((usedExact + usedOther) / r.target.total) * 100));
      q('[data-ee="progress-fill"]').style.width = pct + '%';
      q('[data-ee="progress-pct"]').textContent = pct + '%';
      q('[data-ee="progress-lbl"]').textContent = 'to ' + r.target.name;
    }

    function reset() {
      qa('.ee-inv-row input.num').forEach((el) => (el.value = 0));
      render();
    }

    targetSel.addEventListener('change', render);
    invGrid.addEventListener('input', render);
    // +/− buttons next to each inventory input. Event delegation finds
    // the input in the same .ee-inv-cell, clamps to ≥ 0, re-renders.
    invGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.ee-inv-step');
      if (!btn) return;
      const cell = btn.closest('.ee-inv-cell');
      const input = cell && cell.querySelector('input.num');
      if (!input) return;
      const delta = parseInt(btn.dataset.step, 10) || 0;
      const cur = clampCount(input.value);
      input.value = String(Math.max(0, cur + delta));
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    q('[data-ee="reset"]').addEventListener('click', reset);

    render();
  }

  function boot() {
    const root = document.getElementById('panel-equipment-estimator');
    if (root) init(root);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  window.EquipmentEstimator = { init, TIERS, compute, clampCount };
})();
