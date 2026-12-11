// Whoops! Robot answers test. Run: node tests/whoops-answers.test.mjs
// Plain Node: loads js/maths.js and js/games/whoops.js in a vm context with a stub window, generates seeds 1..300 per island and
// checks every round with an INDEPENDENT evaluator written here (it works from the `check` numbers and from the strings the child is shown).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(path.resolve(here, p), 'utf8');
const win = { SQ: { rounds: { whoops: [] }, registerGame() {} } };
const ctx = vm.createContext({ window: win, Math, Number, String, Object, Array, isFinite, Error, JSON });
vm.runInContext(read('../js/maths.js'), ctx, { filename: 'maths.js' });
vm.runInContext(read('../js/games/whoops.js'), ctx, { filename: 'whoops.js' });
const SQ = win.SQ;

let failures = 0;
const bad = [];
const ok = (cond, msg) => { if (!cond) { failures++; if (bad.length < 40) bad.push('FAIL ' + msg); } return cond; };
const plain = (x) => JSON.parse(JSON.stringify(x));

const POOLS = [
  ['addTens', 'addOnes', 'subTens', 'subOnes', 'doubleSmall', 'halfSmall', 'afterBefore', 'timesEasy', 'placeCount', 'tenMoreLess', 'nextParity'],
  ['placeValue3', 'addRound', 'subRound', 'addCarry', 'subBorrow', 'times34', 'shareFact', 'roundTen', 'extreme', 'coins', 'timeFact', 'hundredMoreLess'],
  ['times68', 'fractionOf', 'missing', 'roundHundred', 'placeValue4', 'estimate', 'twoStep', 'doubleBig', 'halfBig', 'timeConvert', 'timesTens']
];
const MAX = [999, 1000, 10000];
const WORDS = { One: 1, Two: 2, Three: 3, Four: 4, Five: 5, Six: 6, Seven: 7, Eight: 8, Nine: 9, Ten: 10 };
const TIME = { // own table of the time facts: prefix, suffix, true value
  halfHour: ['Half an hour is ', ' minutes', 30], quarterHour: ['A quarter of an hour is ', ' minutes', 15], hour: ['One hour is ', ' minutes', 60],
  twoHours: ['Two hours is ', ' minutes', 120], day: ['A day has ', ' hours', 24], week: ['A week has ', ' days', 7],
  year: ['A year has ', ' months', 12], minute: ['A minute has ', ' seconds', 60]
};

// ---- independent evaluator for equations: "a op b (op c) = n", × and ÷ before + and − ----
function evalExpr(s) {
  const m = /^(\d+(?: [−+×÷] \d+)+) = (\d+)$/.exec(s);
  if (!m) return null;
  const t = m[1].split(' ');
  const n = t.filter((_, i) => i % 2 === 0).map(Number), o = t.filter((_, i) => i % 2 === 1);
  for (let i = 0; i < o.length;) {
    if (o[i] === '×') { n.splice(i, 2, n[i] * n[i + 1]); o.splice(i, 1); }
    else if (o[i] === '÷') { if (n[i] % n[i + 1] !== 0) return { value: NaN, shown: Number(m[2]) }; n.splice(i, 2, n[i] / n[i + 1]); o.splice(i, 1); }
    else i++;
  }
  let v = n[0];
  for (let i = 0; i < o.length; i++) v = o[i] === '+' ? v + n[i + 1] : v - n[i + 1];
  return { value: v, shown: Number(m[2]) };
}
const money = (c) => (c < 100 ? c + 'c' : '$' + Math.floor(c / 100) + (c % 100 ? '.' + String(c % 100).padStart(2, '0') : ''));
const digitsOf = (n) => String(n).split('').map(Number);

