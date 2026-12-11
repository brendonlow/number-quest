// Number Quest full playthrough test. Run: node tests/full.test.mjs   (takes several minutes)
// Phase 1: from cleared storage with NO debug flags (so every round has random numbers) plays all 15 stones in map order through the
//          real UI (mouse taps and touch drags), reading the answers from SQ.debug.round, opens each chest and checks islands unlock in
//          order, 45/45 stars, persistence across a reload, the storage key, clean exits (leaving a round mid-way via the cross leaves
//          no SQ.debug helpers, intervals, timers or global listeners behind) and zero console errors.
// Phase 2: with ?unlock=1, plays each of the 15 rounds 3 more times on random seeds (each seed is logged: replay with ?seed=<n>).
// Ports: SQ_FULL_PORT / SQ_FULL_CDP (default 8350 / 9460). Starts its own static server and headless Chrome, kills only those.
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { startHarness, sleep } from './lib/harness.mjs';
import { makeSolvers, makeAbandoners, getRound } from './lib/play.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const shotDir = path.resolve(here, '../.shots');
const KEY = 'numberquest.v1';
let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };

// Installed before any page script runs: tracks pending timers and listeners on window/document so leaks after leaving a round show up.
const TRACK = `(() => {
  const T = window.__nq = { timeouts: new Map(), intervals: new Map(), listeners: new Map() };
  const st = window.setTimeout, ct = window.clearTimeout, si = window.setInterval, ci = window.clearInterval;
  window.setTimeout = function (fn, ms) { const rest = [].slice.call(arguments, 2); let id; id = st.call(window, function () { T.timeouts.delete(id); return typeof fn === 'function' ? fn.apply(this, rest) : undefined; }, ms); T.timeouts.set(id, ms | 0); return id; };
  window.clearTimeout = function (id) { T.timeouts.delete(id); return ct.call(window, id); };
  window.setInterval = function (fn, ms) { const id = si.apply(window, arguments); T.intervals.set(id, ms | 0); return id; };
  window.clearInterval = function (id) { T.intervals.delete(id); return ci.call(window, id); };
  const ids = new WeakMap(); let n = 0;
  const fid = (f) => { if (!f) return 'none'; if (!ids.has(f)) ids.set(f, ++n); return ids.get(f); };
  const add = EventTarget.prototype.addEventListener, rem = EventTarget.prototype.removeEventListener;
  const watched = (t) => t === window || t === document || t === document.documentElement || t === document.body;
  const tname = (t) => t === window ? 'window' : t === document ? 'document' : t === document.body ? 'body' : 'html';
  const cap = (o) => (typeof o === 'object' && o ? !!o.capture : !!o);
  EventTarget.prototype.addEventListener = function (type, fn, o) { if (watched(this)) T.listeners.set(tname(this) + '|' + type + '|' + fid(fn) + '|' + cap(o), tname(this) + ' ' + type); return add.apply(this, arguments); };
  EventTarget.prototype.removeEventListener = function (type, fn, o) { if (watched(this)) T.listeners.delete(tname(this) + '|' + type + '|' + fid(fn) + '|' + cap(o)); return rem.apply(this, arguments); };
})();`;

const h = await startHarness({ httpPort: process.env.SQ_FULL_PORT || '8350', cdpPort: process.env.SQ_FULL_CDP || '9460', userData: '/tmp/chrome-nq-full', shotDir, initScript: TRACK });
const { BASE, evalJs, wait, click, nav, size, shot, problems } = h;
const solvers = makeSolvers(h), abandoners = makeAbandoners(h);

