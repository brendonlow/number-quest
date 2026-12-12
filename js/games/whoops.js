/* Number Quest: Whoops! Robot (type 'whoops'). Skill: checking working, spotting mistakes.

   ROUND DATA (what SQ.rounds.whoops[island].make(rng) returns)
   {
     intro: 'I did my garden maths, but I think I made 3 whoopsies. Can you find them?',
     lines: [ x6, in screen order. Exactly 3 have wrong:true, in random positions.
       {
         kind:   'times',               id of the line kind (one of the island's pool, 6 different kinds per round)
         before: '7 × 5 = ',            the displayed line is  before + shown + after
         shown:  '30',                  what Bolt wrote (equals right when wrong is false)
         after:  '',
         right:  '35',                  the true value; the corrected line is  before + right + after
         wrong:  true,                  true when Bolt's shown value is a mistake
         others: ['40', '12'],          2 distinct plausible wrong values (never right, never shown), same shape as right
         why:    '7 fives are 35.',     one kind sentence that proves the right value (contains right)
         hint:   'Count in 5s, 7 times.',   shows the thinking without ending the game
         check:  { op: 'mul', a: 7, b: 5 }    raw numbers in structured form, so a test can recompute the answer
       } ]
   }
   All values are strings. All randomness comes from the rng passed to make (never Math.random).

   HOW TO ADD OR CHANGE A LINE KIND
   1. Write a generator  function (r) { ... return line(before, after, right, bad, more, why, hint, check, opts); }
      - right is the true value; bad lists the mistakes real children make (Bolt shows one of these when the line is wrong);
        more lists extra plausible wrong values (only ever offered as fix options). Every value must be DEFINITELY false.
      - Give at least 4 values in bad + more, so that after dropping duplicates, negatives and too-big numbers
        there are still 3 left (1 shown by Bolt + 2 options).
   2. Add { id: '...', gen: fn } to the island's pool in POOLS (each island needs 10+ kinds; the rng picks 6 per round).
   3. Island limits: LIMITS (biggest number any shown or offered value may be).
   Fixing a line: the child taps a line, the fix panel opens with right + 2 others; the right pick rewrites the line. */