// the true value for a line, recomputed from `check`
function truth(L) {
  const c = L.check;
  switch (c.op) {
    case 'add': return String(c.a + c.b);
    case 'sub': return String(c.a - c.b);
    case 'double': return String(c.n * 2);
    case 'half': return String(c.n / 2);
    case 'after': return String(c.n + 1);
    case 'before': return String(c.n - 1);
    case 'mul': return String(c.a * c.b);
    case 'placeCount': { const d = digitsOf(c.n); return String(c.unit === 'tens' ? d[0] : d[1]); }
    case 'tenMore': return String(c.n + 10);
    case 'tenLess': return String(c.n - 10);
    case 'nextParity': { let v = c.n + 1; while (v % 2 !== (c.parity === 'odd' ? 1 : 0)) v++; return String(v); }
    case 'placeValue': { const d = digitsOf(c.n); return String(d[c.digitIndex] * 10 ** (d.length - 1 - c.digitIndex)); }
    case 'round': return String(Math.round(c.n / c.to) * c.to);
    case 'share': return String(c.n / c.d);
    case 'extreme': return String(c.which === 'biggest' ? Math.max(...c.nums) : Math.min(...c.nums));
    case 'coins': return money(c.count * c.coin);
    case 'timeFact': return String(TIME[c.fact][2]);
    case 'hundredMore': return String(c.n + 100);
    case 'hundredLess': return String(c.n - 100);
    case 'frac': return String(c.n / c.d);
    case 'missing': return String(c.kind === 'add' ? c.c - c.b : c.c + c.b);
    case 'estimate': return String(Math.round(c.a / 10) * 10 + Math.round(c.b / 10) * 10);
    case 'twoStep': return String(c.form === 'plus' ? c.a * c.b + c.c : c.a * c.b - c.c);
    case 'timeConvert': return String(c.m % 60);
    case 'timesTens': return String(c.a * c.b);
    default: return null;
  }
}
// numbers from `check` that the child must see in the displayed line
function seenNumbers(c) {
  switch (c.op) {
    case 'add': case 'sub': case 'mul': case 'timesTens': return [c.a, c.b];
    case 'double': case 'half': case 'after': case 'before': case 'placeCount': case 'tenMore': case 'tenLess': case 'nextParity': case 'placeValue': case 'round': case 'hundredMore': case 'hundredLess': return [c.n];
    case 'share': case 'frac': return [c.n, c.d];
    case 'extreme': return c.nums;
    case 'missing': return [c.b, c.c];
    case 'estimate': return [c.a, c.b];
    case 'twoStep': return [c.a, c.b, c.c];
    case 'timeConvert': return [c.m, c.h];
    default: return [];
  }
}
const shape = (s) => (/^\$|\d+c$/.test(s) ? 'money' : /^\d+$/.test(s) ? 'int' : 'other');

