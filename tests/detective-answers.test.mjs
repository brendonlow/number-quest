// Number Detective answers test. Run: node tests/detective-answers.test.mjs
// Plain Node: loads js/maths.js and js/games/detective.js in a vm context with a stub window, generates seeds 1..300 per island and
// checks every round with an INDEPENDENT evaluator (written here, from the strings the child is shown).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(path.resolve(here, p), 'utf8');
const win = { SQ: { rounds: { detective: [] }, registerGame() {} } };
const ctx = vm.createContext({ window: win, Math, Number, String, Object, Array, isFinite, Error, JSON });
vm.runInContext(read('../js/maths.js'), ctx, { filename: 'maths.js' });
vm.runInContext(read('../js/games/detective.js'), ctx, { filename: 'detective.js' });
const SQ = win.SQ;

let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.log('FAIL ' + msg); } return cond; };
const pass = (msg) => console.log('PASS ' + msg);
const plain = (x) => JSON.parse(JSON.stringify(x));

// Independent evaluator. Two shapes are shown to a child:
//   one line   "24 − 9 = 15"                         (× and ÷ before + and − when both appear, but see noMixedOrder below)
//   two steps  "3 × 5 = 15, then 65 − 15 = 50"       (each step a true equation; step two uses step one's result)
// parse() returns { nums, ops, right, style, steps } where nums/ops are the whole sum re-assembled (step one substituted into step two).
const ONE = /^(\d+(?: [−+×÷] \d+)+) = (\d+)$/;
const STEP = /^(\d+) ([−+×÷]) (\d+) = (\d+)$/;
function parseLine(s) {
  const m = ONE.exec(s);
  if (!m) return null;
  const t = m[1].split(' ');
  return { nums: t.filter((_, i) => i % 2 === 0).map(Number), ops: t.filter((_, i) => i % 2 === 1), right: Number(m[2]) };
}
function parse(s) {
  const parts = s.split(', then ');
  if (parts.length === 1) { const p = parseLine(s); return p && { ...p, style: 'one', steps: [p] }; }
  if (parts.length !== 2) return null;
  const a = STEP.exec(parts[0]), b = STEP.exec(parts[1]);
  if (!a || !b) return null;
  const s1 = { nums: [+a[1], +a[3]], ops: [a[2]], right: +a[4] };
  const s2 = { nums: [+b[1], +b[3]], ops: [b[2]], right: +b[4] };
  const X = s1.right;
  // step two must use step one's result, as the left or the right operand; rebuild the whole sum from whichever fits
  const cands = [];
  if (s2.nums[0] === X) cands.push({ nums: [...s1.nums, s2.nums[1]], ops: [s1.ops[0], s2.ops[0]] });
  if (s2.nums[1] === X) cands.push({ nums: [s2.nums[0], ...s1.nums], ops: [s2.ops[0], s1.ops[0]] });
  const whole = cands.find((c) => calc(c.nums, c.ops) === s2.right);
  if (!whole) return null;
  return { ...whole, right: s2.right, style: 'two', steps: [s1, s2] };
}
function calc(nums, ops) {
  const n = nums.slice(), o = ops.slice();
  for (let i = 0; i < o.length;) {
    if (o[i] === '×') { n.splice(i, 2, n[i] * n[i + 1]); o.splice(i, 1); }
    else if (o[i] === '÷') { if (n[i] % n[i + 1] !== 0) return NaN; n.splice(i, 2, n[i] / n[i + 1]); o.splice(i, 1); }
    else i++;
  }
  let r = n[0];
  for (let i = 0; i < o.length; i++) r = o[i] === '+' ? r + n[i + 1] : r - n[i + 1];
  return r;
}
const isMixedOps = (ops) => ops.some((o) => o === '×' || o === '÷') && ops.some((o) => o === '+' || o === '−');
// every equation printed anywhere in a text: a + or − must never come before a × or ÷ inside ONE equation (Year 3 read left to right)
const EQS = /\d+(?: [−+×÷] \d+)+ = \d+/g;
function badOrder(t) {
  return (t.match(EQS) || []).filter((e) => {
    const ops = e.split(' = ')[0].split(' ').filter((_, i) => i % 2 === 1);
    const firstAdd = ops.findIndex((o) => o === '+' || o === '−');
    return firstAdd >= 0 && ops.slice(firstAdd + 1).some((o) => o === '×' || o === '÷');
  });
}
const digitsIn = (s) => (s.match(/\d+/g) || []).map(Number);
const words = (s) => s.trim().split(/\s+/).length;
const allText = (r) => [r.title, r.solved, ...r.sentences, ...r.questions.flatMap((q) => [q.q, q.explain, q.hintClue, q.hintSum, ...q.options, ...q.whyNot])];

