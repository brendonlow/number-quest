// Number Quest maths helper test. Run: node tests/maths.test.mjs
// Plain Node: loads js/maths.js into a vm context with a stub window. No browser needed.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const code = readFileSync(path.resolve(here, '../js/maths.js'), 'utf8');
const win = {};
const ctx = vm.createContext({ window: win, Math, Number, String, Object, Array, isFinite });
vm.runInContext(code, ctx, { filename: 'maths.js' });
const M = win.SQ.maths;

let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };
const eq = (got, want, msg) => ok(got === want, msg + (got === want ? '' : `  (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`));
const arr = (a) => Array.from(a); // vm arrays have another realm's prototype

ok(!!M && ['rng', 'money', 'say', 'options'].every((k) => typeof M[k] === 'function'), 'SQ.maths has rng, money, say, options');

// ---- rng ----
{
  const a = M.rng(42), b = M.rng(42), c = M.rng(43);
  const sa = Array.from({ length: 20 }, () => a.next()), sb = Array.from({ length: 20 }, () => b.next()), sc = Array.from({ length: 20 }, () => c.next());
  ok(JSON.stringify(sa) === JSON.stringify(sb), 'rng: same seed gives the same sequence');
  ok(JSON.stringify(sa) !== JSON.stringify(sc), 'rng: a different seed gives a different sequence');
  ok(sa.every((x) => x >= 0 && x < 1), 'rng.next() is in [0, 1)');
  const r = M.rng(7); let lo = Infinity, hi = -Infinity, seen = new Set();
  for (let i = 0; i < 5000; i++) { const v = r.int(3, 9); lo = Math.min(lo, v); hi = Math.max(hi, v); seen.add(v); if (!Number.isInteger(v)) lo = -1; }
  ok(lo === 3 && hi === 9 && seen.size === 7, 'rng.int(3, 9) stays within 3..9 inclusive and hits both ends');
  ok(M.rng(1).int(5, 5) === 5, 'rng.int(5, 5) is 5');
  const items = ['a', 'b', 'c', 'd'], p = M.rng(9);
  ok(Array.from({ length: 200 }, () => p.pick(items)).every((x) => items.includes(x)), 'rng.pick returns array members');
  const orig = [1, 2, 3, 4, 5, 6], sh = M.rng(5).shuffle(orig);
  ok(sh !== orig && orig.join() === '1,2,3,4,5,6' && arr(sh).sort().join() === '1,2,3,4,5,6', 'rng.shuffle returns a new array with the same members and leaves the original alone');
  ok(M.rng(5).shuffle(orig).join() === M.rng(5).shuffle(orig).join(), 'rng.shuffle is deterministic for a seed');
  const ch = M.rng(11); let hit = 0; for (let i = 0; i < 4000; i++) if (ch.chance(0.25)) hit++;
  ok(hit > 800 && hit < 1200, `rng.chance(0.25) is about a quarter (${hit}/4000)`);
  ok(!M.rng(1).chance(0) && M.rng(1).chance(1), 'rng.chance(0) is never, chance(1) is always');
  ok(M.rngFor(5, 'x').next() === M.rngFor(5, 'x').next() && M.rngFor(5, 'x').next() !== M.rngFor(5, 'y').next(), 'rngFor mixes the round id into the seed');
}

// ---- money ----
eq(M.money(85), '85c', 'money(85) is 85c');
eq(M.money(5), '5c', 'money(5) is 5c');
eq(M.money(0), '0c', 'money(0) is 0c');
eq(M.money(99), '99c', 'money(99) is 99c');
eq(M.money(100), '$1', 'money(100) is $1');
eq(M.money(200), '$2', 'money(200) is $2');
eq(M.money(375), '$3.75', 'money(375) is $3.75');
eq(M.money(305), '$3.05', 'money(305) is $3.05');
eq(M.money(350), '$3.50', 'money(350) is $3.50');