function checkLine(L, island, seed, pos) {
  const tag = `island ${island} seed ${seed} line ${pos} (${L.kind})`;
  const text = L.before + L.shown + L.after, fixedText = L.before + L.right + L.after;
  const t = truth(L);
  ok(t !== null, `${tag}: unknown check op ${L.check && L.check.op}`);
  ok(t === L.right, `${tag}: right "${L.right}" but recomputed "${t}" in "${fixedText}"`);
  ok(L.wrong ? L.shown !== L.right : L.shown === L.right, `${tag}: shown/right/wrong flag disagree`);
  ok(L.others.length === 2 && L.others[0] !== L.others[1] && !L.others.includes(L.right) && !L.others.includes(L.shown), `${tag}: others ${JSON.stringify(L.others)} not 2 distinct non-right non-shown values`);
  ok(L.others.every((o) => shape(o) === shape(L.right)) && shape(L.shown) === shape(L.right), `${tag}: others/shown differ in shape from right`);
  // plain equations: parse what the child sees and see whether it is true
  const eq = evalExpr(text);
  if (eq) ok((eq.value === eq.shown) === !L.wrong, `${tag}: displayed "${text}" is ${eq.value === eq.shown ? 'true' : 'false'} but wrong=${L.wrong}`);
  const eqFixed = evalExpr(fixedText);
  if (eqFixed) ok(eqFixed.value === eqFixed.shown, `${tag}: corrected "${fixedText}" is not true`);
  // per-kind reads of the displayed string
  const c = L.check;
  if (c.op === 'timeFact') { const [pre, suf] = TIME[c.fact]; ok(L.before === pre && L.after === suf, `${tag}: time fact wording`); }
  if (c.op === 'coins') {
    const m = /^(One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten) (\d+c|\$\d+) coins make (\S+)$/.exec(fixedText);
    ok(!!m && WORDS[m[1]] === c.count, `${tag}: coins text "${fixedText}"`);
    if (m) { const cents = m[2].endsWith('c') ? parseInt(m[2], 10) : parseInt(m[2].slice(1), 10) * 100; ok(cents === c.coin && [10, 20, 50, 100, 200].includes(cents), `${tag}: coin value`); ok(m[3] === money(WORDS[m[1]] * cents), `${tag}: coins total ${m[3]}`); }
  }
  if (c.op === 'missing') {
    const m = /^□ ([+−]) (\d+) = (\d+), so □ = (\d+)$/.exec(fixedText);
    ok(!!m, `${tag}: missing text "${fixedText}"`);
    if (m) { const [, op, b, cc, a] = m; ok(op === '+' ? Number(a) + Number(b) === Number(cc) : Number(a) - Number(b) === Number(cc), `${tag}: missing-number sentence is not true when corrected`); const sh = Number(L.shown); const works = op === '+' ? sh + Number(b) === Number(cc) : sh - Number(b) === Number(cc); ok(works === !L.wrong, `${tag}: missing-number sentence truth vs wrong flag`); }
  }
  if (c.op === 'estimate') {
    const exact = c.a + c.b, e = Number(L.right);
    ok(Math.abs(exact - e) <= 5, `${tag}: estimate ${e} not close to exact ${exact}`);
    const all = [L.shown, ...L.others].map(Number).filter((v) => v !== e);
    ok(all.every((v) => v >= exact * 1.5 || v <= exact / 1.5), `${tag}: an estimate option is not far off (exact ${exact}): ${all}`);
  }
  if (c.op === 'estimate') {
    // every wrong value must be indefensible under any sensible rounding: nearest 10 or nearest 100, of each addend or of the sum
    const near = (x, u) => Math.round(x / u) * u, exact = c.a + c.b;
    [c.a, c.b].forEach((x) => { ok(Math.abs(x - near(x, 10)) <= 3 && x % 10 !== 5 && Math.abs(x - 50) > 10, `${tag}: addend ${x} must be within 3 of a multiple of 10, not end in 5, not within 10 of 50`); });
    ok(L.before === `${c.a} + ${c.b} is about `, `${tag}: estimate wording "${L.before}"`);
    ok(Number(L.right) === near(c.a, 10) + near(c.b, 10) && near(exact, 10) === Number(L.right), `${tag}: right is the nearest-ten sum and agrees with rounding the total`);
    const sensible = new Set([Number(L.right), near(exact, 10), near(c.a, 100) + near(c.b, 100)]);
    for (let h = 0; h <= 400; h += 100) if (Math.abs(h - exact) <= 50) sensible.add(h);   // both ways of rounding a tie
    [L.shown, ...L.others].map(Number).filter((v) => v !== Number(L.right)).forEach((v) => {
      ok(v >= exact * 2 || v <= exact / 2, `${tag}: wrong estimate ${v} must be at least double or at most half of ${exact}`);
      ok(!sensible.has(v), `${tag}: wrong estimate ${v} is a sensible estimate of ${c.a} + ${c.b} (${[...sensible]})`);
    });
  }
  if (c.op === 'half' && c.n >= 30) ok(!/\b0\b/.test(L.hint) && !(L.hint.match(/\d+/g) || []).includes(String(c.n / 2)), `${tag}: half hint must split ${c.n} sensibly without the answer: "${L.hint}"`);
  if (c.op === 'timeConvert') {
    const m = /^(\d+) minutes is (\d+) (hour|hours) and (\d+) minutes$/.exec(text);
    ok(!!m, `${tag}: time text "${text}"`);
    if (m) { ok((m[3] === 'hour') === (m[2] === '1'), `${tag}: hour/hours`); ok((Number(m[2]) * 60 + Number(m[4]) === Number(m[1])) === !L.wrong, `${tag}: time sentence truth vs wrong flag`); }
  }
  if (c.op === 'round') { ok(c.n % c.to !== c.to / 2, `${tag}: rounding sits on the halfway point`); ok(L.before === `${c.n} rounded to the nearest ${c.to} is `, `${tag}: round wording`); }
  if (c.op === 'extreme') ok(new Set(c.nums).size === 3 && c.nums.every((n) => n >= 100), `${tag}: extreme numbers`);
  if (c.op === 'placeValue') ok(new Set(digitsOf(c.n)).size === digitsOf(c.n).length && L.before === `In ${c.n}, the ${digitsOf(c.n)[c.digitIndex]} is worth `, `${tag}: place value wording`);
  if (c.op === 'placeValue') {
    // options: the right value; the same digit at another place a number this long can have (that is Bolt's slip when he is wrong); the value of a different digit of the same number
    const dg = digitsOf(c.n), len = dg.length, dd = dg[c.digitIndex], cap = len === 3 ? 900 : 9000, pos = len - 1 - c.digitIndex;
    const same = Array.from({ length: len }, (_, q) => String(dd * 10 ** q)).filter((v) => v !== L.right);
    const diff = dg.map((x, j) => (j === c.digitIndex ? null : String(x * 10 ** (len - 1 - j)))).filter(Boolean);
    const all = [L.right, ...L.others];
    ok(new Set(all).size === 3 && !L.others.includes(L.shown) && (L.wrong ? L.shown !== L.right : true), `${tag}: place-value options ${all} must be three distinct values, none equal to the shown "${L.shown}"`);
    ok([L.shown, ...all].every((v) => Number(v) >= 1 && Number(v) <= cap), `${tag}: place-value values ${L.shown} ${all} must be at most ${cap} for a ${len}-digit number`);
    ok(L.others.filter((v) => same.includes(v)).length === 1 && L.others.filter((v) => diff.includes(v)).length === 1, `${tag}: others ${L.others} should be one same-digit value (${same}) and one different-digit value (${diff}) for the ${dd} (place ${pos})`);
    if (L.wrong) ok(same.includes(L.shown), `${tag}: Bolt's wrong value ${L.shown} should be the same digit in another place (${same})`);
  }
  if (c.op === 'placeCount') ok(/^[2-9]$/.test(L.right) && [L.shown, ...L.others].every((v) => /^[2-9]$/.test(v)), `${tag}: placeCount 1-tens slip`);
  if (c.op === 'nextParity') ok(L.before.includes(c.parity + ' number after ' + c.n), `${tag}: parity wording`);
  // numbers in `check` appear in what the child sees
  seenNumbers(c).forEach((n) => ok(new RegExp('(^|[^\\d])' + n + '([^\\d]|$)').test(text), `${tag}: ${n} missing from "${text}"`));
  // text hygiene
  const strings = [L.before, L.shown, L.after, L.right, L.why, L.hint, ...L.others];
  strings.forEach((s) => {
    ok(typeof s === 'string', `${tag}: non-string`);
    ok(!/undefined|NaN|null|Infinity/.test(s), `${tag}: bad token in "${s}"`);
  });
  [text, fixedText, L.why, L.hint].forEach((s) => {
    ok(!/ {2}/.test(s), `${tag}: doubled space in "${s}"`);
    ok(!/(?<![$\d])\b1 (hours|minutes|days|weeks|months|seconds|coins|tens|ones|twos|fives)\b/.test(s), `${tag}: singular slip "${s}"`);
    ok(!/\b(?!1\b)\d+ (hour|day|week|month|minute|second|coin|ten|one)\b/.test(s), `${tag}: plural slip "${s}"`);
    ok(!/-\d|^−|−\s*−|\s−\d+\s*=\s*−/.test(s.replace(/ − /g, ' ')), `${tag}: negative number in "${s}"`);
  });
  ok(L.why.trim().length > 0 && L.why.includes(L.right), `${tag}: why "${L.why}" must contain "${L.right}"`);
  ok(L.hint.trim().length > 0, `${tag}: empty hint`);
  // ranges: every number the child can see (shown, right, others) is within the island's limit and not negative
  [L.shown, L.right, ...L.others].forEach((s) => { const m = /\d+/g; let x; while ((x = m.exec(s))) ok(Number(x[0]) <= MAX[island] * 10, `${tag}: ${s} out of range`); });
  [text, fixedText].forEach((s) => (s.match(/\d+/g) || []).forEach((x) => ok(Number(x) <= MAX[island], `${tag}: ${x} above island limit ${MAX[island]} in "${s}"`)));
  [L.shown, L.right, ...L.others].forEach((s) => ok(!/^[−-]/.test(s), `${tag}: negative value ${s}`));
}

