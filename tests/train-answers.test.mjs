// Number Quest: Number Train answers test. Run: node tests/train-answers.test.mjs
// Plain Node: loads js/maths.js and js/games/train.js into a vm context with a stub window. No browser needed.
// It checks every generated round with its OWN parser/calculator, working only from what the child is shown (labels and rule text).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const win = { rounds: null };
const SQ = { rounds: { detective: [], pages: [], whoops: [], train: [], build: [] }, registerGame() {}, debug: {} };
win.SQ = SQ;
const ctx = vm.createContext({ window: win, Math, Number, String, Object, Array, JSON, isFinite, Date });
for (const f of ['../js/maths.js', '../js/games/train.js']) vm.runInContext(readFileSync(path.resolve(here, f), 'utf8'), ctx, { filename: f });
const M = win.SQ.maths;

let failures = 0, shown = 0;
const bad = (msg) => { failures++; if (shown++ < 25) console.log('FAIL ' + msg); };
const check = (cond, msg) => { if (!cond) bad(msg); };
const eps = (a, b) => Math.abs(a - b) < 1e-9;

// ---- independent parsers: what the child sees -> a number ----
function parseValue(label) {
  let m;
  if ((m = /^(\d+)$/.exec(label))) return +m[1];
  if ((m = /^(\d+)c$/.exec(label))) return +m[1];                       // cents
  if ((m = /^\$(\d+)(?:\.(\d\d))?$/.exec(label))) return +m[1] * 100 + (m[2] ? +m[2] : 0);
  if (label === '1 whole') return 1;
  if ((m = /^(\d+)\/(\d+)$/.exec(label))) return +m[1] / +m[2];
  if ((m = /^(\d+) ([+−×÷]) (\d+)$/.exec(label))) {
    const a = +m[1], b = +m[3];
    if (m[2] === '+') return a + b;
    if (m[2] === '−') return a - b;
    if (m[2] === '×') return a * b;
    if (b === 0 || a % b !== 0) return NaN;                              // a division must be exact
    return a / b;
  }
  return NaN;
}
const direction = (rule) => /^(Smallest|Cheapest|Count by|Double)/.test(rule) ? 1 : /^(Biggest|Count back)/.test(rule) ? -1 : 0;
const sig = (r) => JSON.stringify(r);
const plain = (x) => JSON.parse(JSON.stringify(x));          // vm objects -> this realm

function genRound(island, seed) {
  const def = SQ.rounds.train[island];
  return plain(def.make(M.rngFor(seed, def.id)));
}
const digitsOf = (n) => String(n).split('').sort().join('');

check(SQ.rounds.train.length === 3, 'three islands registered');
const ids = SQ.rounds.train.map((d) => d.id);
check(new Set(ids).size === 3 && ids.every((i) => i), 'three distinct round ids');