// sentence pairs [a, b]: a question that needs sentence a must also need sentence b (the one that changes or limits it)
const DEPS = {
  dogToys: [[3, 4], [4, 3]],
  rocketSnacks: [[1, 2], [1, 3]],
  moonRocks: [[3, 4], [3, 5], [4, 3], [4, 5], [5, 3], [5, 4]]
};
const lim = [
  // island 0: within 50, add and take away only
  (p, v) => v.every((x) => x <= 50) && p.ops.every((o) => o === '+' || o === '−') && p.ops.length === 1,
  // island 1: tables 2,3,4,5,10 for × and ÷, sums within 200
  (p, v, keyed) => v.every((x) => x <= 200) && p.ops.length === 1 && (!keyed || !p.ops.some((o) => o === '×' || o === '÷') || (p.ops[0] === '×' ? p.nums.every((x) => [2, 3, 4, 5, 10].includes(x)) : [2, 3, 4, 5, 10].includes(p.nums[1]) && [2, 3, 4, 5, 10].includes(p.right))),
  // island 2: two operations
  (p, v, keyed) => v.every((x) => x <= 200) && p.ops.length === 2 && (!keyed || !(p.ops[0] === '+' && (p.ops[1] === '×' || p.ops[1] === '÷')))
];

for (let island = 0; island < 3; island++) {
  const def = SQ.rounds.detective[island];
  ok(def && typeof def.make === 'function' && def.id === 'detective-' + island, `island ${island}: round definition registered`);
  const seen = new Set(), templates = new Set();
  let n = 0, bad = 0;
  for (let seed = 1; seed <= 300; seed++) {
    let r, again;
    try {
      r = plain(def.make(SQ.maths.rngFor(seed, def.id)));
      again = plain(def.make(SQ.maths.rngFor(seed, def.id)));
    } catch (e) { ok(false, `island ${island} seed ${seed}: make threw ${e.message}`); bad++; continue; }
    const tag = `island ${island} seed ${seed}`;
    const before = failures;
    ok(JSON.stringify(r) === JSON.stringify(again), tag + ': same seed gives the identical round');
    seen.add(JSON.stringify(r)); templates.add(r.template);
    ok(r.sentences.length >= 5 && r.sentences.length <= 6, tag + ': 5-6 sentences');
    ok(r.sentences.every((s) => words(s) <= 14), tag + ': sentences have 14 words or fewer');
    ok(r.questions.length === 3, tag + ': exactly 3 questions');
    const storyNums = r.sentences.flatMap(digitsIn);
    ok(new Set(storyNums).size === storyNums.length, tag + ': every story number is different');
    for (const q of r.questions) {
      const qt = `${tag} "${q.q}"`;
      ok(q.need.length >= 1 && q.need.length <= 3 && new Set(q.need).size === q.need.length && q.need.every((i) => Number.isInteger(i) && i >= 0 && i < r.sentences.length), qt + ': need has 1-3 valid distinct indices');
      ok(q.options.length === 3 && new Set(q.options).size === 3, qt + ': three distinct options');
      ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 3, qt + ': answer index valid');
      ok(q.whyNot.length === 3 && q.whyNot.every((w, i) => (i === q.answer ? w === '' : w.length > 0)), qt + ': a whyNot for each wrong option');
      ok(q.explain && q.hintClue && q.hintSum, qt + ': explain and hints present');
      const parsed = q.options.map(parse);
      if (!ok(parsed.every(Boolean), qt + ': every option parses (' + q.options.join(' | ') + ')')) continue;
      const vals = parsed.map((p) => p.right);
      ok(parsed.every((p) => p.steps.every((st) => Number.isInteger(calc(st.nums, st.ops)) && calc(st.nums, st.ops) === st.right && st.right >= 0 && st.nums.every((x) => Number.isInteger(x) && x >= 0))), qt + ': every step of every option is a TRUE equation with whole, non-negative numbers (' + q.options.join(' | ') + ')');
      ok(parsed.every((p) => calc(p.nums, p.ops) === p.right), qt + ': the whole sum of every option equals its final answer (' + q.options.join(' | ') + ')');
      // one style per question; any option mixing × or ÷ with + or − means all three are written as two steps
      ok(new Set(parsed.map((p) => p.style)).size === 1, qt + ': all three options use the same style (' + q.options.join(' | ') + ')');
      ok(!parsed.some((p) => isMixedOps(p.ops)) || parsed.every((p) => p.style === 'two'), qt + ': a question with a mixed × or ÷ with + or − option shows all three as two steps (' + q.options.join(' | ') + ')');
      ok(parsed.every((p) => p.style === 'one' || (p.steps[0].ops.length === 1 && p.steps[1].ops.length === 1)), qt + ': two-step options have exactly one operation per step');
      ok(new Set(vals).size === 3, qt + ': the three options have different answers');
      ok(new Set(parsed.map((p) => p.nums.join(',') + p.ops.join(''))).size === 3, qt + ': the three options mean different things');
      const keyed = parsed[q.answer];
      const needNums = q.need.flatMap((i) => digitsIn(r.sentences[i]));
      ok(keyed.nums.every((x) => needNums.includes(x)), qt + ': the right option only uses numbers from the need sentences');
      ok(storyNums.some((x) => !keyed.nums.includes(x)), qt + ': the story has a distractor number the right option does not use');
      ok(q.need.every((i) => digitsIn(r.sentences[i]).some((x) => keyed.nums.includes(x))), qt + ': every need sentence gives a number to the right option');
      // the need list is exactly the sentences required: dropping any one leaves a number of the keyed sum uncovered, and no other sentence feeds it
      ok(q.need.every((i) => keyed.nums.some((x) => !q.need.filter((k) => k !== i).some((k) => digitsIn(r.sentences[k]).includes(x)))), qt + ': every need sentence is the only source of some keyed number (need list is minimal)');
      ok(r.sentences.every((s, i) => q.need.includes(i) || !digitsIn(s).some((x) => keyed.nums.includes(x))), qt + ': a sentence outside need holds a number the keyed sum uses');
      ok(parsed.every((p) => p.nums.every((x) => storyNums.includes(x))), qt + ': every number in every option comes from the story');
      // an event that changes a quantity must be read together with that quantity: asking about one without the other would give two defensible answers
      for (const [from, to] of (DEPS[r.template] || [])) if (q.need.includes(from)) ok(q.need.includes(to), qt + ': uses sentence ' + from + ' but not sentence ' + to + ' which changes or limits it');
      parsed.forEach((p, i) => ok(lim[island](p, [...p.nums, p.right], i === q.answer), qt + ': island ' + island + ' range holds for option ' + i + ' (' + q.options[i] + ')'));
      ok(!q.options.some((o, i) => i !== q.answer && o === q.options[q.answer]), qt + ': wrong options differ from the right one');
    }
    for (const t of allText(r)) {
      ok(!/undefined|NaN|null/.test(t), tag + ': no undefined/NaN in "' + t + '"');
      ok(!/ {2}/.test(t), tag + ': no doubled spaces in "' + t + '"');
      ok(!/(^|[^\d.$])1 [a-z]+s\b/.test(t), tag + ': no singular/plural slip in "' + t + '"');
      ok(!/[-*\/]/.test(t.replace(/[a-z]-[a-z]/gi, '')), tag + ': uses − × ÷, not - * / in "' + t + '"');
      ok((t.match(EQS) || []).every((e) => { const [l, rr] = e.split(' = '); const tk = l.split(' '); return calc(tk.filter((_, i) => i % 2 === 0).map(Number), tk.filter((_, i) => i % 2 === 1)) === Number(rr); }), tag + ': every equation printed is true in "' + t + '"');
      ok(badOrder(t).length === 0, tag + ': a + or − comes before a × or ÷ inside one equation (' + badOrder(t).join(' | ') + ') in "' + t + '"');
    }
    if (failures !== before) bad++;
    n++;
  }
  ok(seen.size >= 20, `island ${island}: at least 20 distinct rounds across 300 seeds (got ${seen.size})`);
  ok(templates.size >= 3, `island ${island}: at least 3 story templates used (got ${templates.size})`);
  if (!bad) pass(`island ${island}: ${n} seeds, ${seen.size} distinct rounds, templates ${[...templates].join(', ')}`);
}

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