(function () {
  'use strict';
  var SQ = window.SQ;

  /* ============================== ROUND GENERATORS ============================== */
  var NUMW = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
  var LIMITS = [999, 1000, 10000];

  function S(n) { return String(n); }
  function strs(a) { return a.map(S); }
  function r10(n) { return Math.round(n / 10) * 10; }
  function tens(n) { return n + (n === 1 ? ' ten' : ' tens'); }
  function line(before, after, right, bad, more, why, hint, check, opts) {
    return { before: before, after: after, right: S(right), bad: strs(bad), more: strs(more || []), why: why, hint: hint, check: check, noOne: !!(opts && opts.noOne), noMax: !!(opts && opts.noMax) };
  }

  /* ---------- island 0: Tally Bay ---------- */
  function addTens(r) {
    var a = r.int(11, 69), bt = r.int(1, Math.min(4, Math.floor((100 - a) / 10))), b = bt * 10, s = a + b;
    var swap = r.chance(0.3), x = swap ? b : a, y = swap ? a : b;
    return line(x + ' + ' + y + ' = ', '', s, [s - 10, s + 10], [s + 1, s - 1, s + 20, s - 20],
      x + ' + ' + y + ' = ' + s + '. Add ' + tens(bt) + ' to ' + a + '.', 'Add the tens. ' + tens(bt) + ' more than ' + a + '.', { op: 'add', a: x, b: y });
  }
  function addOnes(r) {
    var t = r.int(1, 8), u = r.int(5, 9), b = r.int(11 - u, 9), a = t * 10 + u, s = a + b, b1 = 10 - u, nx = (t + 1) * 10;
    return line(a + ' + ' + b + ' = ', '', s, [s - 10, s + 10], [s + 1, s - 1, s + 2, s - 9],
      a + ' + ' + b1 + ' = ' + nx + ', then ' + (b - b1) + ' more makes ' + s + '.', 'Make a ten first: ' + a + ' + ' + b1 + ' = ' + nx + '.', { op: 'add', a: a, b: b });
  }
  function subTens(r) {
    var a = r.int(41, 99), bt = r.int(1, Math.min(4, Math.floor((a - 1) / 10))), b = bt * 10, s = a - b;
    return line(a + ' − ' + b + ' = ', '', s, [s - 10, s + 10], [s + 1, s - 1, s + 20, s + 2],
      a + ' − ' + b + ' = ' + s + '. Take away ' + tens(bt) + '.', 'Count back ' + tens(bt) + ' from ' + a + '.', { op: 'sub', a: a, b: b });
  }
  function subOnes(r) {
    var t = r.int(3, 9), u = r.int(1, 5), b = r.int(u + 1, 9), a = t * 10 + u, s = a - b;
    return line(a + ' − ' + b + ' = ', '', s, [t * 10 + (b - u), s + 10], [s + 1, s - 1, s - 10, s + 2],
      a + ' − ' + u + ' = ' + (t * 10) + ', then take away ' + (b - u) + ' more: ' + s + '.', 'Take away ' + u + ' first to reach ' + (t * 10) + '.', { op: 'sub', a: a, b: b });
  }
  function doubleSmall(r) {
    var n = r.int(6, 20), s = n * 2;
    return line('Double ' + n + ' is ', '', s, [s - 10, s + 10], [s + 1, s - 1, n + 2, s + 2],
      'Double ' + n + ' is ' + n + ' + ' + n + ' = ' + s + '.', 'Add ' + n + ' and ' + n + '. Do the ones, then the tens.', { op: 'double', n: n });
  }
  function halfSmall(r) {
    var q = r.int(4, 20), n = q * 2;
    return line('Half of ' + n + ' is ', '', q, [q - 1, q + 1], [q + 2, q - 2, q + 10],
      'Half of ' + n + ' is ' + q + ', because ' + q + ' + ' + q + ' = ' + n + '.', 'Share ' + n + ' into 2 equal groups.', { op: 'half', n: n });
  }
  function afterBefore(r) {
    var v = r.int(0, 3), n, t;
    if (v === 0) {
      n = r.int(1, 8) * 100 + 99;
      return line('The number after ' + n + ' is ', '', n + 1, [n + 10, n - 1], [n + 2, n + 100], 'The number after ' + n + ' is ' + (n + 1) + '. Count on one.', 'Count on 1 from ' + n + '.', { op: 'after', n: n });
    }
    if (v === 1) {
      n = r.int(2, 9) * 100;
      return line('The number before ' + n + ' is ', '', n - 1, [n + 1, n - 10], [n - 2, n - 100], 'The number before ' + n + ' is ' + (n - 1) + '. Count back one.', 'Count back 1 from ' + n + '.', { op: 'before', n: n });
    }
    if (v === 2) {
      t = r.int(1, 8); n = t * 10 + 9;
      return line('The number after ' + n + ' is ', '', n + 1, [n + 10, n - 1], [n + 2, n + 11], 'The number after ' + n + ' is ' + (n + 1) + '. Count on one.', 'Count on 1 from ' + n + '.', { op: 'after', n: n });
    }
    t = r.int(2, 9); n = t * 10;
    return line('The number before ' + n + ' is ', '', n - 1, [n + 1, n - 10], [n - 2, n - 11], 'The number before ' + n + ' is ' + (n - 1) + '. Count back one.', 'Count back 1 from ' + n + '.', { op: 'before', n: n });
  }
  var TWORD = { 2: 'twos', 5: 'fives', 10: 'tens' };
  function timesEasy(r) {
    var k = r.pick([2, 5, 10]), n = r.int(2, k === 10 ? 9 : 10), swap = r.chance(0.5), s = n * k;
    var p = swap ? [n, k] : [k, n];
    return line(p[0] + ' × ' + p[1] + ' = ', '', s, [s - k, s + k], [n + k, s + 1, s - 1, k === 10 ? s * 10 : s + 2],
      n + ' ' + TWORD[k] + ' are ' + s + '.', 'Count in ' + k + 's, ' + n + ' times.', { op: 'mul', a: p[0], b: p[1] });
  }
  function placeCount(r) {
    var t = r.int(2, 7), u = r.int(2, 7), n, isTens = r.chance(0.5);
    if (u === t) u = u === 7 ? 2 : u + 1;
    n = t * 10 + u;
    if (isTens) return line(n + ' has ', ' tens', t, [u], [t + 1, t + 2, t + 3].filter(function (v) { return v <= 9; }), n + ' is ' + t + ' tens and ' + u + ' ones.', 'Split ' + n + ' into tens and ones.', { op: 'placeCount', n: n, unit: 'tens' }, { noOne: true });
    return line(n + ' has ', ' ones', u, [t], [u + 1, u + 2, u + 3].filter(function (v) { return v <= 9; }), n + ' is ' + t + ' tens and ' + u + ' ones.', 'Split ' + n + ' into tens and ones.', { op: 'placeCount', n: n, unit: 'ones' }, { noOne: true });
  }
  function tenMoreLess(r) {
    var n, s;
    if (r.chance(0.5)) {
      n = r.int(11, 89); s = n + 10;
      return line('10 more than ' + n + ' is ', '', s, [n + 1, n - 10], [n + 20, n + 9, n + 11], '10 more than ' + n + ' is ' + s + '. Only the tens digit changes.', 'Add 1 to the tens digit of ' + n + '.', { op: 'tenMore', n: n, dir: 'more' });
    }
    n = r.int(21, 99); s = n - 10;
    return line('10 less than ' + n + ' is ', '', s, [n - 1, n + 10], [n - 20, n - 9, n - 11], '10 less than ' + n + ' is ' + s + '. Only the tens digit changes.', 'Take 1 from the tens digit of ' + n + '.', { op: 'tenLess', n: n, dir: 'less' });
  }
  function nextParity(r) {
    var n = r.int(5, 60), parity = r.pick(['odd', 'even']), want = parity === 'odd' ? 1 : 0, rt = (n + 1) % 2 === want ? n + 1 : n + 2, bad = [], more = [], k, v;
    for (k = 1; k <= 4; k++) { v = n + k; if (v === rt) continue; (v % 2 === want ? more : bad).push(v); }
    more.push(n - 1);
    return line('The next ' + parity + ' number after ' + n + ' is ', '', rt, bad, more,
      'The next ' + parity + ' number after ' + n + ' is ' + rt + '.', parity === 'odd' ? 'Odd numbers end in 1, 3, 5, 7 or 9.' : 'Even numbers end in 0, 2, 4, 6 or 8.', { op: 'nextParity', n: n, parity: parity });
  }

  /* ---------- island 1: Coin Cove ---------- */
  var PLACE_NAMES = ['ones', 'tens', 'hundreds', 'thousands'];
  // The three options for "the d is worth ___": the right value; the same digit at another place that a number this long can have
  // (Bolt's slip, never above 900 or 9000); and the value of a different digit of the same number (for the 1 in 381: 1, 10 and 80).
  function digitValue(r, nDigits) {
    var pool = r.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, nDigits), n = Number(pool.join('')), idx = r.int(0, nDigits - 1);
    var d = pool[idx], pos = nDigits - 1 - idx, right = d * Math.pow(10, pos), bad = [], other = [], q, j;
    for (q = 0; q < nDigits; q++) if (q !== pos) bad.push(d * Math.pow(10, q));
    for (j = 0; j < nDigits; j++) if (j !== idx) other.push(pool[j] * Math.pow(10, nDigits - 1 - j));
    var L = line('In ' + n + ', the ' + d + ' is worth ', '', right, bad, other,
      'In ' + n + ', the ' + d + ' is in the ' + PLACE_NAMES[pos] + ' place, so it is worth ' + right + '.', 'Which place is the ' + d + ' in?', { op: 'placeValue', n: n, digitIndex: idx });
    // makeRound asks for the two fix options once it knows the value Bolt shows
    L.pick = function (shown) {
      var same = bad.filter(function (v) { return S(v) !== shown; });
      return [S(r.pick(same)), S(r.pick(other))];
    };
    return L;
  }
  function placeValue3(r) { return digitValue(r, 3); }
  function addRound(r) {
    var a, b, s;
    if (r.chance(0.5)) { a = r.int(1, 8) * 100; b = r.int(1, 9 - a / 100) * 100; }
    else { a = r.int(11, 70) * 10; b = r.int(2, Math.floor((990 - a) / 10)) * 10; if (r.chance(0.4)) b = Math.max(100, Math.floor(b / 100) * 100); }
    if (a + b > 990) b = 100;
    s = a + b;
    return line(a + ' + ' + b + ' = ', '', s, [s - 100, s + 100], [s - 10, s + 10, s + 1],
      a + ' + ' + b + ' = ' + s + '.', b % 100 === 0 ? 'Add ' + b / 100 + (b === 100 ? ' hundred' : ' hundreds') + ' to ' + a + '.' : 'Add the tens, then check the hundreds.', { op: 'add', a: a, b: b });
  }
  function subRound(r) {
    var a = r.int(21, 99) * 10, b, s;
    b = r.chance(0.5) ? r.int(1, Math.floor((a - 10) / 100)) * 100 : r.int(1, Math.floor((a - 10) / 10)) * 10;
    s = a - b;
    return line(a + ' − ' + b + ' = ', '', s, [s - 100, s + 100], [s - 10, s + 10, s + 1],
      a + ' − ' + b + ' = ' + s + '.', b % 100 === 0 ? 'Take away ' + b / 100 + (b === 100 ? ' hundred' : ' hundreds') + ' from ' + a + '.' : 'Take away the tens, then check the hundreds.', { op: 'sub', a: a, b: b });
  }
  function addCarry(r) {
    var ta = r.int(1, 8), tb = r.int(1, 8), ua = r.int(3, 9), ub = r.int(11 - ua, 9), a = ta * 10 + ua, b = tb * 10 + ub, s = a + b;
    return line(a + ' + ' + b + ' = ', '', s, [s - 10, s + 10], [s + 1, s - 1, s - 20, s + 20],
      ua + ' + ' + ub + ' = ' + (ua + ub) + ', so carry a ten. ' + a + ' + ' + b + ' = ' + s + '.', 'Add the ones first. Did you carry a ten?', { op: 'add', a: a, b: b });
  }
  function subBorrow(r) {
    var ta = r.int(3, 9), tb = r.int(1, ta - 1), ua = r.int(0, 6), ub = r.int(ua + 1, 9), a = ta * 10 + ua, b = tb * 10 + ub, s = a - b;
    var wrong = (ta - tb) * 10 + (ub - ua);
    return line(a + ' − ' + b + ' = ', '', s, [wrong, s + 10], [s - 10, s + 1, s - 1, s + 2],
      a + ' − ' + b + ' = ' + s + '. Swap a ten for 10 ones first.', a + ' − ' + (tb * 10) + ' = ' + (a - tb * 10) + ', then take away ' + ub + '.', { op: 'sub', a: a, b: b });
  }
  var TWORD34 = { 3: 'threes', 4: 'fours', 6: 'sixes', 8: 'eights' };
  function times34(r) {
    var k = r.pick([3, 4]), n = r.int(2, 10), s = n * k, swap = r.chance(0.5), p = swap ? [n, k] : [k, n];
    return line(p[0] + ' × ' + p[1] + ' = ', '', s, [s - k, s + k], [n + k, s + 1, s - 1, s + 2],
      n + ' ' + TWORD34[k] + ' are ' + s + '.', 'Count in ' + k + 's, ' + n + ' times.', { op: 'mul', a: p[0], b: p[1] });
  }
  function shareFact(r) {
    var d = r.pick([2, 3, 4, 5, 10]), q = r.int(2, 10), n = d * q;
    return line(n + ' ÷ ' + d + ' = ', '', q, [q + 1, q - 1], [n - d, n + d, n * d, q + 2],
      n + ' ÷ ' + d + ' = ' + q + ', because ' + d + ' × ' + q + ' = ' + n + '.', d + ' times what makes ' + n + '?', { op: 'share', n: n, d: d });
  }
  function roundTen(r) {
    var n, o, f, rt, other, far, farther;
    do { n = r.int(11, 989); o = n % 10; } while (o === 0 || o === 5);
    f = n - o; rt = o < 5 ? f : f + 10; other = o < 5 ? f + 10 : f;
    far = rt + (rt - other); farther = other + (other - rt);
    return line(n + ' rounded to the nearest 10 is ', '', rt, [other], [farther, far, n],
      n + ' is between ' + f + ' and ' + (f + 10) + ', and it is nearer to ' + rt + '.', 'Look at the ones digit. 5 or more rounds up.', { op: 'round', n: n, to: 10 });
  }
  function permutations(ds) {
    var out = [];
    (function rec(pre, rest) {
      if (!rest.length) { if (pre[0] !== 0) out.push(Number(pre.join(''))); return; }
      rest.forEach(function (d, i) { rec(pre.concat([d]), rest.slice(0, i).concat(rest.slice(i + 1))); });
    })([], ds);
    return out;
  }
  function extreme(r) {
    var ds = r.shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, 3), perms = r.shuffle(permutations(ds)), shown = perms.slice(0, 3), rest = perms.slice(3);
    var big = r.chance(0.5), word = big ? 'biggest' : 'smallest', rt = shown.reduce(function (m, v) { return big ? Math.max(m, v) : Math.min(m, v); });
    var bad = shown.filter(function (v) { return v !== rt; });
    return line('The ' + word + ' of ' + shown[0] + ', ' + shown[1] + ' and ' + shown[2] + ' is ', '', rt, bad, rest,
      'The ' + word + ' of ' + shown[0] + ', ' + shown[1] + ' and ' + shown[2] + ' is ' + rt + '.', 'Look at the hundreds digit first, then the tens.', { op: 'extreme', nums: shown, which: word });
  }
  function coinLabel(c) { return c < 100 ? c + 'c' : '$' + (c / 100); }
  function coins(r) {
    var c = r.pick([10, 20, 50, 100, 200]), n = r.int(2, Math.min(9, Math.floor(1000 / c))), t = n * c, m = SQ.maths.money, lab = coinLabel(c);
    return {
      before: NUMW[n] + ' ' + lab + ' coins make ', after: '', right: m(t), bad: [m((n - 1) * c), m((n + 1) * c)], more: [m(t * 10), m(t + c * 2), m(t - c * 2)],
      why: NUMW[n] + ' ' + lab + ' coins make ' + m(t) + '.', hint: 'Count up in ' + lab + ' steps, ' + n + ' times.', check: { op: 'coins', count: n, coin: c }, noOne: false
    };
  }
  var TIME_FACTS = [
    { key: 'halfHour', before: 'Half an hour is ', after: ' minutes', right: 30, bad: [50, 15], more: [20, 45, 60], why: 'Half an hour is 30 minutes. 30 + 30 = 60.', hint: 'There are 60 minutes in an hour. Half of 60?' },
    { key: 'quarterHour', before: 'A quarter of an hour is ', after: ' minutes', right: 15, bad: [25, 30], more: [10, 45, 20], why: 'A quarter of an hour is 15 minutes. 4 × 15 = 60.', hint: 'There are 60 minutes in an hour. Share 60 into 4.' },
    { key: 'hour', before: 'One hour is ', after: ' minutes', right: 60, bad: [100, 30], more: [90, 50, 24], why: 'One hour is 60 minutes.', hint: 'Think of the minutes on a clock face.' },
    { key: 'twoHours', before: 'Two hours is ', after: ' minutes', right: 120, bad: [200, 100], more: [90, 60, 140], why: 'Two hours is 60 + 60 = 120 minutes.', hint: 'One hour is 60 minutes. Add another hour.' },
    { key: 'day', before: 'A day has ', after: ' hours', right: 24, bad: [12, 60], more: [20, 48, 30], why: 'A day has 24 hours.', hint: 'Count the hours from midnight to midnight.' },
    { key: 'week', before: 'A week has ', after: ' days', right: 7, bad: [5, 10], more: [6, 14, 8], why: 'A week has 7 days.', hint: 'Say the days from Monday to Sunday.' },
    { key: 'year', before: 'A year has ', after: ' months', right: 12, bad: [10, 52], more: [11, 13, 6], why: 'A year has 12 months.', hint: 'Say the months from January to December.' },
    { key: 'minute', before: 'A minute has ', after: ' seconds', right: 60, bad: [100, 30], more: [24, 90, 50], why: 'A minute has 60 seconds.', hint: 'Think of the second hand going round a clock.' }
  ];
  function timeFact(r) {
    var f = r.pick(TIME_FACTS);
    return line(f.before, f.after, f.right, f.bad, f.more, f.why, f.hint, { op: 'timeFact', fact: f.key });
  }
  function hundredMoreLess(r) {
    var n;
    if (r.chance(0.5)) {
      n = r.int(120, 790);
      return line('100 more than ' + n + ' is ', '', n + 100, [n + 10, n - 100], [n + 1, n + 200, n + 110], '100 more than ' + n + ' is ' + (n + 100) + '. Only the hundreds digit changes.', 'Add 1 to the hundreds digit of ' + n + '.', { op: 'hundredMore', n: n });
    }
    n = r.int(210, 990);
    return line('100 less than ' + n + ' is ', '', n - 100, [n - 10, n + 100], [n - 1, n - 200, n - 110], '100 less than ' + n + ' is ' + (n - 100) + '. Only the hundreds digit changes.', 'Take 1 from the hundreds digit of ' + n + '.', { op: 'hundredLess', n: n });
  }

  /* ---------- island 2: Countdown Rock ---------- */
  function times68(r) {
    var k = r.pick([6, 8]), n = r.int(3, 12), s = n * k, swap = r.chance(0.5), p = swap ? [n, k] : [k, n];
    return line(p[0] + ' × ' + p[1] + ' = ', '', s, [s - k, s + k], [s + 2, s - 2, s + 1, s - 1, n + k],
      n + ' ' + TWORD34[k] + ' are ' + s + '.', 'Count in ' + k + 's, ' + n + ' times.', { op: 'mul', a: p[0], b: p[1] });
  }
  function fractionOf(r) {
    var d = r.pick([2, 3, 4, 5, 10]), q = r.int(2, 10), n = d * q;
    return line('1/' + d + ' of ' + n + ' is ', '', q, [d, n - q, q * 2], [q + 1, q - 1, n * d],
      '1/' + d + ' of ' + n + ' is ' + n + ' ÷ ' + d + ' = ' + q + '.', 'Share ' + n + ' into ' + d + ' equal groups.', { op: 'frac', n: n, d: d });
  }
  function missing(r) {
    var a, b, c;
    if (r.chance(0.5)) {
      a = r.int(11, 79); b = r.int(11, 60); c = a + b;
      return line('□ + ' + b + ' = ' + c + ', so □ = ', '', a, [c + b], [a + 10, a - 10, a + 1, a - 1, c],
        '□ + ' + b + ' = ' + c + ', so □ = ' + c + ' − ' + b + ' = ' + a + '.', 'Undo the + ' + b + ' by taking ' + b + ' away from ' + c + '.', { op: 'missing', kind: 'add', b: b, c: c });
    }
    c = r.int(21, 60); b = r.int(11, Math.min(40, c - 1)); a = c + b;
    return line('□ − ' + b + ' = ' + c + ', so □ = ', '', a, [c - b], [a + 10, a - 10, a + 1, a - 1, b],
      '□ − ' + b + ' = ' + c + ', so □ = ' + c + ' + ' + b + ' = ' + a + '.', 'Undo the − ' + b + ' by adding ' + b + ' to ' + c + '.', { op: 'missing', kind: 'sub', b: b, c: c });
  }
  function roundHundred(r) {
    var n, f, o, rt, other, far, farther;
    do { n = r.int(101, 949); } while (n % 100 === 50);
    f = n - (n % 100); o = n % 100; rt = o < 50 ? f : f + 100; other = o < 50 ? f + 100 : f;
    far = rt + (rt - other); farther = other + (other - rt);
    return line(n + ' rounded to the nearest 100 is ', '', rt, [other], [farther, far, n],
      n + ' is between ' + f + ' and ' + (f + 100) + ', and it is nearer to ' + rt + '.', 'Look at the tens digit. 5 or more rounds up.', { op: 'round', n: n, to: 100 });
  }
  function placeValue4(r) { return digitValue(r, 4); }
  // Addends sit within 3 of a multiple of 10 (never ending in 5) and well away from 50, so rounding to the nearest 10 and to the nearest 100
  // both agree. A wrong value is at least double or at most half the sum and is never a sensible estimate itself.
  function estimate(r) {
    var C = [10, 20, 30, 70, 80, 90], a, b, e, exact, sensible, wrongs;
    do {
      a = r.pick(C) + r.int(-3, 3); b = r.pick(C) + r.int(-3, 3);
    } while (Math.abs((a - r10(a)) + (b - r10(b))) > 4);
    e = r10(a) + r10(b); exact = a + b;
    sensible = [e, r10(exact), Math.round(a / 100) * 100 + Math.round(b / 100) * 100];
    for (var h = Math.floor(exact / 100) * 100 - 100; h <= exact + 200; h += 100) if (Math.abs(h - exact) <= 50) sensible.push(h);
    wrongs = [e * 10, e + 200, e / 10, e * 2 + 100, e * 3].filter(function (v) {
      return v > 0 && sensible.indexOf(v) < 0 && (v >= exact * 2 || v <= exact / 2);
    });
    return line(a + ' + ' + b + ' is about ', '', e, wrongs.slice(0, 2), wrongs.slice(2),
      'Round first: ' + r10(a) + ' + ' + r10(b) + ' = ' + e + ', so it is about ' + e + '.', 'Round each number to the nearest 10, then add.', { op: 'estimate', a: a, b: b });
  }
  function twoStep(r) {
    var a = r.int(2, 9), b = r.int(3, 9), ab = a * b, c, s;
    if (r.chance(0.5)) {
      c = r.int(2, 15); s = ab + c;
      return line(a + ' × ' + b + ' + ' + c + ' = ', '', s, [ab, ab - c], [a * (b + c), s + 1, s - 1, s + 10],
        a + ' × ' + b + ' = ' + ab + ', then ' + ab + ' + ' + c + ' = ' + s + '.', 'Do the times first: ' + a + ' × ' + b + '. Then add ' + c + '.', { op: 'twoStep', a: a, b: b, c: c, form: 'plus' });
    }
    c = r.int(2, Math.min(15, ab - 1)); s = ab - c;
    return line(a + ' × ' + b + ' − ' + c + ' = ', '', s, [ab, ab + c], [s + 1, s - 1, s + 10, s - 10],
      a + ' × ' + b + ' = ' + ab + ', then ' + ab + ' − ' + c + ' = ' + s + '.', 'Do the times first: ' + a + ' × ' + b + '. Then take away ' + c + '.', { op: 'twoStep', a: a, b: b, c: c, form: 'minus' });
  }
  function doubleBig(r) {
    var n = r.int(2, 9) * 10 + r.int(5, 9), s = n * 2;
    return line('Double ' + n + ' is ', '', s, [s - 10, s + 10], [s + 1, s - 1, s + 2, n + 2],
      'Double ' + n + ' is ' + n + ' + ' + n + ' = ' + s + '.', 'Double the tens, double the ones, then add.', { op: 'double', n: n });
  }
  function halfBig(r) {
    var t = r.pick([3, 5, 7, 9]), u = r.pick([0, 2, 4, 6, 8]), n = t * 10 + u, q = n / 2, wrong = Math.floor(t / 2) * 10 + u / 2;
    return line('Half of ' + n + ' is ', '', q, [wrong], [q + 10, q - 10, q + 1, q - 1],
      'Half of ' + n + ' is ' + q + ', because ' + q + ' + ' + q + ' = ' + n + '.', 'Split ' + n + ' into ' + ((t - 1) * 10) + ' and ' + (10 + u) + '. Halve each part.', { op: 'half', n: n });
  }
  function timeConvert(r) {
    var h = r.int(1, 3), rr = r.pick([15, 30, 45]), m = h * 60 + rr, dec = rr * 5 / 3;
    return line(m + ' minutes is ' + h + (h === 1 ? ' hour' : ' hours') + ' and ', ' minutes', rr, [dec, rr + 10], [m, rr - 10, 60, rr + 20],
      m + ' minutes is ' + h + (h === 1 ? ' hour' : ' hours') + ' and ' + rr + ' minutes.', 'Take away ' + (h * 60) + ' minutes for the ' + (h === 1 ? 'hour' : h + ' hours') + '. What is left?', { op: 'timeConvert', m: m, h: h });
  }
  function timesTens(r) {
    var t = r.int(2, 9), b = r.int(2, 9), a = t * 10, s = a * b, swap = r.chance(0.3), p = swap ? [b, a] : [a, b];
    return line(p[0] + ' × ' + p[1] + ' = ', '', s, [s / 10, s * 10], [s + a, s - a, s + 10, s - 10],
      t + ' × ' + b + ' = ' + (t * b) + ', so ' + a + ' × ' + b + ' = ' + s + '.', 'Do ' + t + ' × ' + b + ' first, then make it tens.', { op: 'timesTens', a: p[0], b: p[1] });
  }

  var POOLS = [
    [
      { id: 'addTens', gen: addTens }, { id: 'addOnes', gen: addOnes }, { id: 'subTens', gen: subTens }, { id: 'subOnes', gen: subOnes },
      { id: 'doubleSmall', gen: doubleSmall }, { id: 'halfSmall', gen: halfSmall }, { id: 'afterBefore', gen: afterBefore }, { id: 'timesEasy', gen: timesEasy },
      { id: 'placeCount', gen: placeCount }, { id: 'tenMoreLess', gen: tenMoreLess }, { id: 'nextParity', gen: nextParity }
    ],
    [
      { id: 'placeValue3', gen: placeValue3 }, { id: 'addRound', gen: addRound }, { id: 'subRound', gen: subRound }, { id: 'addCarry', gen: addCarry },
      { id: 'subBorrow', gen: subBorrow }, { id: 'times34', gen: times34 }, { id: 'shareFact', gen: shareFact }, { id: 'roundTen', gen: roundTen },
      { id: 'extreme', gen: extreme }, { id: 'coins', gen: coins }, { id: 'timeFact', gen: timeFact }, { id: 'hundredMoreLess', gen: hundredMoreLess }
    ],
    [
      { id: 'times68', gen: times68 }, { id: 'fractionOf', gen: fractionOf }, { id: 'missing', gen: missing }, { id: 'roundHundred', gen: roundHundred },
      { id: 'placeValue4', gen: placeValue4 }, { id: 'estimate', gen: estimate }, { id: 'twoStep', gen: twoStep }, { id: 'doubleBig', gen: doubleBig },
      { id: 'halfBig', gen: halfBig }, { id: 'timeConvert', gen: timeConvert }, { id: 'timesTens', gen: timesTens }
    ]
  ];
  var INTROS = [
    'I did my garden maths, but I think I made 3 whoopsies. Can you find them?',
    'I did my pirate maths, but I think I made 3 whoopsies. Can you find them?',
    'I did my rocket maths, but I think I made 3 whoopsies. Can you find them?'
  ];

  function usable(v, max, noOne, right, noMax) {
    if (v === right) return false;
    if (/^-/.test(v) || /NaN|undefined|Infinity/.test(v)) return false; // never negative
    if (/^\d+$/.test(v)) { var n = parseInt(v, 10); if ((n > max && !noMax) || (noOne && n === 1)) return false; }
    return true;
  }

  function makeRound(r, island) {
    var max = LIMITS[island], kinds = r.shuffle(POOLS[island]).slice(0, 6), wrongAt = r.shuffle([0, 1, 2, 3, 4, 5]).slice(0, 3);
    var lines = kinds.map(function (k, i) {
      var s = k.gen(r), isWrong = wrongAt.indexOf(i) >= 0, seen = {}, bad = [], more = [], shown, pool, others;
      seen[s.right] = true;
      s.bad.forEach(function (v) { if (!seen[v] && usable(v, max, s.noOne, s.right, s.noMax)) { seen[v] = true; bad.push(v); } });
      s.more.forEach(function (v) { if (!seen[v] && usable(v, max, s.noOne, s.right, s.noMax)) { seen[v] = true; more.push(v); } });
      shown = isWrong ? r.pick(bad) : s.right;
      pool = bad.concat(more).filter(function (v) { return v !== shown; });
      others = s.pick ? s.pick(shown) : r.shuffle(pool).slice(0, 2);
      return { kind: k.id, before: s.before, shown: shown, after: s.after, right: s.right, wrong: isWrong, others: others, why: s.why, hint: s.hint, check: s.check };
    });
    return { intro: INTROS[island], lines: lines };
  }

  var TITLES = ['Bolt’s Garden Maths', 'Bolt’s Pirate Maths', 'Bolt’s Rocket Maths'];
  [0, 1, 2].forEach(function (island) {
    SQ.rounds.whoops[island] = { id: 'whoops-' + island, title: TITLES[island], make: function (rng) { return makeRound(rng, island); } };
  });

  /* ============================== THE GAME ============================== */
  var THANKS = ['Oops! Silly me. Thank you!', 'Oh yes, that is right! Thanks!', 'Ha! I knew that. ...Almost. Thanks!'];

  function lineText(l, fixedNow) { return l.before + (fixedNow ? l.right : l.shown) + l.after; }
  function readAllText(round, isFixed) {
    return round.intro + ' ' + round.lines.map(function (l, i) { return lineText(l, isFixed(i)) + '.'; }).join(' ');
  }
  function fixReadText(l) { return l.before + '□' + l.after + '. What should it be?'; }
  // Every string a child can have read to them (and the hint and explanation text), for tests/speech.test.mjs.
  function speechStrings(round) {
    var out = [readAllText(round, function () { return false; }), readAllText(round, function () { return true; })];
    round.lines.forEach(function (l) {
      out.push(fixReadText(l), l.why, l.hint, 'Not quite. ' + l.hint, 'That one is right! ' + l.why, lineText(l, false), lineText(l, true));
      l.others.forEach(function (o) { out.push(l.before + o + l.after); });
    });
    return out;
  }

  SQ.registerGame('whoops', {
    speechStrings: speechStrings,
    mount: function (root, round, api) {
      var el = SQ.ui.el;
      var timers = [], dead = false;
      function later(fn, ms) { var t = setTimeout(function () { if (!dead) fn(); }, ms); timers.push(t); return t; }
      var lines = round.lines;
      var total = lines.filter(function (l) { return l.wrong; }).length;
      var fixed = 0, mistakes = 0, finished = false, openIdx = -1, thanksN = 0;
      var recs = [];

      /* ---- Bolt, his bubble and the counter ---- */
      var boltFace = el('div', { class: 'wr-bolt-face', text: '🤖' });
      var party = el('span', { class: 'wr-party', text: '🎉', hidden: true });
      var bolt = el('div', 'wr-bolt', [boltFace, party]);
      var sayText = el('p', { class: 'wr-say-text', text: round.intro });
      var say = el('div', { class: 'wr-say panel' }, [SQ.ui.scroller(el('div', 'wr-say-scroll', [sayText]))]);
      var countNum = el('b', { text: '0 / ' + total });
      var count = el('div', { class: 'wr-count panel', dataset: { role: 'count' } }, [el('span', { text: 'Whoopsies fixed:' }), document.createTextNode(' '), countNum]);
      var readAll = SQ.ui.readButton(function () {
        return readAllText(round, function (i) { return recs[i].state === 'fixed'; });
      });
      readAll.setAttribute('aria-label', 'Read it to me');
      var side = el('div', 'wr-side', [bolt, say, count, readAll]);

      function boltSays(text) {
        sayText.textContent = text;
        say.classList.remove('anim-pop'); void say.offsetWidth; say.classList.add('anim-pop');
      }
      function wobble(n) { n.classList.remove('anim-shake'); void n.offsetWidth; n.classList.add('anim-shake'); later(function () { n.classList.remove('anim-shake'); }, 450); }

      /* ---- the six line cards ---- */
      var grid = SQ.ui.scroller(el('div', 'wr-lines'));
      // On a phone or short screen the list may scroll inside itself (a .sq-scroll panel) when the fix picker leaves it little room;
      // in the regular layout it is a plain grid exactly as before.
      function syncScroll() { grid.classList.toggle('sq-scroll', SQ.ui.sizeClass() === 'phone' || SQ.ui.sizeClass() === 'short'); }
      syncScroll();
      window.addEventListener('sq:sizeclass', syncScroll);
      lines.forEach(function (l, i) {
        var val = el('span', { class: 'wr-val', text: l.shown });
        var text = el('span', 'wr-text', [document.createTextNode(l.before), val, document.createTextNode(l.after)]);
        var badge = el('span', { class: 'wr-badge', hidden: true });
        var card = el('button', { class: 'wr-line', type: 'button', dataset: { i: i }, 'aria-label': 'Line ' + (i + 1) + ': ' + lineText(l, false) }, [text, badge]);
        var rec = { line: l, card: card, val: val, badge: badge, state: 'open' }; // state: open | fixed | checked | right
        card.addEventListener('click', function () { onLine(i); });
        recs.push(rec);
        grid.appendChild(card);
      });
      function mark(rc, state, label) {
        rc.state = state;
        rc.card.classList.remove('is-selected');
        rc.card.classList.add('is-' + state);
        rc.badge.textContent = label;
        rc.badge.hidden = false;
      }

      /* ---- the dock: idle message, or the fix picker ---- */
      var dock = el('div', { class: 'wr-dock panel panel-soft', dataset: { role: 'dock' } });
      function dockIdle(text) {
        dock.innerHTML = '';
        dock.classList.remove('is-fix');
        if (wrap) wrap.classList.remove('is-fixing');
        dock.appendChild(el('div', { class: 'wr-idle', text: text }));
      }
      function openFix(i) {
        var rc = recs[i], l = rc.line;
        openIdx = i;
        recs.forEach(function (o, k) { o.card.classList.toggle('is-selected', k === i && o.state === 'open'); });
        dock.innerHTML = '';
        dock.classList.add('is-fix');
        if (wrap) wrap.classList.add('is-fixing');   // phone: the header's Read it to me hides while the picker has its own
        var blank = el('span', { class: 'wr-blank', 'aria-label': 'blank' });
        var read = SQ.ui.readButton(function () { return fixReadText(l); });
        read.setAttribute('aria-label', 'Read this line to me');
        dock.appendChild(el('div', 'wr-fix-head', [el('div', { class: 'wr-fix-line', dataset: { role: 'fix-line' } }, [document.createTextNode(l.before), blank, document.createTextNode(l.after)]), read]));
        dock.appendChild(el('div', { class: 'wr-fix-q', text: 'What should it be?' }));
        var row = el('div', 'wr-options');
        SQ.ui.shuffle([l.right].concat(l.others)).forEach(function (txt) {
          var b = el('button', { class: 'btn wr-opt', type: 'button', text: txt, dataset: { val: txt } });
          b.addEventListener('click', function () { onPick(i, b, txt); });
          row.appendChild(b);
        });
        dock.appendChild(row);
        dock.classList.remove('anim-fade-in'); void dock.offsetWidth; dock.classList.add('anim-fade-in');
        later(function () { if (rc.card.scrollIntoView) rc.card.scrollIntoView({ block: 'nearest' }); }, 60);
      }
      function closeFix() {
        if (openIdx >= 0) recs[openIdx].card.classList.remove('is-selected');
        openIdx = -1;
        dockIdle('Tap a line you think is wrong.');
      }

      function onLine(i) {
        if (finished) return;
        var rc = recs[i], l = rc.line;
        if (rc.state === 'fixed' || rc.state === 'checked' || rc.state === 'right') return;
        if (l.wrong) {
          api.sfx('tap');
          if (openIdx === i) { closeFix(); return; }
          openFix(i);
          boltSays('Hmm, did I get that one wrong? What should it be?');
        } else {
          mistakes++;
          api.sfx('wrong');
          if (openIdx === i) closeFix();
          mark(rc, 'checked', 'checked ✓');
          wobble(rc.card);
          var msg = 'That one is right! ' + l.why;
          api.nudge(msg);
          boltSays(msg + ' Try another line.');
        }
      }

      function onPick(i, btn, txt) {
        if (finished || openIdx !== i) return;
        var rc = recs[i], l = rc.line;
        if (txt === l.right) {
          api.sfx('right');
          rc.val.innerHTML = '';
          rc.val.appendChild(el('s', { class: 'wr-old', text: l.shown }));
          rc.val.appendChild(document.createTextNode(' '));
          rc.val.appendChild(el('b', { class: 'wr-new', text: l.right }));
          mark(rc, 'fixed', 'fixed ✓');
          openIdx = -1;
          fixed++;
          countNum.textContent = fixed + ' / ' + total;
          api.setProgress(fixed, total, 'whoopsies fixed');
          if (fixed >= total) {
            finished = true;
            recs.forEach(function (o) { if (o.state === 'open') mark(o, 'right', 'right ✓'); });
            dockIdle('All ' + total + ' whoopsies fixed. Great checking!');
            party.hidden = false;
            bolt.classList.add('is-cheer');
            boltSays('Hooray! You found all ' + total + ' whoopsies. Thank you!');
            later(function () { api.complete({ mistakes: mistakes }); }, 2400);
          } else {
            dockIdle('Tap another line you think is wrong.');
            boltSays(THANKS[thanksN++ % THANKS.length] + ' ' + l.why);
          }
        } else {
          mistakes++;
          api.sfx('wrong');
          btn.classList.remove('anim-shake'); void btn.offsetWidth; btn.classList.add('anim-shake');
          btn.style.pointerEvents = 'none';
          later(function () { btn.classList.remove('anim-shake'); btn.disabled = true; btn.classList.add('wr-dim'); }, 420);
          var hint = 'Not quite. ' + l.hint;
          api.nudge(hint);
          boltSays(hint + ' Try again.');
        }
      }

      var main = el('div', 'wr-main', [grid, dock]);
      var wrap = el('div', 'wr', [side, main]);
      root.appendChild(wrap);
      dockIdle('Tap a line you think is wrong.');
      api.setProgress(0, total, 'whoopsies fixed');

      return function cleanup() {
        dead = true;
        window.removeEventListener('sq:sizeclass', syncScroll);
        timers.forEach(clearTimeout);
        SQ.speech.stop();
      };
    }
  });
})();