const TITLES = { detective: 'Number Detective', pages: 'Treasure Trail', whoops: 'Whoops! Robot', train: 'Number Train', build: 'Build It!' };
const ISLAND_NAMES = ['Tally Bay', 'Coin Cove', 'Countdown Rock'];
const starsOverlay = () => evalJs(`document.querySelectorAll('[data-overlay="result"] .big-stars span:not(.is-empty)').length`);
const stored = () => evalJs(`JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '{"stars":{},"chests":{}}')`);
const totalStars = async () => Object.values((await stored()).stars).reduce((a, b) => a + b, 0);
const snapshot = () => evalJs(`JSON.stringify({ listeners: [...window.__nq.listeners.values()].sort(), intervals: [...window.__nq.intervals.keys()].length, debug: Object.keys(SQ.debug).sort() })`).then(JSON.parse);
// Timers still pending that are not the shell's own 3.6 s nudge fade.
const pendingTimers = () => evalJs(`[...window.__nq.timeouts.values()].filter(ms => ms !== 3600)`);
const closeToMap = async () => { await click('[data-act="close"]'); await wait(`!!document.querySelector('.map-screen')`, 'map after leaving'); await sleep(600); };
const goHome = async () => { await click('.map-head .round-btn'); await wait(`!!document.querySelector('.home')`, 'home'); await sleep(300); };