// ---- say ----
const S = [
  ['8 - 3', '8 take away 3'], ['8 − 3', '8 take away 3'], ['12-5', '12 take away 5'],
  ['4 + 5', '4 plus 5'], ['3 × 4', '3 times 4'], ['12 ÷ 3', '12 divided by 3'], ['2 + 3 = 5', '2 plus 3 equals 5'],
  ['85c', '85 cents'], ['1c', '1 cent'], ['$3.75', '3 dollars 75'], ['$2', '2 dollars'], ['$1', '1 dollar'],
  ['7 + □ = 10', '7 plus what number equals 10'], ['□ + 3 = 8', 'what number plus 3 equals 8'],
  ['8 - ? = 5', '8 take away what number equals 5'], ['3 + 4 = ?', '3 plus 4 equals what number'], ['? + 3 = 8', 'what number plus 3 equals 8'],
  ['What is 5 + 3?', 'What is 5 plus 3?'], ['Is it a two-digit number?', 'Is it a two-digit number?'],
  ['1/2', 'one half'], ['3/4', 'three quarters'], ['1/4', 'one quarter'], ['2/3', 'two thirds'], ['1/3', 'one third'],
  ['2/5', 'two fifths'], ['3/8', 'three eighths'], ['7/10', 'seven tenths'], ['1/10', 'one tenth'], ['1 1/2', '1 and one half'],
  ['5 < 9', '5 is less than 9'], ['9 > 5', '9 is greater than 5'],
  ['Sam has $3.75 and spends 85c. 3/4 of 8 = 6.', 'Sam has 3 dollars 75 and spends 85 cents. three quarters of 8 equals 6.'],
  ['Pip had 12 apples.', 'Pip had 12 apples.'],
  ['Start at 21. First hop −1 to 20.', 'Start at 21. First hop minus 1 to 20.'], ['hop -5 to 30', 'hop minus 5 to 30'],
  ['First hop +15 min to 5:00.', 'First hop plus 15 minutes to 5:00.'], ['1 min', '1 minute'], ['It takes 45 mins.', 'It takes 45 minutes.'],
  ['Pay for the 🦴 dog bone. It costs 35c.', 'Pay for the dog bone. It costs 35 cents.'], ['Fill 3/4 of the tray ✨', 'Fill three quarters of the tray']
];
for (const [i, o] of S) eq(M.say(i), o, `say(${JSON.stringify(i)})`);
eq(M.say(''), '', 'say("") is empty');
eq(M.say(null), '', 'say(null) is empty');

// ---- options ----
{
  let bad = 0, why = '';
  const r = M.rng(2024);
  for (let t = 0; t < 1000; t++) {
    const answer = r.int(0, 60), n = r.int(2, 5);
    const cands = Array.from({ length: r.int(0, 7) }, () => r.int(-5, 70)); // may include dupes, negatives and the answer
    if (r.chance(0.2)) cands.push(answer);
    const out = arr(M.options(answer, cands, r, n));
    const distinct = new Set(out).size === out.length;
    const good = out.length === n && distinct && out.includes(answer) && out.every((v) => Number.isInteger(v) && v >= 0);
    if (!good) { bad++; why = why || JSON.stringify({ answer, cands, n, out }); }
  }
  ok(bad === 0, 'options: 1,000 random cases give n distinct non-negative values containing the answer' + (why ? ' ' + why : ''));
  const d = arr(M.options(10, [11, 11, 12, -3, 10], M.rng(1)));
  ok(d.length === 3 && d.includes(10) && new Set(d).size === 3 && d.every((v) => v >= 0), 'options: default n is 3');
  const z = arr(M.options(0, [], M.rng(1)));
  ok(z.length === 3 && z.includes(0) && z.every((v) => v >= 0 && Number.isInteger(v)), 'options: answer 0 with no candidates falls back to non-negative values');
  const a = M.options(20, [18, 19, 21, 25], M.rng(3)).join(), b = M.options(20, [18, 19, 21, 25], M.rng(3)).join();
  ok(a === b, 'options: deterministic for the same rng seed');
  ok(arr(M.options(20, [], M.rng(4))).every((v) => [19, 21, 18, 22, 10, 30, 20].includes(v)), 'options: with no candidates uses answer +-1, +-2, +-10');
}

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
