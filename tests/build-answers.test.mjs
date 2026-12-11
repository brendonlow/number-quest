// Number Quest "Build It!" answers test (pure Node). Run: node number-quest/tests/build-answers.test.mjs
// Loads js/maths.js and js/games/build.js in a vm context with a stub window/SQ, generates seeds 1..300 per island and checks
// every invariant with an independent evaluator written here (own coin solver, own division, own fraction arithmetic).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const win = {};
const ctx = vm.createContext({ window: win, console, Math, JSON, Object, Array, Number, String, Infinity, parseFloat, parseInt });
vm.runInContext('window.SQ = { rounds: { build: [] }, games: {}, registerGame: function (t, d) { this.games[t] = d; } };', ctx);
vm.runInContext(readFileSync(path.join(root, 'js/maths.js'), 'utf8'), ctx, { filename: 'maths.js' });
vm.runInContext(readFileSync(path.join(root, 'js/games/build.js'), 'utf8'), ctx, { filename: 'build.js' });
const SQ = win.SQ;

let failures = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failures++; if (failures <= 25) console.log('FAIL ' + msg); } };

// independent: fewest coins that make `price` from `coins` (unbounded), or Infinity
function fewest(price, coins) {
  const best = new Array(price + 1).fill(Infinity); best[0] = 0;
  for (let p = 1; p <= price; p++) for (const c of coins) if (c <= p && best[p - c] + 1 < best[p]) best[p] = best[p - c] + 1;
  return best[price];
}
const dollars = (c) => (c < 100 ? c + 'c' : '$' + (c / 100).toFixed(2).replace(/\.00$/, ''));
const bad = (s) => /undefined|NaN|\[object|  /.test(s) || /\bnull\b/.test(s);

const RANGES = {
  0: { price: [30, 95], coins: [5, 10, 20, 50], total: [6, 12], groups: [2, 3], exact: true, dens: [2, 4], spaces: (d) => d },
  1: { price: [105, 495], coins: [5, 10, 20, 50, 100, 200], total: [12, 24], groups: [3, 4, 5], exact: true, dens: [3, 5, 8], spaces: (d) => d },
  2: { price: [100, 600], coins: [5, 10, 20, 50, 100, 200], total: [10, 24], groups: [3, 4, 5], exact: false, dens: [2, 3, 4, 5], spaces: null }
};
const SPACES2 = { 2: [8, 6, 10], 3: [6], 4: [8, 12], 5: [10] };

for (const isl of [0, 1, 2]) {
  const def = SQ.rounds.build[isl], R = RANGES[isl];
  ok(def && def.id === 'build-' + isl && typeof def.title === 'string' && typeof def.make === 'function', `island ${isl}: registered with id, title, make`);
  const seen = new Set(), types = { pay: new Set(), share: new Set(), frac: new Set() };
  for (let seed = 1; seed <= 300; seed++) {
    const rng = SQ.maths.rngFor(seed, def.id);
    const round = def.make(rng);
    const again = def.make(SQ.maths.rngFor(seed, def.id));
    const tag = `island ${isl} seed ${seed}`;
    ok(JSON.stringify(round) === JSON.stringify(again), `${tag}: same seed gives the identical round`);
    seen.add(JSON.stringify(round));
    ok(round.jobs.length === 3 && round.jobs.map((j) => j.kind).join() === 'pay,share,fraction', `${tag}: three jobs pay, share, fraction`);
    const [pay, share, fr] = round.jobs;

    // PAY
    ok(pay.price >= R.price[0] && pay.price <= R.price[1] && pay.price % 5 === 0, `${tag}: pay price ${pay.price} in range and a multiple of 5`);
    ok(JSON.stringify(pay.coins) === JSON.stringify(R.coins), `${tag}: coin types ${pay.coins}`);
    ok(pay.coins.every((c) => [5, 10, 20, 50, 100, 200].includes(c)), `${tag}: only Australian coins 5c..$2`);
    const need = fewest(pay.price, pay.coins);
    ok(need <= 12, `${tag}: price can be made in 12 coins or fewer (needs ${need})`);
    if (isl === 2) ok(pay.exactCount === need && need >= 1, `${tag}: exactCount ${pay.exactCount} is the true minimum ${need}`);
    else ok(pay.exactCount === null, `${tag}: no coin count on islands 0-1`);
    ok(pay.item && pay.item.emoji && pay.item.name, `${tag}: pay item has emoji and name`);
    types.pay.add(pay.item.name + pay.price);
    const pt = SQ.buildText.pay(pay, false), pp = SQ.buildText.pay(pay, true);
    ok(!bad(pt) && !bad(pp), `${tag}: pay text clean: ${pt}`);
    const m = dollars(pay.price);
    ok(pt.includes('It costs ' + m + '.') && pt.includes(pay.item.emoji + ' ' + pay.item.name), `${tag}: pay text has price ${m} and item`);
    if (isl === 2) {
      const want = 'Use exactly ' + pay.exactCount + (pay.exactCount === 1 ? ' coin.' : ' coins.');
      ok(pt.endsWith(want), `${tag}: pay text says "${want}"`);
    } else ok(!/exactly/.test(pt), `${tag}: no coin count wording on islands 0-1`);
    ok(!/[\u{1F000}-\u{1FFFF}]/u.test(pp), `${tag}: plain speech text has no emoji`);

    // SHARE
    ok(share.total >= R.total[0] && share.total <= R.total[1], `${tag}: share total ${share.total} in range`);
    ok(R.groups.includes(share.groups), `${tag}: groups ${share.groups}`);
    const per = Math.floor(share.total / share.groups), rem = share.total - per * share.groups;
    ok(share.perGroup === per && share.spare === rem, `${tag}: perGroup ${share.perGroup}/spare ${share.spare} match ${share.total} / ${share.groups}`);
    if (R.exact) ok(rem === 0 && share.spare === 0, `${tag}: divides exactly`);
    else ok(share.spare > 0 && share.spare < share.groups, `${tag}: spare ${share.spare} is between 0 and ${share.groups}`);
    ok(per >= 1, `${tag}: at least one each`);
    for (const k of ['emoji', 'itemName', 'itemNamePlural', 'groupName', 'groupNamePlural', 'groupEmoji']) ok(typeof share[k] === 'string' && share[k].length > 0, `${tag}: share.${k}`);
    types.share.add(share.itemName + share.total + share.groups);
    const st = SQ.buildText.share(share, false);
    ok(!bad(st), `${tag}: share text clean: ${st}`);
    ok(st.startsWith('Share ' + share.total + ' ' + share.emoji + ' ' + share.itemNamePlural + ' fairly between ' + share.groups + ' ' + share.groupNamePlural + '.'), `${tag}: share text numbers and plurals: ${st}`);
    ok(R.exact ? !/spare/.test(st) : st.endsWith('Leave any spare ones in the tray.'), `${tag}: spare wording matches island`);

    // FRACTION
    ok(fr.num > 0 && fr.num < fr.den, `${tag}: ${fr.num}/${fr.den} is a proper fraction`);
    ok(R.dens.includes(fr.den), `${tag}: denominator ${fr.den} allowed`);
    if (isl === 0) ok([[1, 2], [1, 4], [3, 4], [2, 4]].some(([n, d]) => n === fr.num && d === fr.den), `${tag}: halves and quarters only`);
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    if (!(isl === 0 && fr.num === 2 && fr.den === 4)) ok(gcd(fr.num, fr.den) === 1, `${tag}: ${fr.num}/${fr.den} is simplified`);
    if (isl < 2) ok(fr.spaces === fr.den, `${tag}: spaces equals den on islands 0-1`);
    else ok(SPACES2[fr.den].includes(fr.spaces) && fr.spaces > fr.den && fr.spaces % fr.den === 0, `${tag}: island 2 spaces ${fr.spaces} is a multiple of ${fr.den}`);
    const needN = fr.num * fr.spaces / fr.den;
    ok(Number.isInteger(needN) && fr.need === needN && fr.need > 0 && fr.need < fr.spaces, `${tag}: need ${fr.need} = ${fr.num}/${fr.den} of ${fr.spaces}`);
    ok(['brownie', 'chocolate', 'spacebar'].includes(fr.food), `${tag}: known food ${fr.food}`);
    types.frac.add(fr.num + '/' + fr.den + 'x' + fr.spaces + fr.food);
    const ft = SQ.buildText.fraction(fr);
    ok(!bad(ft) && ft.startsWith('Fill ' + fr.num + '/' + fr.den + ' of the '), `${tag}: fraction text clean: ${ft}`);
  }
  ok(seen.size >= 20, `island ${isl}: ${seen.size} distinct rounds over 300 seeds (need 20)`);
  ok(types.pay.size >= 20 && types.share.size >= 6 && types.frac.size >= 4, `island ${isl}: variety pay ${types.pay.size}, share ${types.share.size}, fraction ${types.frac.size}`);
  console.log(`island ${isl}: ${seen.size} distinct rounds, pay ${types.pay.size}, share ${types.share.size}, fraction ${types.frac.size}`);
}

// different seeds give different numbers
for (const isl of [0, 1, 2]) {
  const def = SQ.rounds.build[isl];
  const a = JSON.stringify(def.make(SQ.maths.rngFor(1, def.id))), b = JSON.stringify(def.make(SQ.maths.rngFor(2, def.id)));
  ok(a !== b, `island ${isl}: seeds 1 and 2 differ`);
}

// the coin-count island: a specific known price
{
  const t = SQ.buildText.pay({ item: { emoji: '🔭', name: 'telescope' }, price: 285, coins: [5, 10, 20, 50, 100, 200], exactCount: 5 }, false);
  ok(t === 'Pay for the 🔭 telescope. It costs $2.85. Use exactly 5 coins.', 'pay text example: ' + t);
  ok(fewest(285, [5, 10, 20, 50, 100, 200]) === 5, 'independent solver: $2.85 needs 5 coins');
  const t1 = SQ.buildText.share({ total: 1, groups: 1, itemName: 'biscuit', itemNamePlural: 'biscuits', groupName: 'plate', groupNamePlural: 'plates', emoji: '🍪', spare: 0 }, false);
  ok(t1 === 'Share 1 🍪 biscuit fairly between 1 plate.', 'singular wording: ' + t1);
}

console.log(`${checks} checks, ${failures} failed`);
console.log(failures ? 'FAILED' : 'ALL PASSED');
process.exit(failures ? 1 : 0);
