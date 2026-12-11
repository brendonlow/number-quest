// Number Quest: read-aloud audit. Run: node tests/speech.test.mjs
// Plain Node (vm). For seeds 1..60 on every island of every game, collects every string the game can have read aloud
// (each game exposes SQ.games.<type>.speechStrings(round)), runs it through SQ.maths.say and checks that nothing a voice
// would mangle is left: no signs, no "$", no "85c" shorthand, no "min", no undefined/NaN, no emoji.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const win = {};
const SQ = { rounds: { detective: [], pages: [], whoops: [], train: [], build: [] }, games: {}, registerGame(t, d) { SQ.games[t] = d; }, debug: {}, ui: { el() { return {}; } } };
win.SQ = SQ;
const ctx = vm.createContext({ window: win, Math, Number, String, Object, Array, JSON, isFinite, Date, RegExp });
for (const f of ['../js/maths.js', '../js/games/detective.js', '../js/games/pages.js', '../js/games/whoops.js', '../js/games/train.js', '../js/games/build.js']) {
  vm.runInContext(readFileSync(path.resolve(here, f), 'utf8'), ctx, { filename: f });
}
const M = win.SQ.maths;

let failures = 0, shown = 0, checked = 0;
const bad = (msg) => { failures++; if (shown++ < 30) console.log('FAIL ' + msg); };

const RULES = [
  [/[−+×÷=□<>\/]/, 'leftover symbol'],
  [/[-–]\s*\d|\d\s*[-–]\s*\d/, 'leftover minus sign'],
  [/\$/, 'dollar sign'],
  [/\d\s*c\b/, 'digits followed by c'],
  [/\bmins?\b/i, '"min" abbreviation'],
  [/undefined|NaN|null|Infinity|\[object/, 'bad token'],
  [/\p{Extended_Pictographic}|️|‍/u, 'emoji'],
  [/[*_#{}\\]/, 'stray markup'],
  [/ {2}/, 'doubled space'],
];
function audit(text, tag) {
  if (typeof text !== 'string' || !text.trim()) { bad(`${tag}: empty or non-string ${JSON.stringify(text)}`); return; }
  const said = M.say(text);
  checked++;
  for (const [re, why] of RULES) if (re.test(said)) bad(`${tag}: ${why} in ${JSON.stringify(said)} (from ${JSON.stringify(text)})`);
}

// A few fixed strings the games and shell can speak.
['Hi! I\'m your reading helper. Shall we do some maths?'].forEach((t) => audit(t, 'shell'));

for (const type of ['detective', 'pages', 'whoops', 'train', 'build']) {
  const game = SQ.games[type];
  if (!game || typeof game.speechStrings !== 'function') { bad(`${type}: no speechStrings(round) exposed`); continue; }
  for (let island = 0; island < 3; island++) {
    const def = SQ.rounds[type][island];
    for (let seed = 1; seed <= 60; seed++) {
      const round = def.make(M.rngFor(seed, def.id));
      const list = game.speechStrings(round);
      if (!list.length) bad(`${type} island ${island} seed ${seed}: no strings`);
      list.forEach((t, n) => audit(t, `${type} island ${island} seed ${seed} #${n}`));
    }
  }
}
console.log(`audited ${checked} strings`);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
