// Number Quest Treasure Trail (pages) answers test. Run: node tests/pages-answers.test.mjs
// Plain Node: loads js/maths.js and js/games/pages.js in a vm context with a stub window, generates seeds 1..300 on every island
// and checks every page with an evaluator written here (it works only from `check` and what the child is shown).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(path.resolve(here, '..', f), 'utf8');
const win = { SQ: { rounds: { pages: [] }, registerGame() {}, ui: { el() { return {}; }, scroller(n) { return n; }, readButton() { return {}; } } } };
const ctx = vm.createContext({ window: win, Math, Number, String, Object, Array, JSON, isFinite, parseInt, parseFloat, document: {} });
vm.runInContext(read('js/maths.js'), ctx, { filename: 'maths.js' });
vm.runInContext(read('js/games/pages.js'), ctx, { filename: 'pages.js' });
const SQ = win.SQ;

let failures = 0, checks = 0;
const bad = [];
const ok = (cond, msg) => { checks++; if (!cond) { failures++; if (bad.length < 40) bad.push(msg); } };
const plainJSON = (v) => JSON.parse(JSON.stringify(v)); // vm objects have another realm's prototypes

/* ---------- independent helpers ---------- */
const MINUS = '\u2212', TIMES = '\u00D7', DIV = '\u00F7', BOX = '\u25A1';
const pad2 = (n) => String(n).padStart(2, '0');
const POOLS = [
  ['ADD', 'TAKE AWAY', 'TIMES', 'TIME', 'PATTERN'],
  ['ADD', 'TAKE AWAY', 'TIMES', 'SHARE', 'TIME', 'MONEY'],
  ['MISSING NUMBER', 'TIMES', 'TIME', 'MONEY', 'PATTERN']
];
const gen = (isl, seed) => plainJSON(SQ.rounds.pages[isl].make(SQ.maths.rngFor(seed, SQ.rounds.pages[isl].id)));

// money, written out again here: 85 -> "85c", 150 -> "$1.50", 200 -> "$2"
const moneyStr = (c) => (c < 100 ? c + 'c' : '$' + Math.floor(c / 100) + (c % 100 ? '.' + pad2(c % 100) : ''));
function parseMoney(s) {
  let m = /^(\d+)c$/.exec(s); if (m) return Number(m[1]);
  m = /^\$(\d+)(?:\.(\d\d))?$/.exec(s); if (m) return Number(m[1]) * 100 + (m[2] ? Number(m[2]) : 0);
  return null;
}
// times of day as minutes past 12 on a 12 hour clock (12:00 = 0)
function parseDigital(s) {
  const m = /^(\d{1,2}):(\d\d)$/.exec(s); if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]); if (h < 1 || h > 12 || mi > 59) return null;
  return (h % 12) * 60 + mi;
}
function parseWords(s) {
  let m = /^(\d{1,2}) o'clock$/.exec(s); if (m) return (Number(m[1]) % 12) * 60;
  m = /^quarter past (\d{1,2})$/.exec(s); if (m) return (Number(m[1]) % 12) * 60 + 15;
  m = /^half past (\d{1,2})$/.exec(s); if (m) return (Number(m[1]) % 12) * 60 + 30;
  return null;
}
const mod = (t) => ((t % 720) + 720) % 720;
const digitalStr = (t) => (Math.floor(mod(t) / 60) || 12) + ':' + pad2(mod(t) % 60);
const wordsStr = (t) => { t = mod(t); const h = Math.floor(t / 60) || 12, m = t % 60; return m === 0 ? h + " o'clock" : m === 15 ? 'quarter past ' + h : 'half past ' + h; };

