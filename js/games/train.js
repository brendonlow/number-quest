/* Number Quest game: Number Train (type 'train'). Skill: ordering numbers, place value, patterns.

   A round is 3 short trains, one after another. Each train has a rule banner ("Smallest to biggest", "Count by 5s"),
   an engine with 4-6 empty carriages and a tray of jumbled number cards. The child drags cards onto the carriages
   (or between carriages, or back to the tray). When every carriage is full the train is checked: right cards lock with
   a tick, wrong ones hop back to the tray with ONE nudge, and that costs one mistake. When all are right the train
   chuffs off and the next rolls in. After the third train: api.complete({ mistakes }).

   ROUND DATA (what make(rng) returns, passed to mount as `round`):
   { trains: [ {                       // always 3
       kind:       'number' | 'money' | 'fraction' | 'sum' | 'pattern',
       rule:       'Smallest to biggest' | 'Biggest to smallest' | 'Cheapest to most expensive'
                   | 'Smallest answer to biggest answer' | 'Count by 5s' | 'Count back by 7s' | 'Double each time',
       hint:       lead sentence for the nudge (kind 'number' replaces it with a place-value sentence)
       startLabel: light label over the first carriage ('smallest', 'biggest', 'start' ...)
       endLabel:   light label over the last carriage ('' for patterns)
       cards: [ { label, value, frac?: {num, den} } ],  // in the CORRECT order. label is what the child sees,
                                                         // value is what is compared (money in cents, sums = the answer)
       locked: [indices pre-placed and locked]          // patterns lock index 0
       tray:   [card indices in the shuffled start order] // a permutation of the unlocked indices, never already correct
     } x3 ] }
   Checking compares card VALUES, so two cards with equal values could be swapped freely (the generators never make them).

   TO ADD OR CHANGE A TEMPLATE: write a function (rng) -> train object using train(kind, rule, hint, startLabel, endLabel,
   cards, locked, rng) (it shuffles the tray), then call it from one of the three islands' lists at the bottom of the
   "content" section. Take every random choice from rng. Keep cards distinct in value, sorted into the correct order,
   and give the rule a recognisable form ("... by 5s" for patterns) so the answers test can read it.

   Test hooks (set while mounted): SQ.debug.trainState() -> { train, mistakes, ready }, SQ.debug.trainGoto(i). */