const perPosition = [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]];
const distinct = [new Set(), new Set(), new Set()];
const kindsSeen = [new Set(), new Set(), new Set()];
let rounds = 0;

for (let island = 0; island < 3; island++) {
  const def = SQ.rounds.whoops[island];
  ok(def && typeof def.make === 'function' && def.id && def.title, `island ${island}: round definition`);
  for (let seed = 1; seed <= 300; seed++) {
    const a = plain(def.make(SQ.maths.rngFor(seed, def.id)));
    const b = plain(def.make(SQ.maths.rngFor(seed, def.id)));
    ok(JSON.stringify(a) === JSON.stringify(b), `island ${island} seed ${seed}: same seed gives a different round`);
    rounds++;
    ok(typeof a.intro === 'string' && a.intro.includes('3 whoopsies') && !/undefined|NaN/.test(a.intro), `island ${island} seed ${seed}: intro`);
    ok(a.lines.length === 6, `island ${island} seed ${seed}: 6 lines`);
    const kinds = a.lines.map((l) => l.kind);
    ok(new Set(kinds).size === 6 && kinds.every((k) => POOLS[island].includes(k)), `island ${island} seed ${seed}: 6 different kinds from the pool: ${kinds}`);
    ok(a.lines.filter((l) => l.wrong).length === 3, `island ${island} seed ${seed}: exactly 3 wrong lines`);
    const texts = a.lines.map((l) => l.before + l.shown + l.after);
    ok(new Set(texts).size === 6, `island ${island} seed ${seed}: duplicate line text`);
    a.lines.forEach((l, i) => { if (l.wrong) perPosition[island][i]++; kindsSeen[island].add(l.kind); checkLine(l, island, seed, i); });
    distinct[island].add(JSON.stringify(a.lines.map((l) => [l.before, l.shown, l.after])));
  }
  ok(POOLS[island].length >= 10, `island ${island}: pool has 10+ kinds`);
  ok(POOLS[island].every((k) => kindsSeen[island].has(k)), `island ${island}: every kind appears in 300 seeds (missing ${POOLS[island].filter((k) => !kindsSeen[island].has(k))})`);
  ok(distinct[island].size >= 20, `island ${island}: ${distinct[island].size} distinct rounds`);
  ok(perPosition[island].every((n) => n >= 60), `island ${island}: each position is wrong at least 20% of the time (${perPosition[island]})`);
}

bad.forEach((m) => console.log(m));
console.log(`checked ${rounds} rounds; kinds seen per island: ${kindsSeen.map((s) => s.size)}; distinct rounds: ${distinct.map((s) => s.size)}; wrong-position counts: ${perPosition.map((p) => '[' + p + ']').join(' ')}`);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