// the answer, worked out from `check` only: returns { value, str, parse }
function solve(p, isl) {
  const c = p.check;
  switch (c.op) {
    case 'add': return { value: c.a + c.b, str: String(c.a + c.b), parse: parseIntStrict };
    case 'sub': return { value: c.a - c.b, str: String(c.a - c.b), parse: parseIntStrict };
    case 'times': return { value: c.a * c.b, str: String(c.a * c.b), parse: parseIntStrict };
    case 'share': return { value: c.total / c.groups, str: String(c.total / c.groups), parse: parseIntStrict };
    case 'clock': {
      const t = (c.h % 12) * 60 + c.m;
      return isl === 0 ? { value: t, str: wordsStr(t), parse: parseWords } : { value: t, str: digitalStr(t), parse: parseDigital };
    }
    case 'elapsed': { const t = parseDigital(c.start) + c.mins; return { value: mod(t), str: digitalStr(t), parse: parseDigital }; }
    case 'coins': { const t = c.coins.reduce((a, b) => a + b, 0); return { value: t, str: moneyStr(t), parse: parseMoney }; }
    case 'change': return { value: c.paid - c.cost, str: moneyStr(c.paid - c.cost), parse: parseMoney };
    case 'pattern': {
      const gap = c.tiles.indexOf(null), r = c.rule;
      const next = (v) => (r.type === 'add' ? v + r.step : v * r.step), prev = (v) => (r.type === 'add' ? v - r.step : v / r.step);
      const v = gap > 0 ? next(c.tiles[gap - 1]) : prev(c.tiles[gap + 1]);
      return { value: v, str: String(v), parse: parseIntStrict };
    }
    case 'missing': return solveMissing(c.form);
  }
  throw new Error('unknown op ' + c.op);
}
function parseIntStrict(s) { return /^\d+$/.test(s) ? Number(s) : null; }
function solveMissing(form) {
  // forms: "□ + a = b", "b − □ = c", "□ − a = c", "□ × k = p"; solved by trying every whole number, evaluating the form itself
  const [lhs, rhs] = form.split(' = ');
  const target = Number(rhs);
  const evalWith = (x) => {
    const t = lhs.split(' ').map((s) => (s === BOX ? x : s));
    const a = Number(t[0]), b = Number(t[2]), op = t[1];
    return op === '+' ? a + b : op === MINUS ? a - b : op === TIMES ? a * b : NaN;
  };
  const hits = [];
  for (let x = 0; x <= 200; x++) if (evalWith(x) === target) hits.push(x);
  return { value: hits[0], str: String(hits[0]), parse: parseIntStrict, unique: hits.length === 1 };
}

// every number in the page that the child can see
const numbersIn = (s) => (s.match(/\d+/g) || []).map(Number);
function visibleText(p) { return p.text + ' ' + p.q + ' ' + JSON.stringify(p.model); }
const hasNum = (hay, n) => numbersIn(hay).indexOf(n) >= 0;