(function () {
  'use strict';
  var SQ = window.SQ;

  /* ======================================================================== content ======================================================================== */
  function card(label, value, frac) {
    var c = { label: String(label), value: value };
    if (frac) c.frac = frac;
    return c;
  }
  function indexList(n) { var a = []; for (var i = 0; i < n; i++) a.push(i); return a; }
  function sameList(a, b) { if (a.length !== b.length) return false; for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
  function train(kind, rule, hint, startLabel, endLabel, cards, locked, rng) {
    var unlocked = indexList(cards.length).filter(function (i) { return locked.indexOf(i) < 0; });
    var tray = rng.shuffle(unlocked), tries = 0;
    while (sameList(tray, unlocked) && tries++ < 40) tray = rng.shuffle(unlocked);
    if (sameList(tray, unlocked)) tray = unlocked.slice(1).concat(unlocked.slice(0, 1));
    return { kind: kind, rule: rule, hint: hint, startLabel: startLabel, endLabel: endLabel, cards: cards, locked: locked, tray: tray };
  }
  // Distinct integers in [lo, hi], at least `gap` apart from each other and from `have`.
  function pickDistinct(rng, count, lo, hi, gap, have) {
    var out = (have || []).slice(), guard = 0;
    function clear(v) { return out.every(function (o) { return Math.abs(o - v) >= gap; }); }
    while (out.length < count + (have || []).length && guard++ < 400) { var v = rng.int(lo, hi); if (clear(v)) out.push(v); }
    for (var v2 = lo; out.length < count + (have || []).length && v2 <= hi; v2++) if (out.indexOf(v2) < 0) out.push(v2);
    return out.slice((have || []).length);
  }
  function ascending(a, b) { return a - b; }
  function descending(a, b) { return b - a; }

  function numberTrain(rng, vals, rule, startLabel, endLabel) {
    return train('number', rule, 'Look at the biggest place first.', startLabel, endLabel, vals.map(function (v) { return card(v, v); }), [], rng);
  }
  function smallToBig(rng, vals) { return numberTrain(rng, vals.slice().sort(ascending), 'Smallest to biggest', 'smallest', 'biggest'); }
  function bigToSmall(rng, vals) { return numberTrain(rng, vals.slice().sort(descending), 'Biggest to smallest', 'biggest', 'smallest'); }

  // A counting pattern: start, start+step, ... (step may be negative); the first carriage is given.
  function countTrain(rng, start, step, n) {
    var cards = [];
    for (var i = 0; i < n; i++) cards.push(card(start + step * i, start + step * i));
    var by = Math.abs(step);
    var rule = step > 0 ? 'Count by ' + by + 's' : 'Count back by ' + by + 's';
    var hint = step > 0 ? 'Add ' + by + ' each time.' : 'Take away ' + by + ' each time.';
    return train('pattern', rule, hint, 'start', '', cards, [0], rng);
  }
  function doubleTrain(rng, start, n) {
    var cards = [], v = start;
    for (var i = 0; i < n; i++) { cards.push(card(v, v)); v *= 2; }
    return train('pattern', 'Double each time', 'Double means times 2.', 'start', '', cards, [0], rng);
  }

  /* ----- island 0: Tally Bay ----- */
  function t0a(rng) {                       // 2-digit numbers with a digit-swapped pair (36 and 63)
    var a = rng.int(1, 9), b;
    do { b = rng.int(1, 9); } while (b === a);
    var pair = [a * 10 + b, b * 10 + a];
    return smallToBig(rng, pair.concat(pickDistinct(rng, 3, 10, 99, 3, pair)));
  }
  function t0b(rng) {                       // count by 2s, 5s or 10s from a random start
    var step = rng.pick([2, 5, 10]);
    var start = step === 2 ? rng.int(1, 40) : step === 5 ? 5 * rng.int(1, 20) : 10 * rng.int(1, 10);
    return countTrain(rng, start, step, 5);
  }
  function t0c(rng) { return bigToSmall(rng, pickDistinct(rng, 5, 50, 200, 4)); }

  /* ----- island 1: Coin Cove ----- */
  function t1a(rng) {                       // 3- and 4-digit numbers with the same digits in different places
    var t = rng.int(1, 9), d = rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, 3);
    var perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    var vals = rng.shuffle(perms).slice(0, 4).map(function (p) { return t * 1000 + d[p[0]] * 100 + d[p[1]] * 10 + d[p[2]]; });
    vals.push(rng.int(100, 999));
    return smallToBig(rng, vals);
  }
  function t1b(rng) {                       // count by 3s or 4s, or back by 5s or 10s
    if (rng.chance(0.5)) return countTrain(rng, rng.int(1, 30), rng.pick([3, 4]), 5);
    var step = rng.pick([5, 10]);
    return countTrain(rng, 4 * step + rng.int(0, 40), -step, 5);
  }
  function t1c(rng) {                       // money, cents and dollars mixed, with a $1.05 / $1.50 style pair
    var d = rng.int(1, 3);
    var vals = [d * 100 + 5, d * 100 + 50];
    pickDistinct(rng, 2, 1, 19, 1).forEach(function (v) { vals.push(v * 5); });
    vals.push(rng.pick([(d + 1) * 100, (d + 1) * 100 + 20, (d + 1) * 100 + 75, (d + 2) * 100 + 50]));
    vals.sort(ascending);
    return train('money', 'Cheapest to most expensive', 'Think in cents. $1 is the same as 100c.', 'cheapest', 'most expensive',
      vals.map(function (c) { return card(SQ.maths.money(c), c); }), [], rng);
  }

  /* ----- island 2: Countdown Rock ----- */
  var FRACS = [[1, 8], [1, 4], [1, 3], [1, 2], [2, 3], [3, 4], [1, 1]];
  function t2a(rng) {                       // fractions with a shaded bar picture each
    var pick = rng.shuffle(FRACS).slice(0, 5).sort(function (x, y) { return x[0] / x[1] - y[0] / y[1]; });
    var cards = pick.map(function (f) { return card(f[1] === 1 ? '1 whole' : f[0] + '/' + f[1], f[0] / f[1], { num: f[0], den: f[1] }); });
    return train('fraction', 'Smallest to biggest', 'Look at how much of each bar is shaded.', 'smallest', 'biggest', cards, [], rng);
  }
  function sumCard(rng, op) {
    var a, b;
    if (op === 'mul') { a = rng.int(2, 9); b = rng.int(2, 9); return card(a + ' × ' + b, a * b); }
    if (op === 'add') { a = rng.int(4, 30); b = rng.int(3, 25); return card(a + ' + ' + b, a + b); }
    if (op === 'sub') { a = rng.int(12, 40); b = rng.int(3, a - 5); return card(a + ' − ' + b, a - b); }
    b = rng.int(2, 9); var q = rng.int(2, 9); return card(b * q + ' ÷ ' + b, q);
  }
  function t2b(rng) {                       // number sentences ordered by their answers
    var all = ['mul', 'add', 'sub', 'div'];
    var ops = rng.shuffle(all);
    ops.push(rng.pick(all));
    var cards = [], seen = {};
    ops.forEach(function (op) {
      var c = null, tries = 0;
      while (tries < 200 && (!c || seen[c.value])) { c = sumCard(rng, tries < 60 ? op : all[tries % 4]); tries++; }
      seen[c.value] = true; cards.push(c);
    });
    cards.sort(function (x, y) { return x.value - y.value; });
    return train('sum', 'Smallest answer to biggest answer', 'Work out each answer first.', 'smallest answer', 'biggest answer', cards, [], rng);
  }
  function t2c(rng) {                       // down by 7, up by 25, or doubling
    var k = rng.int(0, 2);
    if (k === 0) return countTrain(rng, rng.int(45, 95), -7, 5);
    if (k === 1) return countTrain(rng, rng.int(10, 90), 25, 5);
    return doubleTrain(rng, rng.int(2, 9), 5);
  }

  function round(id, title, makers) {
    return { id: id, title: title, make: function (rng) { return { trains: makers.map(function (m) { return m(rng); }) }; } };
  }
  SQ.rounds.train[0] = round('train-0', 'Backyard Express', [t0a, t0b, t0c]);
  SQ.rounds.train[1] = round('train-1', 'Pirate Express', [t1a, t1b, t1c]);
  SQ.rounds.train[2] = round('train-2', 'Rocket Express', [t2a, t2b, t2c]);

  /* ======================================================================== the game ======================================================================== */
  var GAP = 10, PLACES = ['ones', 'tens', 'hundreds', 'thousands'];
  var FS = [44, 40, 36, 32, 28, 26, 24];
  var FS_SMALL = [40, 36, 32, 28, 26, 24, 22, 20, 18];   // landscape phones (is-short): labels may go down to 18px
  var FS_PHONE = [28, 26, 24, 22, 20, 18];
  function sizeClass() { var c = document.documentElement.classList; return c.contains('is-phone') ? 'phone' : c.contains('is-short') ? 'short' : 'regular'; }

  // Every string a child can have read to them (and the card labels and hint text), for tests/speech.test.mjs.
  function speechStrings(round) {
    var out = [];
    round.trains.forEach(function (t) { out.push(t.rule, t.hint); t.cards.forEach(function (c) { out.push(c.label); if (t.kind === 'sum') out.push(c.label + ' = ' + c.value); }); });
    return out;
  }

  SQ.registerGame('train', {
    speechStrings: speechStrings,
    mount: function (root, round, api) {
      var el = SQ.ui.el;
      var trains = round.trains, ti = 0, tr = null, n = 0;
      var timers = [], offs = [], dragOffs = [], ro = null, dead = false, ready = false, moving = false, fitting = false;
      var slots = [], locked = [], given = [], tray = [], cards = [], carEls = [], slotEls = [], rows = [], link = null;
      var sel = null, mistakes = 0, busy = false, level = 0;
      var wrap, playEl, trainEl, trayEl, engine;

      function later(fn, ms) { var t = setTimeout(function () { if (!dead) fn(); }, ms); timers.push(t); return t; }
      function setReady(v) { ready = v; wrap.dataset.ready = v ? '1' : '0'; }

      wrap = el('div', { class: 'nt-wrap', dataset: { ready: '0' } });
      playEl = el('div', 'nt-play');
      wrap.appendChild(playEl);
      root.appendChild(wrap);

      /* ---------- build one train ---------- */
      function startTrain(i) {
        ti = i; tr = trains[i]; n = tr.cards.length;
        dragOffs.forEach(function (f) { try { f(); } catch (e) { /* ignore */ } });
        dragOffs = [];
        playEl.innerHTML = '';
        slots = []; locked = []; given = []; cards = []; carEls = []; slotEls = []; rows = []; link = null; sel = null; busy = true; mistakes = mistakes || 0;
        setReady(false);
        for (var k = 0; k < n; k++) { slots.push(null); locked.push(false); given.push(false); }
        tr.locked.forEach(function (k2) { slots[k2] = k2; locked[k2] = true; given[k2] = true; });
        tray = tr.tray.slice();

        var readBtn = SQ.ui.readButton(function () { return tr.rule; });
        readBtn.setAttribute('aria-label', 'Read it to me');
        var banner = el('div', 'nt-rule panel panel-soft', [
          el('div', 'nt-rule-main', [
            el('div', { class: 'nt-no', text: 'Train ' + (i + 1) + ' of ' + trains.length }),
            el('h2', { class: 'nt-rule-text', text: tr.rule }),
            el('div', { class: 'nt-sub', text: 'Drag the cards onto the train.' })
          ]),
          readBtn
        ]);

        engine = el('div', 'nt-engine', [
          el('div', 'nt-eng-stack'),
          el('div', 'nt-eng-body', [el('div', 'nt-eng-window', '🧑‍✈️'), el('div', 'nt-eng-lamp')]),
          el('div', 'nt-wheels', [el('i', 'nt-wheel'), el('i', 'nt-wheel')])
        ]);

        tr.cards.forEach(function (c, idx) {
          var slot = el('div', { class: 'nt-slot', dataset: { car: idx } });
          var car = el('div', { class: 'nt-car', dataset: { carriage: idx } }, [slot, el('div', 'nt-wheels', [el('i', 'nt-wheel'), el('i', 'nt-wheel')])]);
          car.appendChild(el('div', { class: 'nt-num', 'aria-hidden': 'true', text: String(idx + 1) }));   // phone: carriage numbers make the order plain
          if (idx === 0 && tr.startLabel) car.appendChild(el('div', { class: 'nt-tag nt-tag-start', text: tr.startLabel }));
          if (idx === n - 1 && tr.endLabel) car.appendChild(el('div', { class: 'nt-tag nt-tag-end', text: tr.endLabel }));
          car.addEventListener('click', function () { tapCar(idx); });
          slotEls.push(slot); carEls.push(car);

          var kids = [el('div', { class: 'nt-label', text: c.label })];
          if (c.frac) kids.push(el('div', { class: 'nt-bar', dataset: { num: c.frac.num, den: c.frac.den }, style: { '--den': String(c.frac.den) } }, [el('i', { style: { width: (c.frac.num / c.frac.den * 100) + '%' } })]));
          if (tr.kind === 'sum') kids.push(el('div', 'nt-ans'));
          kids.push(el('span', { class: 'nt-badge', 'aria-hidden': 'true' }));
          var cd = el('div', { class: 'tr-card nt-card', role: 'button', tabindex: '-1', dataset: { card: idx } }, kids);
          cd.addEventListener('click', function (e) { e.stopPropagation(); });
          dragOffs.push(SQ.drag.attach(cd, {
            targets: function () { return slotEls.filter(function (s, q) { return !locked[q]; }).concat([trayEl]); },
            disabled: function () { return busy || cardLocked(idx); },
            onStart: function () { sel = null; syncSel(); },
            onTap: function () { tapCard(idx); },
            onDrop: function (t) {
              if (!t) return false;
              var before = snapshot();
              place(idx, t === trayEl ? 'tray' : +t.dataset.car);
              api.sfx('drop');
              render(before, idx);
              afterMove();
              return true;
            }
          }));
          cards.push(cd);
        });

        trainEl = el('div', 'nt-train');
        trayEl = el('div', 'nt-tray panel panel-soft');
        trayEl.addEventListener('click', function () { tapTray(); });
        playEl.appendChild(banner); playEl.appendChild(trainEl); playEl.appendChild(trayEl);

        moving = true;
        layout();
        render();
        api.setProgress(i, trains.length, 'trains');
        trainEl.classList.add('is-arriving');
        banner.classList.add('anim-fade-in');
        later(function () {
          trainEl.classList.remove('is-arriving');
          moving = false;
          layout();
          busy = false; setReady(true);
        }, 820);
      }

      /* ---------- responsive layout: measure and fit ---------- */
      function setVars(c) {
        wrap.style.setProperty('--cw', c.cw + 'px');
        wrap.style.setProperty('--ch', c.ch + 'px');
        wrap.style.setProperty('--fs', c.fs + 'px');
        wrap.style.setProperty('--split', String(c.split));
        playEl.classList.toggle('is-compact', c.level === 1);
        var key = c.split + (c.phone ? 'p' : '');
        if (trainEl._split !== key) {
          trainEl._split = key;
          rows.forEach(function (r) { r.remove(); });
          if (link) { link.remove(); link = null; }
          rows = [];
          var row = el('div', 'nt-row'); row.appendChild(engine);
          rows.push(row);
          for (var k = 0; k < n; k++) {
            if (k > 0 && k % c.split === 0) { row = el('div', 'nt-row'); rows.push(row); }
            row.appendChild(carEls[k]);
          }
          rows.forEach(function (r) { trainEl.appendChild(r); });
          // phone: the track turns the corner from the end of the first row to the start of the second
          if (c.phone && rows.length > 1) {
            link = el('div', { class: 'nt-link', 'aria-hidden': 'true' }, [el('i', 'nt-l-h'), el('i', 'nt-l-r'), el('i', 'nt-l-l')]);
            trainEl.insertBefore(link, rows[1]);
          }
        }
        var tpad = c.phone ? 8 : c.level ? 8 : 14, tg = c.phone ? 8 : GAP;
        var inner = Math.max(1, trayEl.clientWidth - 2 * tpad);
        var per = Math.max(1, Math.floor((inner + tg) / (c.cw + tg)));
        var trows = Math.ceil(n / per);
        trayEl.style.minHeight = (trows * c.ch + (trows - 1) * tg + 2 * tpad + 6) + 'px';
      }
      function playFits() { return playEl.scrollHeight <= playEl.clientHeight + 1 && playEl.scrollWidth <= playEl.clientWidth + 1; }
      function textFits() {
        var room = sizeClass() === 'phone' ? 8 : 0;   // phone: the label keeps a little air from the card's edges
        return cards.every(function (c) {
          var l = c.firstChild;
          return c.scrollHeight <= c.clientHeight + 1 && c.scrollWidth <= c.clientWidth + 1 && l.scrollWidth <= l.clientWidth + 1 &&
            (!room || l.getBoundingClientRect().width <= c.clientWidth - 4 - room);
        });
      }
      // Largest card height that lets the whole play area fit, for a given base setting (null when even the smallest does not fit).
      function growCard(c, lo, hiMax) {
        var hi = hiMax;
        setVars(Object.assign({}, c, { ch: lo }));
        if (!playFits()) return null;
        while (hi - lo > 3) {
          var mid = Math.floor((hi + lo) / 2);
          setVars(Object.assign({}, c, { ch: mid }));
          if (playFits()) lo = mid; else hi = mid;
        }
        return lo;
      }
      function fitFont(c, list) {
        for (var f = 0; f < list.length; f++) { c.fs = list[f]; setVars(c); if (textFits()) return list[f]; }
        return 0;
      }
      // Phone: engine + about half the carriages on the first row, the rest on a second row; the tray below with every card showing.
      function fitPhone(W) {
        var tpad = 8, engW = 50, cg = 6, tg = 8, best = null;
        var split = n > 3 ? Math.ceil(n / 2) : n;
        var cwMax = Math.min(104, Math.floor((W - engW - split * cg) / split));
        var cws = [];
        [cwMax].concat(indexList(n).map(function (q) { return Math.min(cwMax, Math.floor((W - 2 * tpad - q * tg) / (q + 1))); })).forEach(function (v) { if (v >= 56 && cws.indexOf(v) < 0) cws.push(v); });
        cws.forEach(function (cw) {
          var c = { level: 0, phone: true, split: split, cw: cw, fs: FS_PHONE[FS_PHONE.length - 1], ch: 0 };
          var ch = growCard(c, 56, Math.min(120, Math.round(cw * 1.25)));
          if (!ch) return;
          c.ch = ch;
          var fs = fitFont(c, FS_PHONE);
          if (!fs || !playFits()) return;
          c.fs = fs; c.score = Math.min(ch, 92) + cw * 0.3 + fs * 1.5;
          if (!best || c.score > best.score) best = c;
        });
        return best || { level: 0, phone: true, split: split, cw: Math.max(56, Math.min(cwMax, 104)), ch: 56, fs: FS_PHONE[FS_PHONE.length - 1] };
      }
      function layout() {
        if (!playEl || !tr || fitting) return;
        var W = playEl.clientWidth, H = playEl.clientHeight;
        if (!W || !H) return;
        fitting = true;
        try {
          var cls = sizeClass();
          if (cls === 'phone') { setVars(fitPhone(W)); return; }
          var small = cls === 'short', cwMin = small ? 64 : 100, chMin = small ? 56 : 72, fsList = small ? FS_SMALL : FS;
          var splits = [n]; if (n > 3) splits.push(Math.ceil(n / 2));
          var best = null;
          for (var lv = 0; lv < 2 && !(best && best.ch >= 104); lv++) {
            var tpad = lv ? 8 : 14, engW = lv ? 72 : 92, found = null;
            splits.forEach(function (split) {
              var cwMax = Math.min(210, Math.floor((W - engW - split * GAP) / split));
              var cwTray = Math.floor((W - 2 * tpad - (n - 1) * GAP) / n);
              var cws = [];
              [cwMax, Math.min(cwMax, cwTray), cwMax - 30].forEach(function (v) { if (v >= cwMin && cws.indexOf(v) < 0) cws.push(v); });
              cws.forEach(function (cw) {
                var c = { level: lv, split: split, cw: cw, fs: fsList[fsList.length - 1], ch: 0 };
                var ch = growCard(c, chMin, Math.min(210, Math.round(cw * 1.7)));
                if (!ch) return;
                c.ch = ch;
                var fsOk = fitFont(c, fsList);
                if (!fsOk || !playFits()) return;
                c.fs = fsOk; c.score = c.ch + c.cw * 0.3 + c.fs * 0.8 + (split === n ? 24 : 0);
                if (!found || c.score > found.score) found = c;
              });
            });
            if (found && (!best || found.ch > best.ch)) best = found;
          }
          if (!best) {
            var sp = splits[splits.length - 1];
            best = { level: 1, split: sp, cw: Math.max(cwMin, Math.min(200, Math.floor((W - 72 - sp * GAP) / sp))), ch: small ? 56 : 100, fs: small ? 18 : 24 };
          }
          setVars(best);
        } finally { fitting = false; }
      }

      /* ---------- state moves ---------- */
      function cardLocked(c) { var k = slots.indexOf(c); return k >= 0 && locked[k]; }
      function place(c, to) {
        var from = slots.indexOf(c);
        if (from >= 0 && locked[from]) return;
        if (to === 'tray') {
          if (from >= 0) { slots[from] = null; tray.push(c); }
          return;
        }
        if (locked[to] || to === from) return;
        var occ = slots[to];
        if (from >= 0) slots[from] = occ;
        else {
          var tix = tray.indexOf(c);
          if (occ !== null) tray.splice(tix, 1, occ); else tray.splice(tix, 1);
        }
        slots[to] = c;
      }
      function snapshot() { return cards.map(function (c) { return c.isConnected ? c.getBoundingClientRect() : null; }); }
      function render(before, skip) {
        slotEls.forEach(function (s, k) {
          var c = slots[k];
          if (c !== null) s.appendChild(cards[c]);
          s.classList.toggle('is-full', c !== null);
          s.classList.toggle('is-right', locked[k] && !given[k]);
          carEls[k].classList.toggle('is-locked', locked[k]);
        });
        tray.forEach(function (c) { trayEl.appendChild(cards[c]); });
        trayEl.classList.toggle('is-empty', tray.length === 0 && locked.every(Boolean)); // "All aboard!" only when the whole train is right
        cards.forEach(function (c, i) {
          var k = slots.indexOf(i), lk = k >= 0 && locked[k], gv = k >= 0 && given[k];
          c.classList.toggle('is-locked', lk);
          c.classList.toggle('is-given', gv);
          c.classList.toggle('is-right', lk && !gv);
          c.lastChild.textContent = gv ? '🔒' : lk ? '✓' : '';
        });
        syncSel();
        if (before) cards.forEach(function (c, i) { if (i !== skip && before[i]) SQ.drag.flip(c, before[i]); });
      }
      function syncSel() { cards.forEach(function (c, i) { c.classList.toggle('is-selected', sel === i); }); }
      function afterMove() {
        if (busy || slots.some(function (v) { return v === null; })) return;
        busy = true;                       // the train is full: no more moves while it is checked
        later(check, 650);
      }

      /* ---------- tap to pick, tap to place ---------- */
      function tapCard(i) {
        if (busy) return;
        var k = slots.indexOf(i), before;
        if (sel === null) { sel = i; api.sfx('tap'); syncSel(); return; }
        if (sel === i) { sel = null; syncSel(); return; }
        before = snapshot();
        if (k >= 0) { place(sel, k); api.sfx('drop'); sel = null; render(before); afterMove(); return; }
        if (slots.indexOf(sel) >= 0) { place(sel, 'tray'); api.sfx('drop'); sel = null; render(before); return; }
        sel = i; api.sfx('tap'); syncSel();
      }
      function tapCar(k) {
        if (busy || sel === null || locked[k]) return;
        var before = snapshot();
        place(sel, k); api.sfx('drop'); sel = null; render(before); afterMove();
      }
      function tapTray() {
        if (busy || sel === null || slots.indexOf(sel) < 0) return;
        var before = snapshot();
        place(sel, 'tray'); api.sfx('drop'); sel = null; render(before);
      }

      /* ---------- the nudge: specific to the rule and to what the child did ---------- */
      function placeWord(a, b) {                 // first place (from the left) where two same-length numbers differ
        for (var i = 0; i < a.length; i++) if (a.charAt(i) !== b.charAt(i)) return PLACES[a.length - 1 - i];
        return null;
      }
      function nudgeText() {
        var cs = tr.cards, k, x, y, asc, w;
        if (tr.kind === 'pattern') {
          k = 1;
          for (var q = 0; q < n; q++) if (cs[slots[q]].value !== cs[q].value) { k = Math.max(1, q); break; }
          return tr.hint + ' After ' + cs[k - 1].label + ' comes ' + cs[k].label + '.';
        }
        for (k = 0; k < n - 1; k++) if (slots[k] > slots[k + 1]) break;
        if (k >= n - 1) return tr.hint;
        x = cs[slots[k]]; y = cs[slots[k + 1]];   // y has to come before x
        asc = cs[0].value < cs[n - 1].value;
        if (tr.kind === 'number') {
          w = x.label.length === y.label.length ? placeWord(x.label, y.label) : null;
          return (w ? 'Look at the ' + w + ' first.' : 'Count the digits first.') + ' ' + y.label + (asc ? ' is smaller than ' : ' is bigger than ') + x.label + '.';
        }
        if (tr.kind === 'money') return tr.hint.split('.')[0] + '. ' + y.label + ' is cheaper than ' + x.label + '.';
        if (tr.kind === 'sum') return tr.hint + ' ' + y.label + ' = ' + y.value + ' is smaller than ' + x.label + ' = ' + x.value + '.';
        return tr.hint + ' ' + y.label + ' is smaller than ' + x.label + '.';
      }

      /* ---------- check ---------- */
      function check() {
        var right = slots.map(function (c, k) { return tr.cards[c].value === tr.cards[k].value; });
        if (right.every(Boolean)) { win(); return; }
        mistakes++;
        api.nudge(nudgeText());
        api.sfx('wrong');
        slots.forEach(function (c, k) { if (right[k]) locked[k] = true; });
        render();
        slots.forEach(function (c, k) { if (!locked[k]) cards[c].classList.add('anim-shake'); });
        later(function () {
          var before = snapshot();
          slots.forEach(function (c, k) {
            if (!locked[k]) { cards[c].classList.remove('anim-shake'); tray.push(c); slots[k] = null; }
          });
          busy = false;
          render(before);
        }, 560);
      }

      function win() {
        slots.forEach(function (c, k) { locked[k] = true; });
        render();
        api.sfx('win');
        api.setProgress(ti + 1, trains.length, 'trains');
        var last = ti === trains.length - 1, wait = 0;
        if (tr.kind === 'sum') {
          cards.forEach(function (c) { var a = c.querySelector('.nt-ans'); a.textContent = '= ' + tr.cards[+c.dataset.card].value; a.classList.add('is-shown'); });
          wait = 1300;
        }
        setReady(false);
        later(function () { trainEl.classList.add('is-happy'); }, 150);
        later(function () {
          moving = true;
          trainEl.classList.remove('is-happy');
          trainEl.classList.add('is-going');
          var puffs = 0;
          (function puff() {
            if (puffs++ > 9) return;
            var p = el('span', { class: 'nt-puff', text: '💨' });
            engine.appendChild(p);
            later(function () { p.remove(); }, 1100);
            later(puff, 170);
          })();
        }, 900 + wait);
        later(function () {
          if (last) api.complete({ mistakes: mistakes });
          else startTrain(ti + 1);
        }, 2900 + wait);
      }

      SQ.debug.trainState = function () { return { train: ti, mistakes: mistakes, ready: ready }; };
      SQ.debug.trainGoto = function (i) { startTrain(i); };

      startTrain(0);
      var onClass = function () { if (!moving) layout(); };
      window.addEventListener('sq:sizeclass', onClass); offs.push(function () { window.removeEventListener('sq:sizeclass', onClass); });
      if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(function () { if (!moving) layout(); }); ro.observe(playEl); }
      else { var onR = function () { if (!moving) layout(); }; window.addEventListener('resize', onR); offs.push(function () { window.removeEventListener('resize', onR); }); }

      return function cleanup() {
        dead = true;
        timers.forEach(clearTimeout);
        dragOffs.concat(offs).forEach(function (f) { try { f(); } catch (e) { /* ignore */ } });
        if (ro) ro.disconnect();
        delete SQ.debug.trainState; delete SQ.debug.trainGoto;
        SQ.speech.stop();
      };
    }
  });
})();