async function main() {
  await size(1024, 650);

  /* ---------- clean start, no flags ---------- */
  await nav(BASE);
  await evalJs(`localStorage.clear()`);
  await nav(BASE);
  ok(await evalJs(`location.search===''`), 'no debug flags in the URL');
  ok(await evalJs(`document.querySelectorAll('.island-card').length===3 && document.querySelectorAll('.island-card.is-locked').length===2`), 'fresh start: three islands, two locked');
  ok(await evalJs(`[...document.querySelectorAll('.ic-name')].map(e=>e.textContent).join()===${JSON.stringify(ISLAND_NAMES.join())}`), 'islands are ' + ISLAND_NAMES.join(', '));

  const abandoned = new Set();
  let baseline = null;
  const seedsSeen = new Set();
  for (let isl = 0; isl < 3; isl++) {
    await wait(`!!document.querySelector('.home')`, 'home before island ' + isl);
    ok(await evalJs(`document.querySelectorAll('.island-card.is-locked').length===${2 - isl}`), `island ${isl}: ${2 - isl} island(s) still locked on home`);
    if (isl < 2) {
      await click(`.island-card[data-island="${isl + 1}"]`);
      ok(await evalJs(`!document.querySelector('.map-screen') && !!document.querySelector('.nudge')`), `${ISLAND_NAMES[isl + 1]} will not open before the chest on ${ISLAND_NAMES[isl]} is opened`);
    }
    await click(`.island-card[data-island="${isl}"]`);
    await wait(`!!document.querySelector('.map-screen')`, 'map ' + isl); await sleep(500);
    const types = await evalJs(`[...document.querySelectorAll('.stone')].map(s=>s.dataset.type)`);
    ok(types.length === 5 && new Set(types).size === 5, `island ${isl}: five different mini-games (${types.join(', ')})`);

    for (let k = 0; k < 5; k++) {
      const type = types[k];
      if (k === 0) ok(await evalJs(`document.querySelectorAll('.stone.is-next').length===1 && document.querySelector('.stone.is-next').dataset.stone==='0' && document.querySelectorAll('.stone.is-locked').length===4`), `island ${isl}: a fresh map has stone 1 next and the other four locked`);
      const open = async () => {
        await click('.stone.is-next');
        await wait(`!!document.querySelector('.round-screen[data-type="${type}"]') && !!SQ.debug.round`, `${type} round`);
        await sleep(500);
      };
      if (isl === 0 && k === 0) baseline = await snapshot();   // taken on the map, before any game has mounted
      if (k === 0) await open();                                   // later stones are opened by "Next stone" on the result overlay
      ok(await evalJs(`document.querySelector('.round-title').textContent.startsWith(${JSON.stringify(TITLES[type] + (/[!?]$/.test(TITLES[type]) ? ' ' : ': '))}) && document.querySelector('.round-screen').dataset.stone==='${k}'`), `island ${isl} stone ${k + 1}: ${type} round is open`);

      /* leave a round half-way via the cross (once per game, on island 0): nothing may be left behind */
      if (isl === 0 && !abandoned.has(type)) {
        abandoned.add(type);
        const base = baseline;
        await abandoners[type](await getRound(h));
        ok(await evalJs(`!!document.querySelector('.nudge') || !!document.querySelector('.nt-slot .nt-card') || !!document.querySelector('.bd-item')`), `${type}: a move was made before leaving`);
        await closeToMap();
        await sleep(700);
        const after = await snapshot();
        ok(JSON.stringify(after.debug.filter((x) => x !== 'round' && x !== 'seed')) === JSON.stringify(base.debug.filter((x) => x !== 'round' && x !== 'seed')), `${type}: SQ.debug has no game helpers left after leaving (extra: ${after.debug.filter((x) => !base.debug.includes(x) && x !== 'round' && x !== 'seed').join(', ') || 'none'})`);
        ok(after.intervals === base.intervals, `${type}: no intervals left running (${after.intervals} vs ${base.intervals})`);
        ok(JSON.stringify(after.listeners) === JSON.stringify(base.listeners), `${type}: no window/document listeners left behind (extra: ${after.listeners.filter((x) => !base.listeners.includes(x)).join(', ') || 'none'}; missing: ${base.listeners.filter((x) => !after.listeners.includes(x)).join(', ') || 'none'})`);
        const timers = await pendingTimers();
        ok(timers.length === 0, `${type}: no timers left pending (${timers.join(',')})`);
        ok(await evalJs(`!document.querySelector('.round-screen, [data-overlay], .nudge, .read-btn, .is-dragging, .dragging') && !SQ.speech.speaking && !(window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending))`), `${type}: no elements, overlay, nudge, dragging or speech left after leaving`);
        ok(await evalJs(`document.querySelectorAll('.stone.is-next').length===1 && document.querySelector('.stone.is-next').dataset.stone==='${k}' && document.querySelectorAll('.stone.is-done').length===${k}`), `${type}: leaving early saved nothing, stone ${k + 1} is still next`);
        ok((await totalStars()) === 15 * isl + 3 * k, `${type}: stars unchanged by leaving early`);
        await open();
      }

      const round = await getRound(h);
      seedsSeen.add(await evalJs(`SQ.debug.seed`));
      await solvers[type](round);
      await wait(`!!document.querySelector('[data-overlay="result"]')`, `result for ${type} on island ${isl}`, 25000);
      await sleep(1700);
      const s = await starsOverlay();
      ok(s === 3, `island ${isl} stone ${k + 1} (${type}): result overlay shows 3 stars (got ${s})`);
      ok((await totalStars()) === 15 * isl + 3 * (k + 1), `island ${isl} stone ${k + 1}: stars saved (${15 * isl + 3 * (k + 1)})`);
      if (isl === 0 && k === 4) await shot('full-result-last-stone.png');
      const lbl = await evalJs(`document.querySelector('[data-act="next-stone"]').textContent.trim()`);
      ok(k < 4 ? lbl.startsWith('Next stone') : lbl.startsWith('To the treasure!'), `island ${isl} stone ${k + 1}: result button reads "${lbl}"`);
      await click('[data-act="next-stone"]');
      if (k < 4) {
        await wait(`!!document.querySelector('.round-screen[data-type="${types[k + 1]}"]') && !!SQ.debug.round`, `next round ${types[k + 1]}`);
        await sleep(500);
        ok(await evalJs(`document.querySelectorAll('.round-screen').length===1 && !document.querySelector('[data-overlay]') && document.querySelector('.round-screen').dataset.stone==='${k + 1}'`), `island ${isl}: "Next stone" opens stone ${k + 2} cleanly`);
      } else {
        await wait(`!!document.querySelector('.map-screen')`, 'map after the last stone'); await sleep(500);
      }
    }

    ok(await evalJs(`!!document.querySelector('.chest.is-ready') && document.querySelectorAll('.stone.is-done').length===5`), `island ${isl}: five stones done, the chest is ready`);
    ok(await evalJs(`document.querySelector('.map-head .chip').textContent.includes('15 / 15')`), `island ${isl}: map shows 15 / 15`);
    if (isl < 2) {
      await goHome();
      ok(await evalJs(`document.querySelector('.island-card[data-island="${isl + 1}"]').dataset.locked==='1'`), `${ISLAND_NAMES[isl + 1]} is still locked before the ${ISLAND_NAMES[isl]} chest is opened`);
      await click(`.island-card[data-island="${isl}"]`);
      await wait(`!!document.querySelector('.map-screen')`, 'map again'); await sleep(500);
    }
    await click('.chest');
    await wait(`!!document.querySelector('[data-overlay="chest"]')`, 'chest overlay');
    await sleep(800);
    ok((await stored()).chests[isl] === true, `island ${isl}: chest opened and saved`);
    if (isl === 2) { await shot('full-chest-last.png'); await click('[data-act="home"]'); }
    else {
      ok((await stored()).chests[isl + 1] !== true, `island ${isl + 1}: its own chest is not opened`);
      await nav(BASE);
      ok(await evalJs(`document.querySelectorAll('.island-card.is-locked').length===${2 - isl - 1} && document.querySelector('.home-total').textContent.includes('${15 * (isl + 1)} / 45')`), `after a reload: ${15 * (isl + 1)} stars, ${ISLAND_NAMES[isl + 1]} is unlocked`);
    }
  }

  /* ---------- the end ---------- */
  await wait(`!!document.querySelector('.home')`, 'home at the end'); await sleep(500);
  ok(await evalJs(`document.querySelector('.home-total').textContent.includes('45 / 45')`), 'home shows 45 / 45 stars');
  ok((await totalStars()) === 45, 'final total is 45 stars in storage');
  ok(await evalJs(`document.querySelectorAll('.island-card.is-locked').length===0 && document.querySelectorAll('.ic-sticker').length===3`), 'all islands open, three stickers won');
  await shot('full-home-complete.png');
  await nav(BASE);
  ok(await evalJs(`document.querySelector('.home-total').textContent.includes('45 / 45') && [...document.querySelectorAll('.island-card')].every(c=>c.textContent.includes('15 / 15')) && document.querySelectorAll('.ic-sticker').length===3`), 'a reload keeps 45 stars, 15 / 15 on every island and all three stickers');
  const st = await stored();
  ok(Object.keys(st.stars).length === 15 && Object.values(st.stars).every((v) => v === 3) && [0, 1, 2].every((n) => st.chests[n] === true), `storage "${KEY}": 15 rounds at 3 stars, 3 chests open`);
  ok(await evalJs(`Object.keys(localStorage).filter(k=>/quest/i.test(k)).join()===${JSON.stringify(KEY)}`), `the only storage key is ${KEY}`);
  ok(seedsSeen.size === 15, `all 15 rounds used a different random seed (${seedsSeen.size} distinct)`);
  ok(problems.length === 0, 'phase 1: zero console errors, exceptions and failed requests' + (problems.length ? ': ' + problems.slice(0, 4).join(' | ') : ''));

  /* ---------- phase 2: ?unlock=1, every round 3 more times on random seeds ---------- */
  const before = problems.length;
  const seen = [];
  for (let isl = 0; isl < 3; isl++) {
    for (const type of ['detective', 'pages', 'whoops', 'train', 'build']) {
      for (let n = 0; n < 3; n++) {
        const seed = Math.floor(Math.random() * 1e6) + 1;
        const tag = `${type}:${isl} seed ${seed}`;
        console.log(`  playing ${tag}   (replay: ?play=${type}:${isl}&unlock=1&seed=${seed})`);
        try {
          await nav(`${BASE}?play=${type}:${isl}&unlock=1&seed=${seed}`);
          await wait(`!!SQ.debug.round`, 'round ' + tag);
          const round = await getRound(h);
          await solvers[type](round);
          await wait(`!!document.querySelector('[data-overlay="result"]')`, 'result ' + tag, 25000);
          await sleep(1700);
          const s = await starsOverlay();
          ok(s === 3, `${tag}: completed with 3 stars (got ${s})`);
          seen.push(tag);
        } catch (e) {
          ok(false, `${tag}: ${e.message} (replay: ?play=${type}:${isl}&unlock=1&seed=${seed})`);
        }
      }
    }
  }
  ok(seen.length === 45, `phase 2: ${seen.length} of 45 extra rounds completed`);
  ok(problems.length === before, 'phase 2: zero console errors' + (problems.length > before ? ': ' + problems.slice(before, before + 4).join(' | ') : ''));
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
}

main().catch((e) => { console.log('ERROR ' + (e && e.stack || e)); failures++; }).finally(() => { h.cleanup(); process.exit(failures ? 1 : 0); });
