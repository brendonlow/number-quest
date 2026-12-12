/* Number Quest game: Build It! (type 'build'). Skill: money, equal sharing, fractions. The child BUILDS each answer by dragging.

   A round is 3 jobs in this order: PAY (drag coins onto a shop counter), SHARE (drag items onto plates so each gets the same),
   FRACTION (drag food pieces into the spaces of a tray). Each job has a one-line instruction with read-aloud, a work area,
   a tray and a big Check button (enabled once something is placed). A wrong Check is one mistake and a nudge that says what
   is there now and what is needed; the child adjusts and checks again. A right Check shows the number sentence, then Next.
   After job 3: api.complete({ mistakes }).

   ROUND DATA (what make(rng) returns, passed to mount as `round`):
   { island: 0|1|2,
     jobs: [
       { kind: 'pay', item: { emoji, name }, price: cents (multiple of 5), coins: [cents ...] (the coin types on offer),
         exactCount: number | null },     // island 2 only: the SMALLEST number of coins that can make the price
       { kind: 'share', emoji, itemName, itemNamePlural, groupName, groupNamePlural, groupEmoji,
         total, groups, perGroup, spare },   // perGroup = floor(total / groups), spare = total % groups
       { kind: 'fraction', food: 'brownie' | 'chocolate' | 'spacebar', num, den, spaces, need }   // need = num * spaces / den
     ] }
   Island 0: pay 30c-95c with 5c/10c/20c/50c; share 6-12 into 2 or 3 (exact); halves and quarters (spaces = den).
   Island 1: pay $1.05-$4.95 with all six coins; share 12-24 into 3, 4 or 5 (exact); thirds, fifths, eighths (spaces = den).
   Island 2: pay $1-$6 in exactly the fewest coins; share 10-24 into 3, 4 or 5 with spares left in the tray;
             equivalent fractions (spaces is a multiple of den: 1/2, 1/4, 3/4 of 8 and so on).

   TO ADD OR CHANGE A TEMPLATE: add an entry to PAY_ITEMS / SHARE_SETS (per island) or change the number ranges in
   makePay / makeShare / makeFraction. Take every random choice from rng. Keep the invariants above; the answers test
   (tests/build-answers.test.mjs) re-checks them. Instruction text comes from SQ.buildText (also used by the test).

   Every draggable carries the class bd-item (the shell's touch blocker relies on it).

   PHONES AND SMALL TABLETS (is-phone / is-short, see css/build.css): the share job solves its own layout from the room it has
   (fitSmall: item size 28..52px, groups in rows, a crowded group gets a wider or taller place, the tray holds all that remains in
   whole rows); the fraction job picks the neatest, biggest grid of spaces; pay is CSS only. Everything re-measures on resize, when a
   box changes size (a note appears) and on the window's sq:sizeclass event. The regular (iPad) sizing in fitRegular and fit is unchanged. */