/* ---------- per page invariants ---------- */
function checkPage(p, isl, tag) {
  const solved = solve(p, isl);
  ok(p.options.length === 3 && p.options.every((o) => typeof o === 'string'), tag + ' three string options');
  ok(Number.isInteger(p.answer) && p.answer >= 0 && p.answer < 3, tag + ' answer index');
  ok(p.options[p.answer] === solved.str, `${tag} answer option "${p.options[p.answer]}" equals recomputed "${solved.str}" (${JSON.stringify(p.check)})`);
  ok(solved.unique !== false, tag + ' missing-number form has exactly one whole-number solution');
  // the other two: parse under the same format, so they are different values (no equivalent formatting is also right)
  const vals = p.options.map((o) => solved.parse(o));
  ok(vals.every((v) => v !== null && v !== undefined), `${tag} every option parses in the island's format: ${p.options.join(' | ')}`);
  ok(new Set(p.options).size === 3 && new Set(vals).size === 3, `${tag} options are three different values: ${p.options.join(' | ')}`);
  vals.forEach((v, i) => { if (i !== p.answer) ok(v !== solved.value, `${tag} wrong option ${p.options[i]} is not also correct`); });
  // never negative, no odd characters in an option
  ok(vals.every((v) => v >= 0), tag + ' no negative option');
  ok(p.options.every((o) => !/undefined|NaN|\s\s|-/.test(o)), tag + ' option text clean');
  // the question the child sees is the question that was checked
  const vis = visibleText(p), c = p.check;
  if (c.op === 'add' || c.op === 'sub') {
    ok(p.q === c.a + (c.op === 'add' ? ' + ' : ' ' + MINUS + ' ') + c.b + ' = ?', `${tag} question shows the checked sum`);
    ok(hasNum(p.text, c.a) && hasNum(p.text, c.b), `${tag} story mentions a and b`);
  } else if (c.op === 'times') {
    ok(p.q === c.a + ' ' + TIMES + ' ' + c.b + ' = ?', tag + ' question shows the checked times fact');
    ok(p.model.type === 'array' && p.model.rows === c.a && p.model.cols === c.b, tag + ' array model is rows x cols of the check');
    ok(hasNum(p.text, c.a) && hasNum(p.text, c.b), tag + ' story mentions rows and columns');
    // rows are what the picture draws, so text, hint and explanation all say "rows", never trays or lines
    [p.text, p.hint, p.explain].forEach((s) => ok(!/\btrays?\b/i.test(s), `${tag} times words say rows, not trays: ${s}`));
    ok(/\brows\b/.test(p.text) && /\brow\b/.test(p.hint) && /\brows\b/.test(p.explain), `${tag} text, hint and explanation all name the rows`);
  } else if (c.op === 'share') {
    ok(p.q === c.total + ' ' + DIV + ' ' + c.groups + ' = ?', tag + ' question shows the checked share');
    ok(c.total % c.groups === 0 && [2, 3, 4, 5, 10].indexOf(c.groups) >= 0, tag + ' share has no remainder, divisor 2/3/4/5/10');
    ok(p.model.type === 'groups' && p.model.groups === c.groups && p.model.groups * p.model.per === c.total, tag + ' groups model matches');
    ok(hasNum(p.text, c.total) && hasNum(p.text, c.groups), tag + ' story mentions total and groups');
    // one noun for one share (bag, pirate, sailor, friend) in the text, hint and explanation
    const um = /equal (bag)s\./.exec(p.text) || /between \d+ (\w+)s\./.exec(p.text);
    ok(!!um && p.hint.indexOf('one ' + um[1] + ' ') >= 0 && p.explain.indexOf('Each ' + um[1] + ' gets') >= 0, `${tag} share words use one noun: ${p.text} | ${p.hint} | ${p.explain}`);
  } else if (c.op === 'clock') {
    ok(p.model.type === 'clock' && p.model.h === c.h && p.model.m === c.m, tag + ' clock model matches the check');
    ok(c.h >= 1 && c.h <= 12 && c.m >= 0 && c.m <= 59, tag + ' valid clock time');
    ok(p.q === 'What time is it?', tag + ' clock question');
    // the hour hand is drawn part of the way to the next hour, so words must never say it is "near" an hour or name a different hour than the time shows
    const nextH = (c.h % 12) + 1;
    [p.hint, p.explain].forEach((s) => {
      ok(!/\bnear\b/i.test(s), `${tag} clock words never say "near": ${s}`);
      ok(!/which is 0 minutes/.test(s), `${tag} o'clock is never "0 minutes": ${s}`);
      const hours = [...s.matchAll(/hour is (\d+)/g)].map((m) => Number(m[1]));
      ok(hours.every((x) => x === c.h), `${tag} clock words name the right hour ${c.h}: ${s}`);
      const pt = [...s.matchAll(/short hand points to (\d+)/gi)].map((m) => Number(m[1]));
      ok(pt.every((x) => x === c.h && c.m === 0), `${tag} short hand "points to" only on the hour, at ${c.h}: ${s}`);
      const bt = [...s.matchAll(/between (\d+) and (\d+)/gi)].map((m) => [Number(m[1]), Number(m[2])]);
      ok(bt.every(([a, b]) => a === c.h && b === nextH && c.m > 0), `${tag} short hand sits between ${c.h} and ${nextH}: ${s}`);
      const mins = [...s.matchAll(/(\d+) min/g)].map((m) => Number(m[1]));
      ok(mins.every((x) => x === c.m), `${tag} minutes in the words are ${c.m}: ${s}`);
      ok(c.m !== 0 || /straight up to 12/.test(s), `${tag} on the hour the long hand points straight up to 12: ${s}`);
    });
  } else if (c.op === 'elapsed') {
    ok(p.text.indexOf(c.start) >= 0 && hasNum(p.text, c.mins), tag + ' story mentions the start time and minutes');
    ok(parseDigital(c.start) !== null && c.mins > 0, tag + ' valid start time');
    ok(p.model.type === 'numberline' && p.model.points[0] === c.start && p.model.points[p.model.points.length - 1] === '?', tag + ' time line starts at the start and ends in ?');
    // the hops add up to the trip
    let t = parseDigital(c.start), total = 0;
    p.model.hops.forEach((h, i) => { const m = /^\+(\d+) (min|hour)$/.exec(h); const d = m ? (m[2] === 'hour' ? 60 * Number(m[1]) : Number(m[1])) : NaN; total += d; t += d; const lab = p.model.points[i + 1]; if (lab !== '?') ok(parseDigital(lab) === mod(t), `${tag} time line label ${lab} matches its hops`); });
    ok(total === c.mins, `${tag} time line hops add up to the trip (${total} vs ${c.mins})`);
  } else if (c.op === 'coins') {
    ok(p.model.type === 'coins' && JSON.stringify(p.model.coins) === JSON.stringify(c.coins), tag + ' coins model matches the check');
    ok(c.coins.length >= 3 && c.coins.length <= 5 && c.coins.every((x) => [5, 10, 20, 50, 100, 200].indexOf(x) >= 0), tag + ' 3 to 5 coins, only real denominations');
  } else if (c.op === 'change') {
    ok(c.paid === 500 || c.paid === 1000, tag + ' pays with $5 or $10');
    ok(c.cost > 0 && c.cost < c.paid && c.cost % 5 === 0, tag + ' cost valid');
    ok(p.text.indexOf(moneyStr(c.cost)) >= 0 && p.text.indexOf(moneyStr(c.paid)) >= 0, tag + ' story shows cost and paid in dollars and cents');
    ok(p.model.points[0] === moneyStr(c.cost) && p.model.points[p.model.points.length - 1] === moneyStr(c.paid), tag + ' count-up line runs from the cost to the note');
    ok(p.model.points.slice(1).indexOf(solved.str) < 0 && p.model.hops.every((h) => h === '?'), tag + ' count-up line does not print the change');
  } else if (c.op === 'missing') {
    ok(p.q.indexOf(c.form) >= 0, tag + ' question contains the form');
    ok(c.form.indexOf(BOX) >= 0, tag + ' form has a box');
  } else if (c.op === 'pattern') {
    ok(JSON.stringify(p.model.tiles) === JSON.stringify(c.tiles) && c.tiles.filter((t) => t === null).length === 1, tag + ' pattern model matches, one blank');
    const known = c.tiles.filter((t) => t !== null);
    const idx = c.tiles.map((t, i) => (t === null ? -1 : i)).filter((i) => i >= 0);
    let consistent = true;
    for (let i = 0; i + 1 < idx.length; i++) if (idx[i + 1] === idx[i] + 1) { const a = c.tiles[idx[i]], b = c.tiles[idx[i + 1]]; if ((c.rule.type === 'add' ? a + c.rule.step : a * c.rule.step) !== b) consistent = false; }
    ok(consistent && known.length === 5, tag + ' known tiles follow the rule');
  }
  // numberline labels never print the answer on the landing point
  if (p.model.type === 'numberline' && c.op !== 'missing' && c.op !== 'change') ok(p.model.points[p.model.points.length - 1] === '?', tag + ' landing point is ?');
  if (p.model.type === 'numberline' && (c.op === 'add' || c.op === 'sub')) {
    // hops chain: start +/- hops equals the labelled points and the total hop size equals b
    let v = c.a, sumHops = 0;
    p.model.hops.forEach((h, i) => { const m = new RegExp('^([+' + MINUS + '])(\\d+)$').exec(h); ok(!!m, tag + ' hop label ' + h); const d = Number(m[2]); sumHops += d; v += m[1] === '+' ? d : -d; const lab = p.model.points[i + 1]; if (lab !== '?') ok(Number(lab) === v, tag + ' line label ' + lab + ' matches its hops'); });
    ok(sumHops === c.b && v === solved.value, tag + ' hops add up to b and land on the answer');
    ok(p.model.dir === (c.op === 'add' ? 'up' : 'down'), tag + ' line direction');
    ok((c.op === 'add' ? p.model.hops.every((h) => h[0] === '+') : p.model.hops.every((h) => h[0] === MINUS)), tag + ' hop signs');
  }
  // the page words
  const sentences = p.text.split(/(?<=[.!?])\s+/).filter(Boolean);
  ok(sentences.length >= 1 && sentences.length <= 2, tag + ' one or two sentences: ' + p.text);
  sentences.forEach((s) => ok(s.split(/\s+/).length <= 14, `${tag} sentence of 14 words or fewer: ${s}`));
  [p.text, p.q, p.explain, p.hint, ...p.options].forEach((s) => {
    ok(!/undefined|NaN|null|\[object|\s\s/.test(s) && s === s.trim(), `${tag} no undefined/NaN/double spaces: "${s}"`);
    ok(!/\b1 [a-z]+s\b/i.test(s), `${tag} singular needed after 1: "${s}"`);
    // after 2 or more a counted noun must be plural (ends in s) unless it is one of these little words
    const re = /(?<![$:.\d])\b([2-9]|\d\d+) ([a-z']+)/gi; let m;
    while ((m = re.exec(s))) {
      ok(/s$/.test(m[2]) || ['more', 'are', 'away', 'min', "o'clock", 'equal', 'times', 'take', 'to', 'from', 'on', 'at', 'back', 'make', 'and', 'is', 'so', 'equals', 'plus', 'minutes', 'dog', 'moon', 'robot', 'space', 'fish', 'up'].indexOf(m[2]) >= 0, `${tag} plural slip "${m[0]}" in "${s}"`);
    }
  });
  ok(p.hint.length > 0 && p.hint.length <= 80, `${tag} hint is short (${p.hint.length}): ${p.hint}`);
  const leak = /^\d+$/.test(solved.str) ? new RegExp('(^|[^\\d.:$])' + solved.str + '(?!\\d|s\\b)').test(p.hint) : p.hint.indexOf(solved.str) >= 0;
  ok(!leak || hasNum(p.q + ' ' + p.text, solved.value) || (c.op === 'change' && c.paid - c.cost === c.cost), `${tag} hint does not give the answer away: ${p.hint}`);
  ok(p.explain.indexOf(solved.str) >= 0 || c.op === 'clock', `${tag} explanation states the answer`);
}

/* ---------- island ranges ---------- */
function checkRanges(p, isl, tag) {
  const c = p.check;
  if (isl === 0) {
    if (c.op === 'add') ok(c.a >= 10 && c.a + c.b <= 100 && ((c.b % 10 === 0 && c.b >= 10 && c.b <= 50) || (c.b >= 2 && c.b <= 9)), `${tag} island 0 add within 100: ${c.a}+${c.b}`);
    if (c.op === 'sub') ok(c.a <= 100 && c.a - c.b >= 10 && ((c.b % 10 === 0 && c.b >= 10 && c.b <= 50) || (c.b >= 2 && c.b <= 9)), `${tag} island 0 sub within 100: ${c.a}-${c.b}`);
    if (c.op === 'times') { const t = [2, 5, 10].filter((x) => c.a === x || c.b === x); ok(t.length > 0 && c.a <= 10 && c.b <= 10, `${tag} island 0 times 2/5/10: ${c.a}x${c.b}`); }
    if (c.op === 'clock') ok([0, 15, 30].indexOf(c.m) >= 0 && /^(\d+ o'clock|quarter past \d+|half past \d+)$/.test(p.options[p.answer]), `${tag} island 0 clock is o'clock/half/quarter past`);
    if (c.op === 'pattern') { const st = Math.abs(c.rule.step); ok(c.rule.type === 'add' && [2, 5, 10].indexOf(st) >= 0, `${tag} island 0 pattern by 2/5/10`); }
  } else if (isl === 1) {
    if (c.op === 'add') ok(c.a >= 100 && c.a + c.b <= 999 && c.b >= 11, `${tag} island 1 add 3-digit: ${c.a}+${c.b}`);
    if (c.op === 'sub') ok(c.a >= 100 && c.a <= 999 && c.a - c.b >= 100 && c.b >= 11, `${tag} island 1 sub 3-digit: ${c.a}-${c.b}`);
    if (c.op === 'times') { ok(([3, 4].indexOf(c.a) >= 0 || [3, 4].indexOf(c.b) >= 0) && c.a <= 10 && c.b <= 10, `${tag} island 1 times 3/4: ${c.a}x${c.b}`); }
    if (c.op === 'clock') ok(c.m % 5 === 0 && /^\d+:\d\d$/.test(p.options[p.answer]), `${tag} island 1 clock to the nearest 5 minutes, digital options`);
    if (c.op === 'coins') ok(c.coins.reduce((a, b) => a + b, 0) <= 450, `${tag} island 1 coin total is modest`);
  } else {
    if (c.op === 'times') ok(([6, 8].indexOf(c.a) >= 0 || [6, 8].indexOf(c.b) >= 0) && c.a <= 10 && c.b <= 10, `${tag} island 2 times 6/8: ${c.a}x${c.b}`);
    if (c.op === 'pattern') ok((c.rule.type === 'add' && (c.rule.step === -7 || c.rule.step === 25)) || (c.rule.type === 'mul' && c.rule.step === 2), `${tag} island 2 pattern down 7 / up 25 / doubling`);
    if (c.op === 'missing') ok(/^(□ \+ \d+ = \d+|\d+ − □ = \d+|□ − \d+ = \d+|□ × \d+ = \d+)$/.test(c.form), `${tag} island 2 missing number form: ${c.form}`);
    if (c.op === 'elapsed') ok(c.mins >= 5 && c.mins <= 90, `${tag} island 2 elapsed trip length`);
  }
}

/* ---------- run ---------- */
for (let isl = 0; isl < 3; isl++) {
  const seen = new Set();
  const kindCounts = {};
  for (let seed = 1; seed <= 300; seed++) {
    const r = gen(isl, seed), tag = `[isl ${isl} seed ${seed}]`;
    ok(Array.isArray(r.pages) && r.pages.length === 4, tag + ' exactly 4 pages');
    const kinds = r.pages.map((p) => p.kind);
    ok(new Set(kinds).size === 4, `${tag} four different kinds: ${kinds.join(',')}`);
    ok(kinds.every((k) => POOLS[isl].indexOf(k) >= 0), `${tag} kinds belong to the island pool: ${kinds.join(',')}`);
    kinds.forEach((k) => { kindCounts[k] = (kindCounts[k] || 0) + 1; });
    r.pages.forEach((p, i) => {
      const t = tag + ' p' + i + ' ' + p.kind;
      checkPage(p, isl, t);
      checkRanges(p, isl, t);
      ok(['numberline', 'array', 'groups', 'clock', 'coins', 'pattern'].indexOf(p.model.type) >= 0, t + ' known model type');
    });
    // the same seed gives the identical round
    ok(JSON.stringify(gen(isl, seed)) === JSON.stringify(r), tag + ' same seed, same round');
    seen.add(JSON.stringify(r));
  }
  ok(seen.size >= 20, `island ${isl}: at least 20 distinct rounds over 300 seeds (got ${seen.size})`);
  POOLS[isl].forEach((k) => ok((kindCounts[k] || 0) >= 30, `island ${isl}: kind ${k} appears often enough (${kindCounts[k] || 0})`));
  console.log(`island ${isl}: ${seen.size} distinct rounds; kinds ${JSON.stringify(kindCounts)}`);
}

bad.forEach((m) => console.log('FAIL ' + m));
console.log(`${checks} checks, ${failures} failed`);
console.log(failures ? 'FAILED' : 'ALL PASSED');
process.exit(failures ? 1 : 0);
