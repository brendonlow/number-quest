/* Number Quest: Treasure Trail (type 'pages'). Skill: number facts, each page with a picture model.

   ROUND DATA SHAPE (what SQ.rounds.pages[island].make(rng) returns; the shell passes it to mount as `round`):
     { pages: [ P, P, P, P ] }          exactly 4 pages, 4 DIFFERENT kinds, in random order
     P = { kind,                        badge text: 'ADD' | 'TAKE AWAY' | 'TIMES' | 'SHARE' | 'TIME' | 'MONEY' | 'PATTERN' | 'MISSING NUMBER'
           text,                        one or two short adventure sentences (14 words or fewer each)
           model,                       the picture model, see below
           q,                           the question, e.g. '34 + 20 = ?' or 'What time is it?'
           options: [s, s, s],          three answer strings, already formatted for the child ('54', 'half past 3', '4:35', '$1.50')
           answer,                      index (0..2) of the right option
           explain,                     one line shown after a right answer
           hint,                        one line shown (api.nudge) after a miss; points at the model, never says the answer
           check }                      the raw numbers of the problem, so a test can recompute the answer independently:
         { op:'add', a, b }  { op:'sub', a, b }  { op:'times', a:rows, b:cols }  { op:'share', total, groups }
         { op:'clock', h, m }  { op:'elapsed', start:'3:40', mins }  { op:'coins', coins:[cents,...] }
         { op:'change', paid, cost }  (cents)  { op:'missing', form:'□ + 37 = 82' }
         { op:'pattern', tiles:[n,n,null,n,n,n], rule:{type:'add'|'mul', step} }
     model.type is one of
         numberline { dir:'up'|'down', points:[label,...], hops:[label,...], unknown?:{kind:'point'|'hop', i} }
                    points are printed under the line (the landing point is '?'), hops are drawn arcs between neighbours.
                    dir 'down' puts the first point on the right (take away). unknown = the '?' that fills in after a right answer.
         array      { rows, cols, icon }              rows x cols emoji in a grid
         groups     { groups, per, icon }             `groups` pods with `per` emoji in each
         clock      { h, m }                          analogue face; hands drawn from h and m
         coins      { coins:[cents,...] }             Australian coins drawn in CSS (5, 10, 20, 50 silver; 100, 200 gold)
         pattern    { tiles:[n|null,...] }            number tiles, null is the blank tile (fills in after a right answer)

   KINDS PER ISLAND (the rng picks 4 different ones):
     0 Tally Bay:  ADD, TAKE AWAY (within 100, number line), TIMES (2, 5, 10), TIME (o'clock / half / quarter past), PATTERN (by 2s, 5s, 10s)
     1 Coin Cove:  ADD, TAKE AWAY (3-digit), TIMES (3, 4), SHARE, TIME (nearest 5 min, digital options), MONEY (total of 3-5 coins)
     2 Countdown Rock: MISSING NUMBER, TIMES (6, 8), TIME (elapsed), MONEY (change from $5 / $10), PATTERN (down 7, up 25, doubling)

   TO ADD OR CHANGE A KIND: write a generator `function (rng, isl)` that returns a page P (use build3() for the options, so the
   two wrong ones are plausible slips), register it in GEN under its badge name, and list the name in POOLS[island].
   Wording lives in the template arrays next to each generator ({n} {He} {he} {things} {a} {b} ... are filled by fill()).
   All randomness comes from `rng`; make() is a pure function of it. */