(function () {
  'use strict';
  var SQ = window.SQ;

  /* =====================================================================
     helpers
     ===================================================================== */
  function money(c) { return SQ.maths.money(c); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function listNums(a) { return a.length < 2 ? String(a[0]) : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function minCoins(price, coins) {
    var best = [0], p, i;
    for (p = 1; p <= price; p++) {
      best[p] = Infinity;
      for (i = 0; i < coins.length; i++) if (coins[i] <= p && best[p - coins[i]] + 1 < best[p]) best[p] = best[p - coins[i]] + 1;
    }
    return best[price];
  }

  /* =====================================================================
     content
     ===================================================================== */
  var PAY_ITEMS = [
    [ // Tally Bay: backyard, garden, pets
      { emoji: '🍦', name: 'ice cream' }, { emoji: '🌻', name: 'sunflower' }, { emoji: '🥕', name: 'bunch of carrots' },
      { emoji: '🦴', name: 'dog bone' }, { emoji: '🪴', name: 'pot plant' }, { emoji: '🧺', name: 'picnic basket' }
    ],
    [ // Coin Cove: pirates and market stalls
      { emoji: '🥥', name: 'coconut' }, { emoji: '🍍', name: 'pineapple' }, { emoji: '🧭', name: 'compass' },
      { emoji: '🗺️', name: 'treasure map' }, { emoji: '🦜', name: 'toy parrot' }, { emoji: '🐚', name: 'shell necklace' },
      { emoji: '🏴‍☠️', name: 'pirate flag' }
    ],
    [ // Countdown Rock: space
      { emoji: '🔭', name: 'telescope' }, { emoji: '🚀', name: 'toy rocket' }, { emoji: '🛸', name: 'toy saucer' },
      { emoji: '🪐', name: 'planet poster' }, { emoji: '🤖', name: 'robot toy' }, { emoji: '🌙', name: 'moon lamp' }
    ]
  ];
  var SHARE_SETS = [
    [
      { emoji: '🍪', itemName: 'biscuit', itemNamePlural: 'biscuits', groupName: 'plate', groupNamePlural: 'plates', groupEmoji: '🍽️' },
      { emoji: '🦴', itemName: 'bone', itemNamePlural: 'bones', groupName: 'dog bowl', groupNamePlural: 'dog bowls', groupEmoji: '🥣' },
      { emoji: '🥕', itemName: 'carrot', itemNamePlural: 'carrots', groupName: 'bunny', groupNamePlural: 'bunnies', groupEmoji: '🐰' },
      { emoji: '🍓', itemName: 'strawberry', itemNamePlural: 'strawberries', groupName: 'basket', groupNamePlural: 'baskets', groupEmoji: '🧺' }
    ],
    [
      { emoji: '🍎', itemName: 'apple', itemNamePlural: 'apples', groupName: 'crate', groupNamePlural: 'crates', groupEmoji: '📦' },
      { emoji: '🥥', itemName: 'coconut', itemNamePlural: 'coconuts', groupName: 'basket', groupNamePlural: 'baskets', groupEmoji: '🧺' },
      { emoji: '🍌', itemName: 'banana', itemNamePlural: 'bananas', groupName: 'pirate', groupNamePlural: 'pirates', groupEmoji: '🏴‍☠️' },
      { emoji: '🐚', itemName: 'shell', itemNamePlural: 'shells', groupName: 'bucket', groupNamePlural: 'buckets', groupEmoji: '🪣' },
      { emoji: '💎', itemName: 'gem', itemNamePlural: 'gems', groupName: 'treasure chest', groupNamePlural: 'treasure chests', groupEmoji: '🧰' }
    ],
    [
      { emoji: '🪨', itemName: 'moon rock', itemNamePlural: 'moon rocks', groupName: 'rocket', groupNamePlural: 'rockets', groupEmoji: '🚀' },
      { emoji: '🔋', itemName: 'battery', itemNamePlural: 'batteries', groupName: 'robot', groupNamePlural: 'robots', groupEmoji: '🤖' },
      { emoji: '🍬', itemName: 'space sweet', itemNamePlural: 'space sweets', groupName: 'alien', groupNamePlural: 'aliens', groupEmoji: '👽' }
    ]
  ];
  var FOODS = {
    brownie: { container: 'tray', piece: 'brownie pieces' },
    chocolate: { container: 'chocolate block', piece: 'chocolate pieces' },
    spacebar: { container: 'space-food bar', piece: 'space-food pieces' }
  };
  var FOOD_FOR_ISLAND = ['brownie', 'chocolate', 'spacebar'];
  var FCOLS = { 2: 2, 3: 3, 4: 2, 5: 5, 6: 3, 8: 4, 10: 5, 12: 4 };   // columns of the grid of spaces
  var FRACS2 = [ // island 2: [num, den, spaces]
    [1, 2, 8], [1, 4, 8], [3, 4, 8], [1, 3, 6], [2, 3, 6], [1, 2, 6], [1, 5, 10], [3, 5, 10], [1, 2, 10], [1, 4, 12], [3, 4, 12]
  ];
  var TITLES = ['Garden Stall', 'Pirate Market', 'Moon Shop'];

  function makePay(isl, rng) {
    var coins = isl === 0 ? [5, 10, 20, 50] : [5, 10, 20, 50, 100, 200];
    var src = rng.pick(PAY_ITEMS[isl]);
    var lo = [30, 105, 100][isl] / 5, hi = [95, 495, 600][isl] / 5;
    var price, tries = 0;
    do { price = 5 * rng.int(lo, hi); tries++; } while (isl === 2 && minCoins(price, coins) < 2 && tries < 60);
    return { kind: 'pay', item: { emoji: src.emoji, name: src.name }, price: price, coins: coins, exactCount: isl === 2 ? minCoins(price, coins) : null };
  }
  function makeShare(isl, rng) {
    var set = rng.pick(SHARE_SETS[isl]), groups, per, total, spare = 0, pairs = [], g, t;
    if (isl === 0) {
      groups = rng.pick([2, 3]); per = rng.int(Math.ceil(6 / groups), Math.floor(12 / groups)); total = groups * per;
    } else if (isl === 1) {
      groups = rng.pick([3, 4, 5]); per = rng.int(Math.ceil(12 / groups), Math.floor(24 / groups)); total = groups * per;
    } else {
      for (g = 3; g <= 5; g++) for (t = 10; t <= 24; t++) if (t % g !== 0) pairs.push([g, t]);
      var pr = rng.pick(pairs); groups = pr[0]; total = pr[1]; per = Math.floor(total / groups); spare = total % groups;
    }
    return {
      kind: 'share', emoji: set.emoji, itemName: set.itemName, itemNamePlural: set.itemNamePlural,
      groupName: set.groupName, groupNamePlural: set.groupNamePlural, groupEmoji: set.groupEmoji,
      total: total, groups: groups, perGroup: per, spare: spare
    };
  }
  function makeFraction(isl, rng) {
    var num, den, spaces;
    if (isl === 0) { var f0 = rng.pick([[1, 2], [1, 4], [3, 4], [2, 4]]); num = f0[0]; den = f0[1]; spaces = den; }
    else if (isl === 1) { den = rng.pick([3, 5, 8]); num = den === 8 ? rng.pick([1, 3, 5, 7]) : rng.int(1, den - 1); spaces = den; }   // eighths: odd numerators only (stays simplified)
    else { var f2 = rng.pick(FRACS2); num = f2[0]; den = f2[1]; spaces = f2[2]; }
    return { kind: 'fraction', food: FOOD_FOR_ISLAND[isl], num: num, den: den, spaces: spaces, need: num * spaces / den };
  }
  function makeRound(isl, rng) {
    return { island: isl, jobs: [makePay(isl, rng), makeShare(isl, rng), makeFraction(isl, rng)] };
  }
  [0, 1, 2].forEach(function (isl) {
    SQ.rounds.build[isl] = { id: 'build-' + isl, title: TITLES[isl], make: function (rng) { return makeRound(isl, rng); } };
  });

  /* =====================================================================
     text the child sees / hears (plain = no emoji, for speech)
     ===================================================================== */
  function payText(job, plain) {
    var s = 'Pay for the ' + (plain ? '' : job.item.emoji + ' ') + job.item.name + '. It costs ' + money(job.price) + '.';
    if (job.exactCount) s += ' Use exactly ' + plural(job.exactCount, 'coin', 'coins') + '.';
    return s;
  }
  function shareText(job, plain) {
    return 'Share ' + job.total + ' ' + (plain ? '' : job.emoji + ' ') + (job.total === 1 ? job.itemName : job.itemNamePlural) +
      ' fairly between ' + job.groups + ' ' + (job.groups === 1 ? job.groupName : job.groupNamePlural) + '.' +
      (job.spare ? ' Leave any spare ones in the tray.' : '');
  }
  function fractionParts(job) {
    var f = FOODS[job.food];
    return { before: 'Fill ', frac: job.num + '/' + job.den, after: ' of the ' + f.container + ' with ' + f.piece + '.' };
  }
  function fractionText(job) { var p = fractionParts(job); return p.before + p.frac + p.after; }
  function jobText(job, plain) {
    return job.kind === 'pay' ? payText(job, plain) : job.kind === 'share' ? shareText(job, plain) : fractionText(job);
  }
  SQ.buildText = { pay: payText, share: shareText, fraction: fractionText, job: jobText, parts: fractionParts };

  /* =====================================================================
     sizing helpers
     ===================================================================== */
  function inner(n) {
    var cs = getComputedStyle(n);
    return {
      w: n.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
      h: n.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
    };
  }
  // the biggest item size (max..min) at which n items fit in a w x h box
  function fitSize(w, h, n, max, min, gap) {
    w -= 2; h -= 2;   // sub-pixel slack: a row that fits to the exact pixel can still wrap in the browser
    for (var s = max; s >= min; s -= 2) {
      var c = Math.max(1, Math.floor((w + gap) / (s + gap))), r = Math.floor((h + gap) / (s + gap));
      if (c * r >= n) return s;
    }
    return min;
  }

  // phones and small tablets: the layout is solved from the space it is given (regular keeps the original sizing, unchanged)
  function small() { var c = SQ.ui.sizeClass(); return c === 'phone' || c === 'short'; }
  function isPhone() { return SQ.ui.sizeClass() === 'phone'; }

  /* =====================================================================
     coins (CSS only). sizes in px; the $2 is smaller than the $1, like the real ones
     ===================================================================== */
  var COINS = {
    5: { label: '5c', size: 56, metal: 'silver' }, 10: { label: '10c', size: 60, metal: 'silver' },
    20: { label: '20c', size: 68, metal: 'silver' }, 50: { label: '50c', size: 78, metal: 'silver', twelve: true },
    100: { label: '$1', size: 66, metal: 'gold' }, 200: { label: '$2', size: 56, metal: 'gold' }
  };
  function coinEl(c) {
    var d = COINS[c];
    return SQ.ui.el('div', {
      class: 'bd-coin bd-item bd-' + d.metal + (d.twelve ? ' bd-twelve' : '') + ' bd-c' + c, role: 'button', tabindex: '-1',
      'aria-label': money(c) + ' coin', dataset: { cents: c }, style: { width: d.size + 'px', height: d.size + 'px' }
    }, [SQ.ui.el('span', { class: 'bd-cv', text: d.label })]);
  }

  /* =====================================================================
     job controllers. Each returns { work, tray, hasContent(), check() -> {ok, hint}, winLine(), fit(), destroy() }
     ctx: { api, busy(), changed(), nudge(text) }
     ===================================================================== */
  function makePayCtl(job, ctx) {
    var el = SQ.ui.el, api = ctx.api, arr = [], offs = [], uid = 0, MAXC = 12;
    var counter = el('div', 'bd-counter bd-zone', [el('div', { class: 'bd-ghost', text: 'Put coins here' })]);
    var shop = el('div', 'bd-shop', [el('div', { class: 'bd-shop-art', text: job.item.emoji, 'aria-hidden': 'true' }), el('div', { class: 'bd-price', text: money(job.price) })]);
    var work = el('div', 'bd-pay', [shop, counter]);
    var tray = el('div', 'bd-tray bd-coins bd-zone');

    function total() { return arr.reduce(function (a, r) { return a + r.c; }, 0); }
    function sync() { counter.classList.toggle('has-coins', arr.length > 0); ctx.changed(); }
    function removeCoin(rec) {
      var i = arr.indexOf(rec);
      if (i < 0) return;
      arr.splice(i, 1); rec.el.remove();
      setTimeout(rec.off, 0);
      api.sfx('drop'); sync();
    }
    function addCoin(c) {
      if (ctx.busy()) return;
      if (arr.length >= MAXC) { ctx.nudge('The counter is full! Take a coin off first.'); return; }
      var d = coinEl(c), rec = { id: ++uid, c: c, el: d, off: null };
      d.classList.add('bd-in', 'on-counter');
      d.addEventListener('animationend', function () { d.classList.remove('bd-in'); });
      d.addEventListener('click', function (e) { e.stopPropagation(); });
      rec.off = SQ.drag.attach(d, {
        targets: function () { return [tray]; }, disabled: ctx.busy, radius: 60,
        onTap: function () { removeCoin(rec); },
        onDrop: function (t) { if (!t) return false; removeCoin(rec); return true; }
      });
      arr.push(rec); counter.appendChild(d);
      api.sfx('drop'); sync();
    }
    job.coins.forEach(function (c) {
      var coin = coinEl(c), d = COINS[c];
      var stack = el('div', { class: 'bd-stack bd-st-' + d.metal, style: { '--cw': d.size + 'px' } }, [coin]);
      coin.addEventListener('click', function (e) { e.stopPropagation(); });
      offs.push(SQ.drag.attach(coin, {
        targets: function () { return [counter]; }, disabled: ctx.busy, radius: 60,
        onTap: function () { addCoin(c); },
        onDrop: function (t) { if (t) addCoin(c); return false; }   // false: the stack coin glides back, the stack stays
      }));
      tray.appendChild(stack);
    });

    return {
      work: work, tray: tray,
      hasContent: function () { return arr.length > 0; },
      check: function () {
        var t = total(), n = arr.length, p = job.price;
        if (t < p) return { ok: false, hint: 'That makes ' + money(t) + '. You need ' + money(p) + ', so add ' + money(p - t) + ' more.' };
        if (t > p) return { ok: false, hint: 'That makes ' + money(t) + '. That is ' + money(t - p) + ' too much.' };
        if (job.exactCount && n !== job.exactCount) {
          return { ok: false, hint: n > job.exactCount
            ? 'That is ' + money(t) + ', but you used ' + plural(n, 'coin', 'coins') + '. Try bigger coins.'
            : 'That is ' + money(t) + ', but you used ' + plural(n, 'coin', 'coins') + '. Use exactly ' + plural(job.exactCount, 'coin', 'coins') + '.' };
        }
        return { ok: true };
      },
      winLine: function () {
        return arr.map(function (r) { return r.c; }).sort(function (a, b) { return b - a; }).map(money).join(' + ') + ' = ' + money(job.price);
      },
      fit: function () { /* fixed sizes */ },
      destroy: function () { offs.forEach(function (f) { f(); }); arr.forEach(function (r) { r.off(); }); }
    };
  }

  function makeShareCtl(job, ctx) {
    var el = SQ.ui.el, api = ctx.api, items = [], where = [], offs = [], sel = -1, i, g;
    var colsL = job.groups, colsP = job.groups <= 3 ? job.groups : (job.groups === 4 ? 2 : 3);
    var plateEls = [], plateItems = [], wasSmall = false;
    // "Treasure chest 1": a phone shows "Chest 1" (the first words are hidden by CSS on small screens)
    function nameEl(g) {
      var words = cap(job.groupName).split(' '), last = words.pop(), kids = [];
      if (words.length) kids.push(el('span', { class: 'bd-pn-x', text: words.join(' ') + ' ' }));
      kids.push(el('span', { class: 'bd-pn-w', text: last }), el('span', { text: ' ' + (g + 1) }));
      return el('span', 'bd-pn', kids);
    }
    var grid = el('div', { class: 'bd-plates', style: { '--cols-l': String(colsL), '--cols-p': String(colsP) } });
    var trayZone = el('div', { class: 'bd-tray bd-items-tray bd-zone', dataset: { zone: 'tray' } });
    for (g = 0; g < job.groups; g++) {
      var pi = el('div', 'bd-plate-items');
      var pl = el('div', { class: 'bd-plate bd-zone', dataset: { zone: String(g) } }, [
        el('div', 'bd-plate-name', [el('span', { text: job.groupEmoji, 'aria-hidden': 'true' }), nameEl(g)]), pi
      ]);
      pl.addEventListener('click', zoneClick(g));
      plateEls.push(pl); plateItems.push(pi); grid.appendChild(pl);
    }
    trayZone.addEventListener('click', zoneClick(-1));
    function zoneClick(idx) {
      return function () {
        if (sel < 0 || ctx.busy()) return;
        var before = snap(), s = sel; sel = -1;
        where[s] = idx; api.sfx('drop'); render(before, -1); ctx.changed();
      };
    }
    function counts() { var c = [], k; for (k = 0; k < job.groups; k++) c.push(0); where.forEach(function (w) { if (w >= 0) c[w]++; }); return c; }
    function trayCount() { return where.filter(function (w) { return w < 0; }).length; }
    function snap() { return items.map(function (it) { return it.getBoundingClientRect(); }); }
    function render(before, skip) {
      items.forEach(function (it, k) {
        (where[k] < 0 ? trayZone : plateItems[where[k]]).appendChild(it);
        it.classList.toggle('is-selected', sel === k);
      });
      fit();
      if (before) items.forEach(function (it, k) { if (k !== skip) SQ.drag.flip(it, before[k]); });
    }
    function make(k) {
      var it = el('div', { class: 'bd-token bd-item', role: 'button', tabindex: '-1', 'aria-label': job.itemName, text: job.emoji });
      it.addEventListener('click', function (e) { e.stopPropagation(); });
      offs.push(SQ.drag.attach(it, {
        targets: function () { return plateEls.concat([trayZone]); }, disabled: ctx.busy, radius: 56,
        onStart: function () { if (sel >= 0) { sel = -1; items.forEach(function (x) { x.classList.remove('is-selected'); }); } },
        onTap: function () {
          // phones: a fingertip near a group often lands on an item in it, so with one picked, tapping an item in another place puts the picked one there
          if (small() && sel >= 0 && sel !== k && where[sel] !== where[k]) { zoneClick(where[k])(); return; }
          sel = sel === k ? -1 : k; api.sfx('tap'); items.forEach(function (x, j) { x.classList.toggle('is-selected', sel === j); });
        },
        onDrop: function (t) {
          if (!t) return false;
          var before = snap();
          where[k] = t === trayZone ? -1 : +t.dataset.zone;
          api.sfx('drop'); render(before, k); ctx.changed();
          return true;
        }
      }));
      return it;
    }
    for (i = 0; i < job.total; i++) { items.push(make(i)); where.push(-1); }
    /* ---- phones and small tablets: solve the whole share layout from the space we are given ----
       Items are drawn 28..44px (44px touch area). The groups are laid out in rows (3+2 for five groups on a phone, one row on a
       short landscape screen); a crowded group gets a wider or taller place, and as a last resort the rows are re-split, so all
       24 items in one group still fit, never overlapping the next group. The tray holds all that remains, in whole rows. */
    var SMIN = 28, SMAX = 52, PG = 2, RG = 4, CBX = 20, CBY = 13, nameWA = 102, nameWB = 76, nameHA = 25, nameHB = 46;   // CBX/CBY: border + padding around the items (the 44px touch area of an edge item reaches 8px past it)
    /* Spacing: every item has a 44px touch area, so neighbours are kept at least TOUCH px apart (centre to centre, both ways) wherever their place
       has the room. minP is the floor the layout being solved works to: fitSmall tries 44 first and steps down (40, 36, 33, 30) only when nothing
       fits, then each place spreads its items as far apart as its own box allows (up to 44). Drawn size is separate from spacing: items are drawn
       28..52px, but pitchOf(s) is never under minP, so a small item gets a wider gap, not a smaller touch area. */
    var TOUCH = 44, minP = TOUCH;
    function pitchOf(s) { return Math.max(s + PG, minP); }
    function stdComp() {
      var n = job.groups;
      if (!isPhone() || n <= 3) return [range(0, n)];
      return n === 4 ? [[0, 1], [2, 3]] : [[0, 1, 2], [3, 4]];
    }
    function range(a, b) { var o = []; for (var q = a; q < b; q++) o.push(q); return o; }
    function allComps(n) {   // every way to split plates 0..n-1 (in order) into rows
      if (n === 0) return [[]];
      var out = [], k, rest, r;
      for (k = 1; k <= n; k++) { rest = allComps(n - k); for (r = 0; r < rest.length; r++) out.push([range(job.groups - n, job.groups - n + k)].concat(rest[r])); }
      return out;
    }
    // one row of plates holding ne[] items each at item size s: the fewest item rows j that fit across the width W
    function rowPlan(ids, ne, W, s, mode) {
      var pitch = pitchOf(s), gap = pitch - s, nameW = mode === 'A' ? nameWA : nameWB, nameH = mode === 'A' ? nameHA : nameHB, j, w, sum, i, k;
      for (j = 1; j <= 24; j++) {
        w = []; sum = (ids.length - 1) * RG;
        for (i = 0; i < ids.length; i++) { k = Math.ceil(Math.max(ne[ids[i]], 1) / j); w.push(Math.max(nameW, CBX + k * pitch - gap + 2)); sum += w[i]; }
        if (sum <= W) return { ids: ids, j: j, w: w, sum: sum, h: CBY + nameH + 2 + j * pitch - gap };
      }
      return null;
    }
    function planRows(comp, ne, W, H, s, mode, force) {
      var rows = [], used = -RG, r, rp;
      for (r = 0; r < comp.length; r++) {
        rp = rowPlan(comp[r], ne, W, s, mode);
        if (!rp) return null;
        rows.push(rp); used += rp.h + RG;
      }
      return force || used <= H ? { rows: rows, used: used, s: s, mode: mode } : null;
    }
    function solvePlates(W, H, ne) {
      var modes = ['A', 'B'], std = stdComp(), comps = allComps(job.groups), m, s, c, p, bestStd = null, any = null;
      for (m = 0; m < 2 && !bestStd; m++) for (s = SMAX; s >= SMIN && !bestStd; s -= 2) bestStd = planRows(std, ne, W, H, s, modes[m]);
      for (m = 0; m < 2 && !any; m++) for (s = SMAX; s >= SMIN && !any; s -= 2) for (c = 0; c < comps.length && !any; c++) any = planRows(comps[c], ne, W, H, s, modes[m]);
      // the usual rows unless re-splitting them lets every item be clearly bigger (a crowded group)
      return bestStd && (!any || any.s < bestStd.s + 6) ? bestStd : any;
    }
    // Spread a place's items as far apart as its box allows, up to TOUCH px centre to centre (never under s + PG): a roomy place gets the full 44px,
    // a crowded one the most it can have. Sets --pg, the gap, on the place; n is how many items are in it now.
    function spread(node, n, s) {
      var b = inner(node), p = Math.max(TOUCH, s + PG), c;
      for (; p > s + PG; p--) {
        c = Math.max(1, Math.floor((b.w + (p - s)) / p));
        if (Math.ceil(Math.max(n, 1) / c) * p - (p - s) <= b.h + 0.5) break;
      }
      node.style.setProperty('--pg', (p - s) + 'px');
    }
    // how much room a group's name needs: on one line (emoji beside the words), or wrapped (emoji above): measured, so a wider font still fits
    function measureNames() {
      var a = 0, b = 0, ha = 0, hb = 0;
      plateEls.forEach(function (pl) {
        var nm = pl.firstChild, em = nm.firstChild, tx = nm.lastChild, old = nm.style.width;
        nm.style.width = 'max-content';
        a = Math.max(a, nm.getBoundingClientRect().width); ha = Math.max(ha, nm.getBoundingClientRect().height);
        nm.style.width = old;
        b = Math.max(b, tx.getBoundingClientRect().width, em.getBoundingClientRect().width);
        hb = Math.max(hb, em.getBoundingClientRect().height + tx.getBoundingClientRect().height);
      });
      nameWA = Math.ceil(a) + 12; nameWB = Math.ceil(b) + 12; nameHA = Math.ceil(ha) + 1; nameHB = Math.ceil(hb) + 1;
    }
    function fitSmall() {
      measureNames();
      var cnt = counts(), tc = trayCount(), crowded = cnt.some(function (c) { return c > job.perGroup; });
      // room is kept for the fair share in every group; when that cannot fit (a crowded group, a tiny screen) each group gets just what it holds
      var neFull = cnt.map(function (c) { return Math.max(c, job.perGroup); }), neHeld = cnt.map(function (c) { return Math.max(c, 1); });
      var bottom = ctx.bottom, acts = ctx.actions, stacked = getComputedStyle(bottom).flexDirection === 'column';
      var W = grid.clientWidth, tin = inner(trayZone), tchrome = trayZone.offsetHeight - tin.h;
      var actH = acts.offsetHeight, bh0 = bottom.offsetHeight, total = grid.clientHeight + bh0;
      function bottomH(th) { return stacked ? th + RG + actH : Math.max(th, actH); }
      var shown = Math.max(1, crowded || ctx.busy() ? tc : job.total), room = ctx.noteRoom ? ctx.noteRoom() : 0;
      function choose(tot) {
        var bst = null, st, th, plan, score;
        for (st = SMAX; st >= SMIN; st -= 2) {
          var pt = pitchOf(st), k = Math.max(1, Math.floor((tin.w - 2 + (pt - st)) / pt));
          th = Math.ceil(shown / k) * pt - (pt - st) + tchrome;
          plan = solvePlates(W, tot - bottomH(th), neFull) || solvePlates(W, tot - bottomH(th), neHeld);
          score = Math.min(st, plan ? plan.s : 0);
          if (!bst || score > bst.score) bst = { score: score, st: st, th: th, plan: plan };
        }
        return bst;
      }
      var best, tries = [TOUCH, 42, 40, 38, 36, 35, 34, 33, 32, 31, 30], ti;
      for (ti = 0; ti < tries.length; ti++) {   // 44px spacing if the whole layout fits at it; otherwise the widest spacing that does
        minP = tries[ti];
        best = choose(total - room);
        if (!best.plan && room) best = choose(total);   // too tight to keep the room for a note: use all there is
        if (best.plan && best.plan.s >= SMIN) break;
      }
      if (!best.plan || best.plan.s < SMIN) {   // nothing fits (a tiny window that scrolls): smallest items, standard rows
        var pm = pitchOf(SMIN), k2 = Math.max(1, Math.floor((tin.w - 2 + (pm - SMIN)) / pm));
        best = { st: SMIN, th: Math.ceil(shown / k2) * pm - (pm - SMIN) + tchrome, plan: planRows(stdComp(), neHeld, W, 0, SMIN, 'B', true) || planRows(stdComp(), neHeld, 1e6, 0, SMIN, 'B', true) };
      }
      minP = TOUCH;
      trayZone.style.height = best.th + 'px';
      trayZone.style.setProperty('--s', best.st + 'px');
      grid.style.setProperty('--s', best.plan.s + 'px');
      grid.dataset.mode = best.plan.mode;
      var H = grid.clientHeight, extra = Math.max(0, Math.floor((H - best.plan.used) / best.plan.rows.length)), top = 0;
      best.plan.rows.forEach(function (rp) {
        var h = rp.h + extra, ex = Math.max(0, Math.floor((W - rp.sum) / rp.ids.length)), left = 0;
        rp.ids.forEach(function (id, i) {
          var w = rp.w[i] + ex, st2 = plateEls[id].style;
          st2.left = left + 'px'; st2.top = top + 'px'; st2.width = w + 'px'; st2.height = h + 'px';
          left += w + RG;
        });
        top += h + RG;
      });
      plateItems.forEach(function (pi, q) { spread(pi, cnt[q], best.plan.s); });
      spread(trayZone, tc, best.st);
    }
    function clearSmall() {
      plateEls.forEach(function (p) { p.style.left = p.style.top = p.style.width = p.style.height = ''; });
      trayZone.style.height = ''; trayZone.style.removeProperty('--s'); trayZone.style.removeProperty('--pg'); grid.style.removeProperty('--s'); delete grid.dataset.mode;
      plateItems.forEach(function (pi) { pi.style.removeProperty('--pg'); });
    }
    function fit() {
      if (small()) { wasSmall = true; fitSmall(); return; }
      if (wasSmall) { wasSmall = false; clearSmall(); }
      fitRegular();
    }
    function fitRegular() {
      var cnt = counts(), portrait = !!(window.matchMedia && window.matchMedia('(max-aspect-ratio: 1/1)').matches);
      var ncols = portrait ? colsP : colsL, gap = 10, c, p;
      // a plate that holds more than fits at the smallest item size gets a wider column (only when a child piles many on one plate)
      var weights = []; for (c = 0; c < ncols; c++) weights.push(1);
      var gw = grid.clientWidth - gap * (ncols - 1), hh = inner(plateItems[0]).h;
      var rowsFit = Math.max(1, Math.floor((hh + 4) / 40));
      function cap(col) { var sum = weights.reduce(function (a, b) { return a + b; }, 0); return Math.max(1, Math.floor((gw * weights[col] / sum - 22 + 4) / 40)) * rowsFit; }
      for (c = 0; c < ncols; c++) {
        var nmax = 0; for (p = c; p < job.groups; p += ncols) nmax = Math.max(nmax, cnt[p]);
        for (var guard = 0; guard < 40 && cap(c) < nmax; guard++) weights[c] += 0.25;
      }
      grid.style.gridTemplateColumns = weights.map(function (w) { return 'minmax(0,' + w + 'fr)'; }).join(' ');
      var sz = 56;
      plateItems.forEach(function (pi, k) { var b = inner(pi); sz = Math.min(sz, fitSize(b.w, b.h, Math.max(job.perGroup, cnt[k]), 56, 36, 4)); });
      grid.style.setProperty('--s', sz + 'px');
      var tb = inner(trayZone);
      trayZone.style.setProperty('--s', fitSize(tb.w, tb.h, job.total, 52, 36, 4) + 'px');
    }
    render(null);

    return {
      work: grid, tray: trayZone,
      hasContent: function () { return where.some(function (w) { return w >= 0; }); },
      check: function () {
        var c = counts(), t = trayCount(), same = c.every(function (v) { return v === c[0]; });
        if (!same) return { ok: false, hint: 'The ' + job.groupNamePlural + ' have ' + listNums(c) + '. Fair means the same on every ' + job.groupName + '.' };
        if (c[0] === job.perGroup && t === job.spare) return { ok: true };
        if (job.spare === 0) {
          return { ok: false, hint: t === 1 ? 'There is still 1 ' + job.itemName + ' in the tray.' : 'There are still ' + t + ' ' + job.itemNamePlural + ' in the tray.' };
        }
        return { ok: false, hint: 'Each ' + job.groupName + ' has ' + c[0] + ', but ' + t + ' ' + (t === 1 ? job.itemName : job.itemNamePlural) + (t === 1 ? ' is' : ' are') + ' in the tray. Can each ' + job.groupName + ' get more?' };
      },
      winLine: function () {
        return job.total + ' ÷ ' + job.groups + ' = ' + job.perGroup + (job.spare ? ' and ' + job.spare + ' left over' : '');
      },
      fit: fit,
      destroy: function () { offs.forEach(function (f) { f(); }); }
    };
  }

  function makeFractionCtl(job, ctx) {
    var el = SQ.ui.el, api = ctx.api, offs = [], cols = FCOLS[job.spaces], rows = Math.ceil(job.spaces / cols), k;
    var grid = el('div', { class: 'bd-ftray', style: { gridTemplateColumns: 'repeat(' + cols + ',1fr)' } });
    var work = el('div', 'bd-fwrap food-' + job.food, [grid]);
    var spaces = [], occ = [];
    for (k = 0; k < job.spaces; k++) {
      var sp = el('div', { class: 'bd-space bd-zone', dataset: { space: String(k) }, 'aria-label': 'Space ' + (k + 1) });
      spaces.push(sp); occ.push(null); grid.appendChild(sp);
    }
    var pile = el('div', { class: 'bd-pile bd-item', role: 'button', tabindex: '-1', 'aria-label': 'Pile of pieces' }, [el('span', 'bd-pp bd-pp3'), el('span', 'bd-pp bd-pp2'), el('span', 'bd-pp bd-pp1')]);
    var tray = el('div', 'bd-tray bd-pilezone bd-zone food-' + job.food, [pile, el('div', { class: 'bd-pile-hint' }, [el('span', { class: 'bd-hint-l', text: 'Drag a piece into a space. Drag it back here to take it out.' }), el('span', { class: 'bd-hint-s', text: 'Tap or drag a piece in. Tap a piece to take it out.' })])]);
    pile.addEventListener('click', function (e) { e.stopPropagation(); });

    function filled() { return occ.filter(function (o) { return o; }).length; }
    function emptySpaces() { return spaces.filter(function (s, i) { return !occ[i]; }); }
    function removePiece(rec) {
      occ[rec.k] = null; rec.el.remove(); setTimeout(rec.off, 0); api.sfx('drop'); ctx.changed();
    }
    function addPiece(idx) {
      if (ctx.busy()) return;
      if (occ[idx]) return;
      var d = el('div', { class: 'bd-piece bd-item bd-in', role: 'button', tabindex: '-1', 'aria-label': 'Piece' });
      d.addEventListener('animationend', function () { d.classList.remove('bd-in'); });
      d.addEventListener('click', function (e) { e.stopPropagation(); });
      var rec = { el: d, k: idx, off: null };
      rec.off = SQ.drag.attach(d, {
        targets: function () { return emptySpaces().concat([tray]); }, disabled: ctx.busy, radius: 56,
        onTap: function () { removePiece(rec); },
        onDrop: function (t) {
          if (!t) return false;
          if (t === tray) { removePiece(rec); return true; }
          var to = +t.dataset.space;
          occ[rec.k] = null; rec.k = to; occ[to] = rec; t.appendChild(d);
          api.sfx('drop'); ctx.changed();
          return true;
        }
      });
      occ[idx] = rec; spaces[idx].appendChild(d);
      api.sfx('drop'); ctx.changed();
    }
    function firstEmpty() { for (var i = 0; i < occ.length; i++) if (!occ[i]) return i; return -1; }
    offs.push(SQ.drag.attach(pile, {
      targets: function () { return emptySpaces(); }, disabled: ctx.busy, radius: 56,
      onTap: function () { var i = firstEmpty(); if (i < 0) ctx.nudge('Every space is full. Take a piece out first.'); else addPiece(i); },
      onDrop: function (t) { if (t) addPiece(+t.dataset.space); return false; }   // false: the pile glides back and stays
    }));

    // phones and small tablets: the grid of spaces as big as the space allows (each at least 56px where it can be), in the neatest columns
    function fitSmall() {
      var b = inner(work), gap = 4, chrome = 18, n = job.spaces, best = null;
      function pick(hAll) {   // the neatest biggest grid that is tall enough
        var bst = null, c;
        for (c = 2; c <= n; c++) {
          var r = Math.ceil(n / c);
          if (n % c !== 0 && r > 2 && c !== cols) continue;   // neat grids only: whole rows, or two rows with a short second one
          var cwW = Math.min(150, Math.floor((b.w - chrome - (c - 1) * gap) / c)), chAvail = Math.floor((hAll - chrome - (r - 1) * gap) / r);
          var chW = Math.min(chAvail, Math.floor(cwW / 1.25));
          var score = chW >= 48 ? (chW >= 56 ? 2000 : 1000) + Math.min(cwW, 110) + (n % c === 0 ? 10 : 0) + (c === cols ? 20 : 0) : chW;   // tall enough first, then big spaces, a neat grid as the tie-break; if none is tall enough, the tallest
          if (!bst || score > bst.score) bst = { c: c, cw: cwW, ch: chW, score: score };
        }
        return bst;
      }
      best = pick(b.h - (ctx.noteRoom ? ctx.noteRoom() : 0));   // room is kept for a note, so the grid does not jump when one appears
      if (best && best.score < 1000 && ctx.noteRoom && ctx.noteRoom()) best = pick(b.h);   // too tight for that: use all there is
      if (!best) best = { c: cols, cw: 56, ch: 56 };
      var cw2 = Math.max(best.cw, 48), ch2 = Math.max(best.ch, 48);   // 48px of space = a 44px piece inside its dashed border
      grid.style.gridTemplateColumns = 'repeat(' + best.c + ',' + cw2 + 'px)';
      grid.style.gridAutoRows = ch2 + 'px';
    }
    function fit() {
      if (small()) { fitSmall(); return; }
      var b = inner(work), gap = 6, pad = 10 * 2 + 8;
      var cw = Math.min(Math.floor((b.w - pad - (cols - 1) * gap) / cols), Math.floor((b.h - pad - (rows - 1) * gap) / rows * 1.25), 170);
      cw = Math.max(cw, 70);
      var ch = Math.max(Math.floor(cw / 1.25), 56);
      grid.style.gridTemplateColumns = 'repeat(' + cols + ',' + cw + 'px)';
      grid.style.gridAutoRows = ch + 'px';
    }

    return {
      work: work, tray: tray,
      hasContent: function () { return filled() > 0; },
      check: function () {
        var f = filled();
        if (f === job.need) return { ok: true };
        var head = 'You filled ' + f + ' of ' + job.spaces + ' spaces. ';
        if (job.spaces === job.den) return { ok: false, hint: head + job.num + '/' + job.den + ' means ' + job.num + ' of the ' + job.den + ' equal parts.' };
        return { ok: false, hint: head + 'Split the ' + job.spaces + ' spaces into ' + job.den + ' equal groups. Fill ' + (job.num === 1 ? '1 group.' : job.num + ' of the groups.') };
      },
      winLine: function () { return job.num + '/' + job.den + ' of ' + job.spaces + ' is ' + job.need; },
      fit: fit,
      destroy: function () { offs.forEach(function (f) { f(); }); occ.forEach(function (r) { if (r) r.off(); }); }
    };
  }
  var MAKERS = { pay: makePayCtl, share: makeShareCtl, fraction: makeFractionCtl };

  /* =====================================================================
     the game
     ===================================================================== */
  // Every string a child can have read to them, for tests/speech.test.mjs.
  function speechStrings(round) {
    var out = [];
    round.jobs.forEach(function (j) { out.push(jobText(j, true), jobText(j, false)); });
    return out;
  }

  SQ.registerGame('build', {
    speechStrings: speechStrings,
    mount: function (root, round, api) {
      var el = SQ.ui.el, jobs = round.jobs, ji = 0, mistakes = 0, busy = false, dead = false, ctrl = null, ro = null, timers = [];
      function later(fn, ms) { var t = setTimeout(function () { if (!dead) fn(); }, ms); timers.push(t); return t; }

      var chip = el('span', { class: 'chip bd-jobchip', dataset: { job: '0' } });
      var instr = el('p', { class: 'bd-instr', dataset: { role: 'instruction' } });
      var readBtn = SQ.ui.readButton(function () { return jobText(jobs[ji], true); });
      readBtn.setAttribute('aria-label', 'Read it to me');
      var head = el('div', 'bd-head panel panel-soft', [chip, instr, readBtn]);
      var note = el('div', { class: 'bd-note', hidden: true, role: 'status' });
      var work = el('div', 'bd-work panel');
      var trayHost = el('div', 'bd-trayhost');
      var checkBtn = el('button', { class: 'btn btn-primary bd-check', type: 'button', disabled: true, dataset: { act: 'check' }, text: 'Check ✓', onClick: check });
      var nextBtn = el('button', { class: 'btn btn-sun bd-next', type: 'button', hidden: true, dataset: { act: 'next' }, onClick: next });
      var actions = el('div', 'bd-actions', [checkBtn, nextBtn]);
      var bottom = el('div', 'bd-bottom', [trayHost, actions]);
      var wrap = el('div', { class: 'bd-wrap bd-theme-' + (round.island || 0), dataset: { island: String(round.island || 0) } }, [head, note, work, bottom]);
      root.appendChild(wrap);

      var ctx = {
        api: api, bottom: bottom, actions: actions, noteRoom: function () { return note.hidden ? 58 : 0; },
        busy: function () { return busy; },
        nudge: function (t) { api.nudge(t); },
        changed: function () {
          if (busy) return;
          checkBtn.disabled = !(ctrl && ctrl.hasContent());
          if (note.classList.contains('is-hint')) note.hidden = true;
        }
      };

      function showNote(text, kind) {
        note.textContent = text; note.className = 'bd-note is-' + kind; note.hidden = false;
        if (kind === 'win') note.classList.add('bd-in');
      }
      function renderInstr(job) {
        instr.textContent = ''; instr.classList.toggle('has-frac', job.kind === 'fraction');
        instr.setAttribute('aria-label', jobText(job, true));
        if (job.kind === 'fraction') {
          var p = SQ.buildText.parts(job);
          instr.appendChild(document.createTextNode(p.before));
          instr.appendChild(el('span', { class: 'bd-frac', 'aria-hidden': 'true' }, [el('span', { class: 'bd-fn', text: String(job.num) }), el('span', { class: 'bd-fd', text: String(job.den) })]));
          instr.appendChild(document.createTextNode(p.after));
        } else {
          instr.textContent = jobText(job, false);
        }
      }
      function startJob(i) {
        ji = i; busy = false;
        if (ctrl) { ctrl.destroy(); ctrl = null; }
        work.textContent = ''; trayHost.textContent = '';
        note.hidden = true; note.className = 'bd-note';
        var job = jobs[i];
        chip.textContent = 'Job ' + (i + 1) + ' of ' + jobs.length; chip.dataset.job = String(i);
        renderInstr(job);
        checkBtn.hidden = false; checkBtn.disabled = true; nextBtn.hidden = true;
        work.className = 'bd-work panel kind-' + job.kind;
        wrap.dataset.kind = job.kind;
        ctrl = MAKERS[job.kind](job, ctx);
        work.appendChild(ctrl.work); trayHost.appendChild(ctrl.tray);
        api.setProgress(i, jobs.length, 'jobs');
        ctrl.fit();
        requestAnimationFrame(function () { if (!dead && ctrl) ctrl.fit(); });
      }
      function check() {
        if (busy || checkBtn.disabled || !ctrl) return;
        var r = ctrl.check();
        if (r.ok) {
          busy = true; checkBtn.hidden = true;
          nextBtn.textContent = ji === jobs.length - 1 ? 'Finish ⭐' : 'Next ➜'; nextBtn.hidden = false;
          showNote(ctrl.winLine(), 'win');
          work.classList.add('is-done');
          api.sfx('win');
          api.setProgress(ji + 1, jobs.length, 'jobs');
          return;
        }
        mistakes++;
        checkBtn.disabled = true;           // the child must change something before checking again
        api.sfx('wrong'); api.nudge(r.hint, { inline: true }); showNote(r.hint, 'hint');
        work.classList.remove('anim-shake'); void work.offsetWidth; work.classList.add('anim-shake');
        later(function () { work.classList.remove('anim-shake'); }, 450);
      }
      function next() {
        if (!busy) return;
        if (ji < jobs.length - 1) startJob(ji + 1);
        else { busy = true; api.complete({ mistakes: mistakes }); }
      }

      // re-measure when the game's boxes change size (a note appears, the tray changes height) or the size class changes
      var onResize = null, raf = 0, onClass = function () { if (ctrl) ctrl.fit(); schedule(); };
      function schedule() { if (raf || dead) return; raf = requestAnimationFrame(function () { raf = 0; if (!dead && ctrl) ctrl.fit(); }); }
      function sized() { if (!ctrl) return; if (small()) schedule(); else ctrl.fit(); }
      if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(sized); ro.observe(wrap); ro.observe(trayHost); ro.observe(work); }
      else { onResize = function () { if (ctrl) ctrl.fit(); }; window.addEventListener('resize', onResize); }
      window.addEventListener('sq:sizeclass', onClass);
      startJob(0);

      return function cleanup() {
        dead = true;
        timers.forEach(clearTimeout);
        if (ctrl) ctrl.destroy();
        if (ro) ro.disconnect();
        if (onResize) window.removeEventListener('resize', onResize);
        window.removeEventListener('sq:sizeclass', onClass);
        if (raf) cancelAnimationFrame(raf);
        SQ.speech.stop();
      };
    }
  });
})();