for (let island = 0; island < 3; island++) {
  const distinct = new Set();
  for (let seed = 1; seed <= 300; seed++) {
    const r = genRound(island, seed), tag = `island ${island} seed ${seed}`;
    distinct.add(sig(r));
    check(sig(genRound(island, seed)) === sig(r), tag + ': same seed gives the identical round');
    const text = JSON.stringify(r);
    check(!/undefined|NaN|null/.test(text) && !/ {2}/.test(text.replace(/\\u[0-9a-f]{4}/g, '')), tag + ': no undefined / NaN / doubled spaces');
    check(r.trains.length === 3, tag + ': exactly 3 trains');
    r.trains.forEach((t, ti) => {
      const tg = `${tag} train ${ti + 1} (${t.rule})`;
      const n = t.cards.length;
      check(n >= 4 && n <= 6, tg + ': 4-6 cards');
      check(new Set(t.cards.map((c) => c.label)).size === n, tg + ': labels distinct');
      const dir = direction(t.rule);
      check(dir !== 0, tg + ': rule text has a known direction');
      const vals = t.cards.map((c) => parseValue(c.label));
      check(vals.every((v) => !Number.isNaN(v)), tg + ': every label parses');
      check(vals.every((v, i) => eps(v, t.cards[i].value)), tg + ': value equals the value read from the label (' + t.cards.map((c) => c.label + '=' + c.value) + ')');
      check(vals.every((v, i) => i === 0 || (dir > 0 ? v > vals[i - 1] : v < vals[i - 1])), tg + ': correct order is strictly ' + (dir > 0 ? 'increasing' : 'decreasing'));
      check(vals.every((v) => v >= 0), tg + ': no negatives');
      // locked, tray
      check(Array.isArray(t.locked) && t.locked.every((i) => Number.isInteger(i) && i >= 0 && i < n), tg + ': locked indices valid');
      const unlocked = [...Array(n).keys()].filter((i) => !t.locked.includes(i));
      check(t.tray.length === unlocked.length && [...t.tray].sort((a, b) => a - b).join() === unlocked.join(), tg + ': tray is a permutation of the unlocked cards');
      check(t.tray.join() !== unlocked.join(), tg + ': tray is not already in the correct order');
      check(typeof t.hint === 'string' && t.hint.length > 5 && typeof t.startLabel === 'string' && typeof t.endLabel === 'string', tg + ': hint and labels present');
      check(t.startLabel.length > 0, tg + ': first carriage is labelled');
      // frac
      t.cards.forEach((c) => {
        if (t.kind === 'fraction') {
          const lab = c.frac && (c.frac.den === 1 ? '1 whole' : c.frac.num + '/' + c.frac.den);
          check(c.frac && lab === c.label && c.frac.num <= c.frac.den && eps(c.frac.num / c.frac.den, c.value), tg + ': fraction bar matches the label ' + c.label);
        } else check(c.frac === undefined, tg + ': only fraction cards carry frac');
      });
      // pattern trains
      const isPattern = t.kind === 'pattern';
      if (isPattern) {
        check(t.locked.includes(0), tg + ': pattern locks the first carriage');
        const m = /by (\d+)s$/.exec(t.rule);
        if (m) {
          const k = +m[1];
          check(vals.every((v, i) => i === 0 || Math.abs(v - vals[i - 1]) === k), tg + ': constant step of ' + k + ' matches the rule');
        } else {
          check(/^Double/.test(t.rule) && vals.every((v, i) => i === 0 || v === vals[i - 1] * 2), tg + ': doubling');
        }
        check(t.endLabel === '' || t.endLabel.length > 0, tg + ': end label is a string');
      } else {
        check(t.locked.length === 0, tg + ': only patterns have a locked carriage');
      }
    });

    // ---- island specifics ----
    const [a, b, c] = r.trains;
    const nums = (t) => t.cards.map((x) => x.value);
    if (island === 0) {
      check(a.kind === 'number' && a.cards.length === 5 && a.rule === 'Smallest to biggest' && nums(a).every((v) => v >= 10 && v <= 99), `${tag}: T1 five 2-digit numbers smallest to biggest`);
      const sw = (x, y) => String(x)[0] === String(y)[1] && String(x)[1] === String(y)[0] && x !== y;
      check(nums(a).some((x) => nums(a).some((y) => sw(x, y))), `${tag}: T1 has a digit-swapped pair (${nums(a)})`);
      check(b.kind === 'pattern' && [2, 5, 10].includes(+/by (\d+)s/.exec(b.rule)?.[1]) && /^Count by/.test(b.rule), `${tag}: T2 counts by 2s, 5s or 10s`);
      check(c.kind === 'number' && c.cards.length === 5 && c.rule === 'Biggest to smallest' && nums(c).every((v) => v >= 50 && v <= 200), `${tag}: T3 five numbers 50-200 biggest to smallest`);
    } else if (island === 1) {
      check(a.kind === 'number' && a.cards.length === 5 && a.rule === 'Smallest to biggest' && a.cards.every((x) => /^[1-9]\d{2,3}$/.test(x.label)), `${tag}: T1 3- and 4-digit numbers, no comma or space (${a.cards.map((x) => x.label)})`);
      const sigs = a.cards.map((x) => digitsOf(x.label));
      check(sigs.some((s, i) => sigs.indexOf(s) !== i), `${tag}: T1 has confusable numbers with the same digits`);
      check(a.cards.some((x) => x.label.length === 3) && a.cards.some((x) => x.label.length === 4), `${tag}: T1 mixes 3- and 4-digit`);
      const step = +/by (\d+)s/.exec(b.rule)?.[1], back = /^Count back/.test(b.rule);
      check(b.kind === 'pattern' && (back ? [5, 10].includes(step) : [3, 4].includes(step)), `${tag}: T2 forwards 3s/4s or back 5s/10s (${b.rule})`);
      check(c.kind === 'money' && c.rule === 'Cheapest to most expensive' && c.cards.length === 5, `${tag}: T3 money cheapest to dearest`);
      check(c.cards.some((x) => /^\d+c$/.test(x.label)) && c.cards.some((x) => /^\$/.test(x.label)), `${tag}: T3 mixes cents and dollars (${c.cards.map((x) => x.label)})`);
      check(c.cards.every((x) => x.label === (x.value < 100 ? x.value + 'c' : '$' + Math.floor(x.value / 100) + (x.value % 100 ? '.' + String(x.value % 100).padStart(2, '0') : ''))), `${tag}: T3 money formatted like SQ.maths.money`);
      check(c.cards.every((x) => x.value % 5 === 0), `${tag}: T3 uses 5c multiples`);
    } else {
      check(a.kind === 'fraction' && a.rule === 'Smallest to biggest' && a.cards.length === 5, `${tag}: T1 five fractions smallest to biggest`);
      check(a.cards.every((x) => ['1/8', '1/4', '1/3', '1/2', '2/3', '3/4', '1 whole'].includes(x.label)), `${tag}: T1 fractions from the allowed set`);
      check(b.kind === 'sum' && b.rule === 'Smallest answer to biggest answer' && b.cards.length === 5, `${tag}: T2 five number sentences by answer`);
      const ops = new Set(b.cards.map((x) => x.label.split(' ')[1]));
      check(ops.size >= 3, `${tag}: T2 uses at least 3 different operations (${[...ops]})`);
      check(b.cards.every((x) => /^\d+ [+−×÷] \d+$/.test(x.label)) && new Set(b.cards.map((x) => parseValue(x.label))).size === 5, `${tag}: T2 expressions only, all answers distinct`);
      const kindOk = /^Count back by 7s$/.test(c.rule) || /^Count by 25s$/.test(c.rule) || /^Double each time$/.test(c.rule);
      check(c.kind === 'pattern' && kindOk && c.cards.length === 5, `${tag}: T3 harder pattern (${c.rule})`);
    }
  }
  check(distinct.size >= 20, `island ${island}: at least 20 distinct rounds across 300 seeds (got ${distinct.size})`);
  console.log(`island ${island}: ${distinct.size} distinct rounds in 300 seeds`);
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nALL PASS: Number Train answers test');
process.exit(failures ? 1 : 0);