(function () {
  'use strict';
  var SQ = window.SQ;
  var el = SQ.ui.el;
  var MINUS = '−', TIMES = '×', DIVIDE = '÷', BOX = '□';

  /* =====================================================================
     Generators
     ===================================================================== */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fill(tpl, v) { return tpl.replace(/\{(\w+)\}/g, function (m, k) { return v[k] === undefined ? m : v[k]; }); }
  function dollars(c) { return SQ.maths.money(c); }
  function sum(list) { return list.reduce(function (s, v) { return s + v; }, 0); }

  var F_NAMES = ['Mia', 'Zoe', 'Ava', 'Lily', 'Ruby', 'Matilda', 'Indi', 'Tilly'];
  var M_NAMES = ['Jack', 'Noah', 'Ben', 'Leo', 'Sam', 'Kai', 'Ollie', 'Harry'];
  function person(rng) {
    var f = rng.chance(0.5);
    return f ? { n: rng.pick(F_NAMES), he: 'she', He: 'She' } : { n: rng.pick(M_NAMES), he: 'he', He: 'He' };
  }

  // Things to count (add / take away), by island: backyard, pirates and markets, space.
  var THINGS = [
    ['daisies', 'snails', 'seeds', 'pebbles', 'dog biscuits', 'stickers', 'marbles', 'worms'],
    ['shells', 'pearls', 'oranges', 'fish', 'coconuts', 'crabs', 'bananas', 'barrels'],
    ['stars', 'moon rocks', 'batteries', 'crystals', 'bolts', 'robot parts', 'space seeds', 'comets']
  ];
  var PLACES = [['garden', 'backyard', 'pet shop'], ['market', 'harbour', 'treasure chest'], ['rocket', 'space station', 'robot shop']];
  // Things that can be drawn in an array or in groups.
  var ITEMS = [
    [{ icon: '🥕', pl: 'carrots' }, { icon: '🌻', pl: 'sunflowers' }, { icon: '🍓', pl: 'strawberries' }, { icon: '🐞', pl: 'ladybirds' }, { icon: '🐟', pl: 'fish' }],
    [{ icon: '🐚', pl: 'shells' }, { icon: '🥥', pl: 'coconuts' }, { icon: '🍊', pl: 'oranges' }, { icon: '🦀', pl: 'crabs' }, { icon: '🐟', pl: 'fish' }],
    [{ icon: '⭐', pl: 'stars' }, { icon: '🔋', pl: 'batteries' }, { icon: '💎', pl: 'crystals' }, { icon: '🔩', pl: 'bolts' }, { icon: '🪐', pl: 'planets' }]
  ];

  // Three options (the right one and two plausible slips), shuffled. cands = the slips we want, fall = back-ups.
  function build3(rng, correct, cands, fall, valid, fmt) {
    var seen = {};
    seen[correct] = 1;
    function clean(list) {
      var out = [];
      list.forEach(function (v) { if (typeof v === 'number' && isFinite(v) && valid(v) && !seen[v]) { seen[v] = 1; out.push(v); } });
      return out;
    }
    var primary = clean(cands), back = clean(fall);
    var picks = rng.shuffle(primary).slice(0, 2);
    if (picks.length < 2) picks = picks.concat(rng.shuffle(back).slice(0, 2 - picks.length));
    var all = rng.shuffle([correct].concat(picks));
    return { options: all.map(fmt), answer: all.indexOf(correct) };
  }
  function page(kind, text, model, q, built, explain, hint, check) {
    return { kind: kind, text: text, model: model, q: q, options: built.options, answer: built.answer, explain: explain, hint: hint, check: check };
  }
  function plain(v) { return String(v); }
  function line(dir, points, hops, unknown) {
    var m = { type: 'numberline', dir: dir, points: points, hops: hops };
    if (unknown) m.unknown = unknown;
    return m;
  }

  /* ---------- ADD and TAKE AWAY ---------- */
  var ADD_T = [
    '{n} has {a} {things}. {He} finds {b} more.',
    'There are {a} {things} in the {place}. {b} more are added.',
    '{n} counts {a} {things} on Monday and {b} more on Tuesday.'
  ];
  var SUB_T = [
    '{n} has {a} {things}. {He} gives {b} away.',
    'There are {a} {things} in the {place}. {b} are taken away.',
    'A crate holds {a} {things}. {n} takes out {b}.'
  ];
  // Hop sizes for the number line. Island 0: tens one at a time, or a single digit bridged through the next ten. Island 1: place values.
  function hopSizes(op, a, b, isl) {
    if (isl === 0) {
      if (b % 10 === 0) { var h = []; for (var i = 0; i < b / 10; i++) h.push(10); return h; }
      var first = op === 'add' ? 10 - (a % 10) : a % 10;
      return (first > 0 && b > first) ? [first, b - first] : [b];
    }
    return [Math.floor(b / 100) * 100, Math.floor(b / 10) % 10 * 10, b % 10].filter(function (x) { return x > 0; });
  }
  function genAddSub(op) {
    var add = op === 'add';
    return function (rng, isl) {
      var P = person(rng), things = rng.pick(THINGS[isl]), place = rng.pick(PLACES[isl]);
      var a, b;
      if (isl === 0) {
        b = rng.chance(0.5) ? rng.int(1, 5) * 10 : rng.int(2, 9);
        a = add ? rng.int(11, 100 - b) : rng.int(Math.max(b + 10, 21), 99);
      } else {
        var type = rng.int(0, 2);
        if (type === 0) b = rng.int(3, 9) * 10;
        else if (type === 1) b = rng.int(1, 2) * 100 + rng.int(1, 9) * 10;
        else b = rng.int(1, 9) * 10 + rng.int(1, 9);
        a = add ? rng.int(101, 999 - b) : rng.int(b + 100, 999);
      }
      var ans = add ? a + b : a - b;
      var text = fill(rng.pick(add ? ADD_T : SUB_T), { n: P.n, He: P.He, a: a, b: b, things: things, place: place });
      var hops = hopSizes(op, a, b, isl);
      var pts = [String(a)], labels = [], v = a;
      hops.forEach(function (h, i) {
        v += add ? h : -h;
        pts.push(i === hops.length - 1 ? '?' : String(v));
        labels.push((add ? '+' : MINUS) + h);
      });
      var model = line(add ? 'up' : 'down', pts, labels, { kind: 'point', i: hops.length });
      var cands = [ans + 10, ans - 10, ans + 1, ans - 1, add ? Math.abs(a - b) : a + b];
      if (isl === 1) cands.push(ans + 100, ans - 100);
      var top = isl === 0 ? 100 : 999;
      var built = build3(rng, ans, cands, [ans + 2, ans - 2, ans + 5, ans - 5, ans + 20, ans - 20], function (x) { return x >= 0 && x <= top; }, plain);
      // hint: points at the first hop, never at the landing
      var step1 = add ? a + hops[0] : a - hops[0];
      var verb = add ? 'on' : 'back';
      var hint;
      if (hops.length === 1) {
        if (hops[0] === 10) hint = 'One hop of 10 from ' + a + '. Count ' + verb + ' 10.';
        else if (hops[0] < 10) hint = 'Count ' + verb + ' ' + hops[0] + ' from ' + a + ', one at a time.';
        else hint = 'Hop ' + verb + ' 10 at a time from ' + a + ': ' + (add ? a + 10 : a - 10) + ', and on.';
      } else if (isl === 0 && b % 10 === 0) {
        hint = 'Hop ' + verb + ' 10 at a time from ' + a + ': ' + step1 + ', and on.';
      } else {
        hint = 'Start at ' + a + '. First hop ' + (add ? '+' : MINUS) + hops[0] + ' to ' + step1 + '.';
      }
      var explain = a + (add ? ' + ' : ' ' + MINUS + ' ') + b + ' = ' + ans + '. Hopping ' + (add ? 'on ' : 'back ') + b + ' from ' + a + ' lands on ' + ans + '.';
      return page(add ? 'ADD' : 'TAKE AWAY', text, model, a + (add ? ' + ' : ' ' + MINUS + ' ') + b + ' = ?', built, explain, hint, { op: op, a: a, b: b });
    };
  }

  /* ---------- TIMES (array) ---------- */
  var TIMES_T = [
    '{n} lines up {things} in {rows} rows. Each row has {cols}.',
    'There are {rows} rows of {things}. Each row has {cols}.',
    '{n} sets out {rows} rows of {things}. Each row has {cols}.'
  ];
  function genTimes(rng, isl) {
    var P = person(rng), item = rng.pick(ITEMS[isl]);
    var t = rng.pick([[2, 5, 10], [3, 4], [6, 8]][isl]);
    var n = isl === 0 ? (t === 10 ? rng.int(2, 7) : rng.int(2, 9)) : (isl === 1 ? rng.int(2, 9) : rng.int(3, 9));
    var rows = Math.min(t, n), cols = Math.max(t, n), ans = t * n;
    var text = fill(rng.pick(TIMES_T), { n: P.n, things: item.pl, rows: rows, cols: cols });
    var built = build3(rng, ans, [t * (n + 1), t * (n - 1), (t + 1) * n, rows + cols, ans + 10, ans - 10], [ans + 1, ans - 1, ans + 2, ans - 2, ans + 5, ans - 5],
      function (x) { return x > 1 && x <= 100; }, plain);
    return page('TIMES', text, { type: 'array', rows: rows, cols: cols, icon: item.icon }, rows + ' ' + TIMES + ' ' + cols + ' = ?', built,
      rows + ' ' + TIMES + ' ' + cols + ' = ' + ans + '. ' + rows + ' rows of ' + cols + ' make ' + ans + '.',
      'Each row has ' + cols + '. Skip count by ' + cols + 's, ' + rows + ' times.', { op: 'times', a: rows, b: cols });
  }

  /* ---------- SHARE (groups) ---------- */
  // u = what one share is called; the text, hint and explanation all use it (the picture shows one box per share)
  var SHARE_T = [
    { t: '{n} shares {total} {things} equally between {g} {who}.', who: true },
    { t: '{n} packs {total} {things} into {g} equal bags.', u: 'bag' },
    { t: '{total} {things} are shared equally between {g} {who}.', who: true }
  ];
  function genShare(rng, isl) {
    var P = person(rng), item = rng.pick(ITEMS[isl]);
    var g = rng.pick([2, 3, 4, 5, 10]);
    var q = rng.int(2, Math.min(10, Math.floor(40 / g)));
    var total = g * q;
    var tpl = rng.pick(SHARE_T), who = rng.pick([['pirates', 'pirate'], ['sailors', 'sailor'], ['friends', 'friend']]);
    var u = tpl.who ? who[1] : tpl.u;
    var text = fill(tpl.t, { n: P.n, total: total, things: item.pl, g: g, who: who[0] });
    var built = build3(rng, q, [q + 1, q - 1, g, total - g, q + 2], [q + 3, q - 2, q + 4, q + 5], function (x) { return x >= 1 && x <= 50; }, plain);
    return page('SHARE', text, { type: 'groups', groups: g, per: q, icon: item.icon }, total + ' ' + DIVIDE + ' ' + g + ' = ?', built,
      total + ' ' + DIVIDE + ' ' + g + ' = ' + q + '. Each ' + u + ' gets ' + q + '.',
      'Look at one ' + u + ' in the picture. How many are in it?', { op: 'share', total: total, groups: g });
  }

  /* ---------- TIME (read a clock) and TIME (elapsed) ---------- */
  function norm(t) { return ((t % 720) + 720) % 720; }
  function digital(t) { t = norm(t); return (Math.floor(t / 60) || 12) + ':' + pad2(t % 60); }
  function words(t) {
    t = norm(t);
    var h = Math.floor(t / 60) || 12, m = t % 60;
    return m === 0 ? h + " o'clock" : (m === 15 ? 'quarter past ' + h : 'half past ' + h);
  }
  var CLOCK_T = [
    ['{n} checks the clock before walking the dog.', 'The garden clock shows when to feed the pets.', 'It is time for afternoon tea. Look at the clock.'],
    ["The ship's bell rings. Look at the clock.", '{n} checks the clock at the market.', 'The harbour clock is ticking. Look closely.']
  ];
  function genClock(rng, isl) {
    var P = person(rng);
    var h = rng.int(1, 12);
    var m = isl === 0 ? rng.pick([0, 15, 30]) : rng.int(0, 11) * 5;
    var t = (h % 12) * 60 + m;
    var hr = h % 12;
    var swapped = ((m / 5) % 12) * 60 + (hr * 5) % 60;
    var cands, fall, valid, fmt;
    if (isl === 0) {
      cands = [swapped, hr * 60 + 0, hr * 60 + 15, hr * 60 + 30, t + 60, t - 60];
      fall = [t + 120, t - 120, ((hr + 1) % 12) * 60 + 30, ((hr + 11) % 12) * 60 + 15];
      valid = function (x) { return x % 60 === 0 || x % 60 === 15 || x % 60 === 30; };
      fmt = words;
    } else {
      cands = [swapped, t + 60, t - 60, t + 5, t - 5, hr * 60 + m / 5];
      fall = [t + 10, t - 10, t + 15, t - 15, t + 120];
      valid = function () { return true; };
      fmt = digital;
    }
    cands = cands.map(norm); fall = fall.map(norm);
    var built = build3(rng, t, cands, fall, valid, fmt);
    var n = m / 5 || 12, nextH = h % 12 + 1;
    var correct = fmt(t);
    // The hour hand is drawn part of the way round, so the words name the two hours it sits between (or the one it points at on the hour).
    var between = 'The short hand is between ' + h + ' and ' + nextH + ', so the hour is ' + h + '.';
    var explain;
    if (m === 0) explain = 'The long hand points straight up to 12, so it is exactly on the hour. The short hand points to ' + h + ', so it is ' + correct + '.';
    else explain = 'The long hand points to ' + n + ', which is ' + m + ' minutes. ' + between + ' So it is ' + correct + '.';
    var hint = m === 0 ? 'Short hand points to ' + h + '. Long hand points straight up to 12.'
      : 'Short hand is between ' + h + ' and ' + nextH + ', so the hour is ' + h + '. Long hand on ' + n + ': ' + m + ' min.';
    return page('TIME', fill(rng.pick(CLOCK_T[isl]), { n: P.n }), { type: 'clock', h: h, m: m }, 'What time is it?', built, explain, hint, { op: 'clock', h: h, m: m });
  }
  var ELAPSED_T = [
    ['The rocket leaves at {s}. The trip takes {mins} minutes.', 'When does it land?'],
    ['A robot starts charging at {s}. It takes {mins} minutes.', 'When is it fully charged?'],
    ['The space bus leaves at {s}. The ride takes {mins} minutes.', 'When does it arrive?']
  ];
  function genElapsed(rng) {
    var h = rng.int(1, 11), m = rng.int(0, 11) * 5, mins = rng.int(5, 17) * 5;
    var st = h * 60 + m, end = norm(st + mins);
    var tpl = rng.pick(ELAPSED_T);
    var start = h + ':' + pad2(m);
    // hops: up to the next hour, then whole hours, then what is left
    var pts = [start], hops = [], left = mins, cur = st;
    function hop(x, label) { cur += x; left -= x; hops.push(label); pts.push(digital(cur)); }
    if (m > 0 && left > 60 - m) hop(60 - m, '+' + (60 - m) + ' min');
    if (left >= 60) hop(60, '+1 hour');
    if (left > 0) hop(left, '+' + left + ' min');
    pts[pts.length - 1] = '?';
    var cands = [end + 60, end - 60, end + 10, end - 10, end + 5, end - 5].map(norm);
    var built = build3(rng, end, cands, [end + 15, end - 15, end + 20, end - 20, end + 120].map(norm), function () { return true; }, digital);
    return page('TIME', fill(tpl[0], { s: start, mins: mins }), line('up', pts, hops, { kind: 'point', i: hops.length }), tpl[1], built,
      start + ' + ' + mins + ' minutes = ' + digital(end) + '.',
      hops.length === 1 ? 'Start at ' + start + '. Count on in hops of 5 minutes.' : 'Start at ' + start + '. First hop ' + hops[0] + ' to ' + pts[1] + '.', { op: 'elapsed', start: start, mins: mins });
  }

  /* ---------- MONEY (total of coins, change) ---------- */
  var COIN_T = ['{n} finds some coins at the market stall.', "{n} empties the pirate's coin bag.", 'The treasure chest holds a few coins.'];
  var COIN_BAG = [5, 5, 10, 10, 20, 20, 20, 50, 50, 50, 100, 100, 200];
  function genCoins(rng) {
    var P = person(rng), coins, tries = 0;
    do {
      var k = rng.int(3, 5);
      coins = [];
      for (var i = 0; i < k; i++) coins.push(rng.pick(COIN_BAG));
      tries++;
    } while (tries < 40 && (sum(coins) > 450 || coins.every(function (c) { return c === coins[0]; })));
    coins.sort(function (x, y) { return y - x; });
    var total = sum(coins);
    var cands = [total + 10, total - 10, total + 50, total - 50, total - coins[coins.length - 1], total - coins[0]];
    var built = build3(rng, total, cands, [total + 5, total - 5, total + 20, total - 20, total + 100, total - 100],
      function (x) { return x >= 5 && x % 5 === 0; }, dollars);
    return page('MONEY', fill(rng.pick(COIN_T), { n: P.n }), { type: 'coins', coins: coins }, 'How much money is this?', built,
      coins.map(dollars).join(' + ') + ' = ' + dollars(total) + '.',
      'Add the biggest first: ' + dollars(coins[0]) + ' + ' + dollars(coins[1]) + ' = ' + dollars(coins[0] + coins[1]) + ', then the rest.', { op: 'coins', coins: coins });
  }
  var CHANGE_T = ['{n} buys a space snack for {cost}. {He} pays with a {paid} note.', 'A robot battery costs {cost}. {n} pays with a {paid} note.'];
  function genChange(rng) {
    var P = person(rng);
    var paid = rng.pick([500, 1000]);
    var cost = (paid === 500 ? rng.int(1, 4) : rng.int(3, 9)) * 100 + rng.int(1, 19) * 5;
    var change = paid - cost;
    var costD = Math.floor(cost / 100), costC = cost % 100;
    var cands = [(paid / 100 - costD) * 100 + costC, change + 100, change - 100, change + 10, change - 10];
    var built = build3(rng, change, cands, [change + 20, change - 20, change + 5, change - 5, change + 50], function (x) { return x >= 5 && x % 5 === 0 && x < paid; }, dollars);
    var nextD = (costD + 1) * 100;
    var pts = [dollars(cost), dollars(nextD), dollars(paid)], hops = ['?', '?'];
    if (nextD === paid) { pts = [dollars(cost), dollars(paid)]; hops = ['?']; }
    return page('MONEY', fill(rng.pick(CHANGE_T), { n: P.n, He: P.He, cost: dollars(cost), paid: dollars(paid) }), line('up', pts, hops),
      'How much change?', built, dollars(paid) + ' ' + MINUS + ' ' + dollars(cost) + ' = ' + dollars(change) + '. Count up from ' + dollars(cost) + ' to ' + dollars(paid) + '.',
      'Count up from ' + dollars(cost) + ' to the next dollar first.', { op: 'change', paid: paid, cost: cost });
  }

  /* ---------- PATTERN ---------- */
  var PATTERN_T = [
    ['{n} hops along the stepping stones. One stone has no number.', 'The garden path has numbered stones. One number is missing.', '{n} lines up numbered flower pots. One pot is blank.'],
    null,
    ["The rocket's code panel shows a pattern. One tile fell off.", 'A robot beeps a number pattern. One beep was missed.', 'Stars blink in a number pattern. One star is dark.']
  ];
  PATTERN_T[1] = PATTERN_T[0];
  function genPattern(rng, isl) {
    var P = person(rng), full = [], rule;
    if (isl === 0) {
      var step = rng.pick([2, 5, 10]), up = rng.chance(0.7);
      var start = up ? step * rng.int(1, 6) : step * rng.int(6, 12);
      rule = { type: 'add', step: up ? step : -step };
      for (var i = 0; i < 6; i++) full.push(start + rule.step * i);
    } else {
      var which = rng.int(0, 2), s;
      if (which === 0) { s = rng.int(45, 95); rule = { type: 'add', step: -7 }; }
      else if (which === 1) { s = rng.int(0, 40); rule = { type: 'add', step: 25 }; }
      else { s = rng.int(1, 5); rule = { type: 'mul', step: 2 }; }
      for (var j = 0; j < 6; j++) full.push(rule.type === 'add' ? s + rule.step * j : s * Math.pow(2, j));
    }
    var gap = rng.int(1, 4), ans = full[gap];
    var tiles = full.map(function (v, i) { return i === gap ? null : v; });
    var slip = gap >= 2 ? full[gap - 1] + (full[gap - 1] - full[gap - 2]) : full[gap + 1] - (full[gap + 2] - full[gap + 1]);
    var built = build3(rng, ans, [slip, ans + 1, ans - 1, ans + 10, ans - 10], [ans + 2, ans - 2, ans + 3, ans - 3, ans + 5, ans - 5, ans + 20],
      function (x) { return x >= 1 && x <= 250 && full.indexOf(x) < 0; }, plain);
    var how = rule.type === 'mul' ? 'doubles each time' : (rule.step > 0 ? 'goes up by ' + rule.step : 'goes down by ' + (-rule.step));
    return page('PATTERN', fill(rng.pick(PATTERN_T[isl]), { n: P.n }), { type: 'pattern', tiles: tiles }, 'Which number is missing?', built,
      'The pattern ' + how + '. So the missing number is ' + ans + '.',
      'Find the jump between two numbers next to each other.', { op: 'pattern', tiles: tiles.slice(), rule: rule });
  }

  /* ---------- MISSING NUMBER ---------- */
  var MISSING_T = ["The robot's door code has a missing number.", "A rocket's control panel needs a missing number.", '{n} must fix the space lock.'];
  function genMissing(rng, isl) {
    var P = person(rng), item = rng.pick(ITEMS[isl]);
    var f = rng.int(0, 3), form, ans, model, cands, hint, explain, a, b, c;
    if (f === 0) {
      a = rng.int(12, 59); ans = rng.int(15, 99 - a); b = ans + a;
      form = BOX + ' + ' + a + ' = ' + b;
      model = line('up', ['?', String(b)], ['+' + a], { kind: 'point', i: 0 });
      cands = [ans + 10, ans - 10, ans + 1, ans - 1, a + b];
      hint = 'Hop back ' + a + ' from ' + b + ' on the line.';
      explain = b + ' ' + MINUS + ' ' + a + ' = ' + ans + ', so ' + ans + ' + ' + a + ' = ' + b + '.';
    } else if (f === 1) {
      b = rng.int(40, 99); ans = rng.int(10, b - 10); c = b - ans;
      form = b + ' ' + MINUS + ' ' + BOX + ' = ' + c;
      model = line('down', [String(b), String(c)], [MINUS + '?'], { kind: 'hop', i: 0 });
      cands = [ans + 10, ans - 10, ans + 1, ans - 1, b + c];
      hint = 'How far is it from ' + c + ' up to ' + b + '?';
      explain = b + ' ' + MINUS + ' ' + ans + ' = ' + c + '.';
    } else if (f === 2) {
      a = rng.int(12, 59); c = rng.int(10, 99 - a); ans = a + c;
      form = BOX + ' ' + MINUS + ' ' + a + ' = ' + c;
      model = line('down', ['?', String(c)], [MINUS + a], { kind: 'point', i: 0 });
      cands = [ans + 10, ans - 10, ans + 1, ans - 1, Math.abs(c - a)];
      hint = 'Hop on ' + a + ' from ' + c + ' on the line.';
      explain = ans + ' ' + MINUS + ' ' + a + ' = ' + c + ', so ' + c + ' + ' + a + ' = ' + ans + '.';
    } else {
      var k = rng.pick([3, 4, 5, 6]); ans = rng.int(3, 9); b = k * ans;
      form = BOX + ' ' + TIMES + ' ' + k + ' = ' + b;
      model = { type: 'groups', groups: ans, per: k, icon: item.icon };
      cands = [ans + 1, ans - 1, ans + 2, b - k, k + 1];
      hint = 'Skip count by ' + k + 's until you reach ' + b + '.';
      explain = ans + ' ' + TIMES + ' ' + k + ' = ' + b + '. Count the groups of ' + k + '.';
    }
    var built = build3(rng, ans, cands, [ans + 2, ans - 2, ans + 5, ans - 5, ans + 3, ans - 3], function (x) { return x >= 1 && x <= 120; }, plain);
    return page('MISSING NUMBER', fill(rng.pick(MISSING_T), { n: P.n }), model, 'What number fits? ' + form, built, explain, hint, { op: 'missing', form: form });
  }

  var GEN = {
    'ADD': genAddSub('add'),
    'TAKE AWAY': genAddSub('sub'),
    'TIMES': genTimes,
    'SHARE': genShare,
    'TIME': function (rng, isl) { return isl === 2 ? genElapsed(rng) : genClock(rng, isl); },
    'MONEY': function (rng, isl) { return isl === 2 ? genChange(rng) : genCoins(rng); },
    'PATTERN': genPattern,
    'MISSING NUMBER': genMissing
  };
  var POOLS = [
    ['ADD', 'TAKE AWAY', 'TIMES', 'TIME', 'PATTERN'],
    ['ADD', 'TAKE AWAY', 'TIMES', 'SHARE', 'TIME', 'MONEY'],
    ['MISSING NUMBER', 'TIMES', 'TIME', 'MONEY', 'PATTERN']
  ];
  function makeRound(isl) {
    return function (rng) {
      var kinds = rng.shuffle(POOLS[isl]).slice(0, 4);
      return { pages: kinds.map(function (k) { return GEN[k](rng, isl); }) };
    };
  }
  SQ.rounds.pages[0] = { id: 'pages-0', title: 'Tally Bay Trail', make: makeRound(0) };
  SQ.rounds.pages[1] = { id: 'pages-1', title: 'Coin Cove Trail', make: makeRound(1) };
  SQ.rounds.pages[2] = { id: 'pages-2', title: 'Countdown Rock Trail', make: makeRound(2) };

  /* =====================================================================
     Picture models (inline SVG and CSS)
     ===================================================================== */
  var SVGNS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs, kids) {
    var n = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }
  function svgRoot(w, h, cls) {
    return svg('svg', { viewBox: '0 0 ' + w + ' ' + h, preserveAspectRatio: 'xMidYMid meet', class: 'pg-svg ' + (cls || ''), role: 'img' });
  }

  // g = the room the picture has ({ w, h } in screen px) on phones and small tablets, else null: then the classic 720 x 176 drawing is used.
  function numberLine(m, g) {
    var s = g ? Math.max(1, Math.min(1.4, g.w / 340)) : 1;
    var fsL = Math.round(18 * s), fsH = Math.round(17 * s), rise = 46, pad = 64, W = 720, H = 176, y = 112, yl = y + 50, yh = y - 6 - rise - 12;
    if (g) {
      W = Math.round(g.w); pad = Math.round(Math.min(44, Math.max(30, W * 0.1)));
      rise = Math.round(Math.max(24, Math.min(Math.max(58 * s, g.h * 0.3), g.h - fsH - fsL - 58)));
      y = fsH + rise + 24; yl = y + fsL + 18; H = yl + 10; yh = y - 6 - rise - 7;
    }
    var n = m.points.length, step = (W - 2 * pad) / (n - 1), tk = g ? 11 : 14, head = g ? 8 : 9, dotR = g ? 7 : 9;
    var root = svgRoot(W, H, 'pg-nl');
    function X(i) { return m.dir === 'down' ? W - pad - i * step : pad + i * step; }
    root.appendChild(svg('line', { x1: g ? 8 : 18, y1: y, x2: W - (g ? 8 : 18), y2: y, class: 'pg-nl-line' }));
    var labelNodes = [], hopNodes = [];
    for (var i = 0; i < n - 1; i++) {
      var x0 = X(i), x1 = X(i + 1), mid = (x0 + x1) / 2;
      root.appendChild(svg('path', { d: 'M' + x0 + ' ' + (y - 6) + ' Q' + mid + ' ' + (y - 6 - rise * 2) + ' ' + x1 + ' ' + (y - 8), class: 'pg-nl-hop' }));
      root.appendChild(svg('path', { d: 'M' + x1 + ' ' + (y - 6) + ' l-' + head + ' -' + (head * 1.9) + ' l' + (head * 2) + ' 0 z', class: 'pg-nl-head' }));
      // a short hop (2 to 9) gets little unit ticks so the child can count on
      var mm = /^[+\u2212](\d+)$/.exec(m.hops[i]), d = mm ? Number(mm[1]) : 0;
      for (var u = 1; d >= 2 && d <= 9 && u < d; u++) root.appendChild(svg('line', { x1: x0 + (x1 - x0) * u / d, y1: y - 9, x2: x0 + (x1 - x0) * u / d, y2: y + 9, class: 'pg-nl-minor' }));
      var lab = svg('text', { x: mid, y: yh, class: 'pg-svgtext pg-nl-hoplabel', 'text-anchor': 'middle', text: m.hops[i] });
      if (g) lab.style.fontSize = fsH + 'px';
      root.appendChild(lab); hopNodes.push(lab);
    }
    for (var p = 0; p < n; p++) {
      var unknownPoint = m.points[p] === '?';
      root.appendChild(svg('line', { x1: X(p), y1: y - tk, x2: X(p), y2: y + tk, class: 'pg-nl-tick' }));
      root.appendChild(svg('circle', { cx: X(p), cy: y, r: dotR, class: 'pg-nl-dot' + (unknownPoint ? ' is-unknown' : (p === 0 ? ' is-start' : '')) }));
      var t = svg('text', { x: X(p), y: yl, class: 'pg-svgtext pg-nl-label' + (unknownPoint ? ' is-unknown' : ''), 'text-anchor': 'middle', text: m.points[p] });
      if (g) t.style.fontSize = fsL + 'px';
      root.appendChild(t); labelNodes.push(t);
    }
    return {
      node: root,
      reveal: function (txt) {
        var u = m.unknown; if (!u) return;
        var t = u.kind === 'point' ? labelNodes[u.i] : hopNodes[u.i];
        if (!t) return;
        t.textContent = (u.kind === 'hop' ? MINUS : '') + txt;
        t.classList.remove('is-unknown'); t.classList.add('is-revealed');
      }
    };
  }

  function arrayModel(m) {
    // a small gap after every 5 columns makes a big row easier to count
    var C = 46, pad = 10, G = 12, gaps = Math.floor((m.cols - 1) / 5), W = m.cols * C + gaps * G + 2 * pad, H = m.rows * C + 2 * pad;
    var root = svgRoot(W, H, 'pg-arr');
    for (var r = 0; r < m.rows; r++) {
      root.appendChild(svg('rect', { x: pad - 4, y: pad + r * C + 2, width: m.cols * C + gaps * G + 8, height: C - 4, rx: 12, class: 'pg-arr-row' + (r % 2 ? ' is-alt' : '') }));
      for (var c = 0; c < m.cols; c++) {
        root.appendChild(svg('text', { x: pad + (c + 0.5) * C + Math.floor(c / 5) * G, y: pad + (r + 0.5) * C + 11, 'text-anchor': 'middle', class: 'pg-item', text: m.icon }));
      }
    }
    return { node: root };
  }

  function groupsModel(m, g) {
    var C = g ? 38 : 40, per = m.per, pc, lines, ppl, gap = g ? 10 : 16, pad = g ? 6 : 8, edge = g ? 8 : 10;
    if (g) {
      // try every arrangement of the pods and of the emoji inside a pod, keep the one that scales up biggest in the room
      var best = null;
      for (var a = 1; a <= per; a++) for (var b = 1; b <= m.groups; b++) {
        var pr0 = Math.ceil(per / a), ln = Math.ceil(m.groups / b);
        var w0 = b * (a * C + 2 * edge) + (b - 1) * gap + 2 * pad, h0 = ln * (pr0 * C + 2 * edge) + (ln - 1) * gap + 2 * pad;
        var sc = Math.min(g.w / w0, g.h / h0, 1.5);
        if (!best || sc > best.sc + 1e-6) best = { sc: sc, a: a, b: b };
      }
      pc = best.a; ppl = best.b; lines = Math.ceil(m.groups / ppl);
    } else {
      pc = per <= 3 ? per : (per <= 4 ? 2 : (per <= 6 ? 3 : (per <= 8 ? 4 : 5)));
      lines = m.groups <= 4 ? 1 : 2; ppl = Math.ceil(m.groups / lines);
    }
    var pr = Math.ceil(per / pc);
    var podW = pc * C + 2 * edge, podH = pr * C + 2 * edge;
    var W = ppl * podW + (ppl - 1) * gap + 2 * pad, H = lines * podH + (lines - 1) * gap + 2 * pad;
    var root = svgRoot(W, H, 'pg-grp');
    for (var gi = 0; gi < m.groups; gi++) {
      var line = Math.floor(gi / ppl), col = gi % ppl;
      // centre a short last line
      var inLine = line === lines - 1 ? m.groups - ppl * (lines - 1) : ppl;
      var x0 = pad + col * (podW + gap) + (ppl - inLine) * (podW + gap) / 2, y0 = pad + line * (podH + gap);
      var pod = svg('g', { class: 'pg-pod' });
      pod.appendChild(svg('rect', { x: x0, y: y0, width: podW, height: podH, rx: g ? 14 : 20, class: 'pg-pod-box' + (gi % 2 ? ' is-alt' : '') }));
      for (var k = 0; k < per; k++) {
        pod.appendChild(svg('text', { x: x0 + edge + (k % pc + 0.5) * C, y: y0 + edge + (Math.floor(k / pc) + 0.5) * C + 10, 'text-anchor': 'middle', class: 'pg-item', text: m.icon }));
      }
      root.appendChild(pod);
    }
    return { node: root };
  }

  function clockModel(m, g) {
    var root = svgRoot(220, 220, 'pg-clock' + (g ? ' is-compact' : ''));
    var cx = 110, cy = 110;
    root.appendChild(svg('circle', { cx: cx, cy: cy, r: 106, class: 'pg-clock-face' }));
    for (var i = 0; i < 60; i++) {
      var a = i * 6 * Math.PI / 180, big = i % 5 === 0, r1 = big ? 88 : 94, r2 = 100;
      root.appendChild(svg('line', { x1: cx + r1 * Math.sin(a), y1: cy - r1 * Math.cos(a), x2: cx + r2 * Math.sin(a), y2: cy - r2 * Math.cos(a), class: 'pg-clock-tick' + (big ? ' is-big' : '') }));
    }
    var hourDeg = (m.h % 12) * 30 + m.m * 0.5, minDeg = m.m * 6;
    root.appendChild(svg('line', { x1: cx, y1: cy, x2: cx, y2: cy - 42, transform: 'rotate(' + hourDeg + ' ' + cx + ' ' + cy + ')', class: 'pg-hand pg-hand-hour' }));
    root.appendChild(svg('line', { x1: cx, y1: cy, x2: cx, y2: cy - 66, transform: 'rotate(' + minDeg + ' ' + cx + ' ' + cy + ')', class: 'pg-hand pg-hand-min' }));
    root.appendChild(svg('circle', { cx: cx, cy: cy, r: 7, class: 'pg-clock-cap' }));
    for (var n = 1; n <= 12; n++) {
      var an = n * 30 * Math.PI / 180;
      root.appendChild(svg('text', { x: cx + 73 * Math.sin(an), y: cy - 73 * Math.cos(an) + 9, 'text-anchor': 'middle', class: 'pg-svgtext pg-clock-num', text: String(n) }));
    }
    return { node: root };
  }

  function coinLabel(c) { return c >= 100 ? '$' + (c / 100) : c + 'c'; }
  var COIN_UNITS = { 5: 58, 10: 66, 20: 76, 50: 88, 100: 74, 200: 62 };
  function coinsModel(m, g) {
    function coin(c) { return el('span', { class: 'pg-coin pg-coin-' + c, 'aria-label': dollars(c) }, [el('span', { class: 'pg-coin-val', text: coinLabel(c) })]); }
    if (!g) {
      var row = el('div', 'pg-coins');
      m.coins.forEach(function (c) { row.appendChild(coin(c)); });
      return { node: row };
    }
    // small screens: one row, or two or three balanced rows, whichever lets the coins be drawn biggest in the room
    var gx = 8, gy = 10, best = null;
    for (var L = 1; L <= Math.min(3, m.coins.length); L++) {
      var rows = [], per = Math.ceil(m.coins.length / L);
      for (var i = 0; i < m.coins.length; i += per) rows.push(m.coins.slice(i, i + per));
      var wMax = 0, hMax = 0;
      rows.forEach(function (r) { var w = 0, h = 0; r.forEach(function (c) { w += COIN_UNITS[c]; h = Math.max(h, COIN_UNITS[c]); }); wMax = Math.max(wMax, w + 0); hMax += h; });
      var gapW = (rows[0].length - 1) * gx, gapH = (rows.length - 1) * gy + 8;
      var cs = Math.min(1.3, (g.w - gapW) / wMax, (g.h - gapH) / hMax);
      if (!best || cs > best.cs + 0.02) best = { cs: cs, rows: rows };
    }
    var wrap = el('div', 'pg-coins is-rows');
    wrap.style.setProperty('--cs', String(Math.max(0.5, best.cs).toFixed(3)));
    best.rows.forEach(function (r) {
      var rowEl = el('div', 'pg-coins-row');
      r.forEach(function (c) { rowEl.appendChild(coin(c)); });
      wrap.appendChild(rowEl);
    });
    return { node: wrap };
  }

  function patternModel(m, g) {
    var row = el('div', 'pg-tiles'), blank = null;
    if (g) {
      var tw = Math.max(40, Math.min(80, Math.floor((g.w - 5 * 6) / 6)));
      row.style.setProperty('--tw', tw + 'px'); row.style.setProperty('--tf', Math.round(Math.max(20, Math.min(32, tw * 0.44))) + 'px');
      row.style.setProperty('--th', Math.round(Math.min(g.h, tw * 1.2, 84)) + 'px');
      row.classList.add('is-compact');
    }
    m.tiles.forEach(function (v) {
      var t = el('span', { class: 'pg-tile' + (v === null ? ' is-blank' : ''), text: v === null ? '?' : String(v) });
      if (v === null) blank = t;
      row.appendChild(t);
    });
    return { node: row, reveal: function (txt) { if (blank) { blank.textContent = txt; blank.classList.remove('is-blank'); blank.classList.add('is-revealed'); } } };
  }

  function renderModel(m, g) {
    if (m.type === 'numberline') return numberLine(m, g);
    if (m.type === 'array') return arrayModel(m);
    if (m.type === 'groups') return groupsModel(m, g);
    if (m.type === 'clock') return clockModel(m, g);
    if (m.type === 'coins') return coinsModel(m, g);
    return patternModel(m, g);
  }

  // What "Read it to me" says: the story, anything only the picture shows, then the question.
  function readText(p) {
    var mid = '';
    if (p.model.type === 'pattern') mid = ' ' + p.model.tiles.map(function (t) { return t === null ? 'what number' : t; }).join(', ') + '.';
    if (p.model.type === 'coins') mid = ' The coins are ' + p.model.coins.map(dollars).join(', ') + '.';
    return p.text + mid + ' ' + p.q;
  }

  /* =====================================================================
     Game
     ===================================================================== */
  // Every string a child can have read to them (and the options, hint and explanation text), for tests/speech.test.mjs.
  function speechStrings(round) {
    var out = [];
    round.pages.forEach(function (p) { out.push(readText(p), p.q, p.explain, p.hint); p.options.forEach(function (o) { out.push(o); }); });
    return out;
  }

  SQ.registerGame('pages', {
    speechStrings: speechStrings,
    mount: function (root, round, api) {
      var timers = [];
      var dead = false;
      function later(fn, ms) { var t = setTimeout(function () { if (!dead) fn(); }, ms); timers.push(t); return t; }

      var total = round.pages.length;
      var pi = 0, right = 0, mistakes = 0, answered = false, curModel = null;

      /* trail: 4 stones climbing to the treasure, Pip hops up one per right answer */
      var nodes = [];
      var path = el('div', 'pg-path');
      for (var n = 0; n < total; n++) {
        var stone = el('div', { class: 'pg-node pg-stone', dataset: { n: n } }, [el('span', { class: 'pg-num', text: String(n + 1) })]);
        nodes.push(stone);
        path.appendChild(stone);
      }
      var chest = el('div', { class: 'pg-node pg-chest' }, [el('span', { class: 'pg-gem', text: '💎' }), el('span', { class: 'pg-chest-label', text: 'Treasure!' })]);
      nodes.push(chest);
      path.appendChild(chest);
      var pip = el('div', { class: 'pg-pip', text: '🦊' });
      nodes[0].appendChild(pip);
      nodes[0].classList.add('is-here');
      var trail = el('div', 'pg-trail panel panel-soft', [path]);

      /* page: story card, picture model, question + read button, three answers, explanation + next */
      var badge = el('span', { class: 'pg-badge', text: '' });
      var pageText = el('p', { class: 'story-text pg-text', text: '' });
      var textBox = SQ.ui.scroller(el('div', 'pg-textbox', [pageText]));
      var card = el('div', 'pg-card panel panel-soft', [badge, textBox]);
      var modelBox = el('div', 'pg-model panel');
      var qEl = el('h2', { class: 'pg-q', text: '' });
      var readBtn = SQ.ui.readButton(function () { return readText(round.pages[pi]); });
      var qrow = el('div', 'pg-qrow', [qEl, readBtn]);
      var opts = el('div', 'pg-opts');
      var explain = el('div', { class: 'pg-explain', hidden: true });
      var nextBtn = el('button', { class: 'btn btn-primary pg-next', type: 'button', hidden: true, dataset: { act: 'pg-next' }, onClick: onNext, text: 'Next ➜' });
      var foot = el('div', 'pg-foot', [explain, nextBtn]);
      var main = el('div', 'pg-main', [card, modelBox, qrow, opts, foot]);
      var pgEl = el('div', 'pg', [trail, main]);
      root.appendChild(pgEl);

      /* On phones and small tablets the picture is drawn to the room it has (measured here), so its labels stay a readable size. */
      var wasCompact = false;
      function compactNow() { var c = SQ.ui.sizeClass && SQ.ui.sizeClass(); return c === 'phone' || c === 'short'; }
      function drawModel() {
        var p = round.pages[pi], g = null, inn = el('div', 'pg-model-in');
        modelBox.innerHTML = '';
        modelBox.setAttribute('data-model', p.model.type);
        pgEl.setAttribute('data-model', p.model.type);
        modelBox.appendChild(inn);
        wasCompact = compactNow();
        if (wasCompact) {
          var cs = getComputedStyle(inn);
          g = { w: inn.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), h: inn.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) };
          if (!(g.w > 120)) g.w = 300;
          if (!(g.h > 60)) g.h = 150;
        }
        curModel = renderModel(p.model, g);
        inn.appendChild(curModel.node);
        if (answered && curModel.reveal) curModel.reveal(p.options[p.answer]);
      }
      function relayout() { if (!dead && (wasCompact || compactNow())) drawModel(); }
      window.addEventListener('resize', relayout);
      window.addEventListener('sq:sizeclass', relayout);

      function showPage() {
        var p = round.pages[pi];
        answered = false;
        badge.textContent = p.kind;
        badge.className = 'pg-badge pg-k-' + p.kind.toLowerCase().replace(/ /g, '-');
        pageText.textContent = p.text; textBox.scrollTop = 0;
        qEl.textContent = p.q;
        explain.hidden = true; nextBtn.hidden = true;
        pgEl.classList.remove('is-answered');
        opts.innerHTML = '';
        // short answers share one row on a small screen; long ones ("quarter past 3") get a roomier arrangement
        opts.setAttribute('data-fit', p.options.some(function (o) { return o.length > 8; }) ? 'wrap' : 'row');
        p.options.forEach(function (txt, i) {
          var b = el('button', { class: 'btn pg-opt', type: 'button', text: txt, dataset: { i: i }, onClick: function () { onOpt(i); } });
          opts.appendChild(b);
        });
        card.classList.remove('anim-fade-in'); void card.offsetWidth; card.classList.add('anim-fade-in');
        drawModel();
      }

      function hop(toIdx) {
        var from = pip.getBoundingClientRect();
        nodes.forEach(function (nd, i) { nd.classList.toggle('is-here', i === toIdx); });
        nodes[toIdx].appendChild(pip);
        var to = pip.getBoundingClientRect();
        var dx = from.left - to.left, dy = from.top - to.top;
        if (pip.animate) {
          pip.animate([
            { transform: 'translate(' + dx + 'px,' + dy + 'px)' },
            { transform: 'translate(' + (dx / 2) + 'px,' + (dy / 2 - 46) + 'px) rotate(-8deg)', offset: 0.5 },
            { transform: 'translate(0,0)' }
          ], { duration: 650, easing: 'ease-in-out' });
        }
      }

      function onOpt(i) {
        var btn = opts.children[i];
        if (answered || dead || !btn || btn.disabled) return;
        var p = round.pages[pi];
        if (i === p.answer) {
          answered = true;
          btn.classList.add('is-right');
          Array.prototype.forEach.call(opts.children, function (b) { if (b !== btn) { b.disabled = true; b.classList.add('pg-dim'); } });
          btn.disabled = false; btn.style.pointerEvents = 'none';
          api.sfx('right');
          right++;
          api.setProgress(right, total, 'pages');
          if (curModel && curModel.reveal) curModel.reveal(p.options[i]);
          explain.hidden = false; explain.textContent = p.explain;
          pgEl.classList.add('is-answered');
          nodes[pi].classList.add('is-done');
          nodes[pi].querySelector('.pg-num').textContent = '✓';
          hop(pi + 1);
          if (pi >= total - 1) {
            chest.classList.add('is-open', 'anim-bounce');
            nextBtn.textContent = 'Open the chest!\u00a0🎁';
            nextBtn.hidden = false;
            later(function () { api.complete({ mistakes: mistakes }); }, 2600);
          } else {
            nextBtn.textContent = 'Next ➜';
            nextBtn.hidden = false;
          }
          if (compactNow()) drawModel();   // the explanation changed how much room the picture has
        } else {
          mistakes++;
          api.sfx('wrong');
          api.nudge(p.hint);
          btn.classList.remove('anim-shake'); void btn.offsetWidth; btn.classList.add('anim-shake');
          btn.style.pointerEvents = 'none';
          later(function () { btn.classList.remove('anim-shake'); btn.classList.add('pg-dim'); btn.disabled = true; }, 420);
        }
      }

      function onNext() {
        if (dead) return;
        if (pi >= total - 1) { api.complete({ mistakes: mistakes }); return; }
        api.sfx('tap');
        pi++;
        showPage();
      }

      api.setProgress(0, total, 'pages');
      showPage();

      return function cleanup() {
        dead = true;
        window.removeEventListener('resize', relayout);
        window.removeEventListener('sq:sizeclass', relayout);
        timers.forEach(clearTimeout);
        SQ.speech.stop();
      };
    }
  });
})();
