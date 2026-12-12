// Number Quest phone playthrough. Run: node tests/phone.test.mjs   (takes several minutes)
// Real touch input in STRICT mode (taps and drags only on things that are actually visible and not covered; no scrollIntoView, no scrollTop),
// from cleared storage, NO debug flags in the URL, so every round has random numbers (each seed is logged: replay with ?play=<type>:<island>&unlock=1&seed=<n>).
//   1. 390x660: all 15 stones in map order through the real UI (home > island > stone > game > result > next, chests included): islands unlock in
//      order, 45 / 45 stars, progress survives a reload, no console errors.
//   2. 360x600: island 1 (Tally Bay, all five stones) the same way.
//   3. 960x540 (short): island 2 (Coin Cove, all five stones; island 1's progress is written into storage first, then the real UI is used).
//   4. 320x500 (emergency): island 3 (Countdown Rock: one stone of EACH game type), using only taps and real touch-swipe scrolling. When something
//      is off screen the test swipes the nearest scrolling box with a real finger; a drag never crosses a scroll (both ends must be on screen together).
//      Then one Whoops round on a fixed seed whose first line is wrong (the first line once sat above its scroll panel and could not be reached).
//   5. Rotate: mid-round in Build It! at 390x660, turn to 844x340 (the rotate card shows), turn back, finish the round: nothing was lost.
// Ports: NQ_PHONE_PORT / NQ_PHONE_CDP (default 8370 / 9480). Starts its own static server and headless Chrome, kills only those.
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { startHarness, sleep } from './lib/harness.mjs';
import { makeSolvers, getRound, coinPlan } from './lib/play.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const shotDir = path.resolve(here, '../.shots');
const KEY = 'numberquest.v1';
let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };

const h = await startHarness({ httpPort: process.env.NQ_PHONE_PORT || '8370', cdpPort: process.env.NQ_PHONE_CDP || '9480', userData: '/tmp/chrome-nq-phone', shotDir });
const { BASE, evalJs, wait, nav, size, problems } = h;

const TYPES = ['detective', 'pages', 'whoops', 'train', 'build'];
const TITLES = { detective: 'Number Detective', pages: 'Treasure Trail', whoops: 'Whoops! Robot', train: 'Number Train', build: 'Build It!' };
const WHOOPS_LINE0_WRONG_SEED = 3;   // island 3's Whoops round has a wrong line 0 at this seed (found by scanning seeds; asserted below)
const ISLAND_NAMES = ['Tally Bay', 'Coin Cove', 'Countdown Rock'];
const stored = () => evalJs(`JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '{"stars":{},"chests":{}}')`);
const totalStars = async () => Object.values((await stored()).stars).reduce((a, b) => a + b, 0);
const starsOverlay = () => evalJs(`document.querySelectorAll('[data-overlay="result"] .big-stars span:not(.is-empty)').length`);

/* ---------- real touch-swipe scrolling, for the emergency size where a screen may scroll as a whole ---------- */
// Finds the nearest box a finger could scroll that holds the target; swipes it (from a spot that is not a draggable) one step towards the target.
async function swipeToward(sel, exact) {
  const info = await evalJs(`const els=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(e=>${JSON.stringify(exact ?? null)}===null||e.textContent.trim()===${JSON.stringify(exact ?? null)}||e.dataset.val===${JSON.stringify(exact ?? null)}); const e=els[0]; if(!e) return null;
    const r=e.getBoundingClientRect(), cy=r.y+r.height/2, VH=innerHeight;
    for (let a=e.parentElement; a && a!==document.documentElement; a=a.parentElement) {
      const c=getComputedStyle(a); if (!/(auto|scroll)/.test(c.overflowY) || a.scrollHeight <= a.clientHeight+1) continue;
      const s=a.getBoundingClientRect(), t=Math.max(0,s.top), b=Math.min(VH,s.bottom);
      const dir = cy > b-4 ? 'down' : (cy < t+4 ? 'up' : null);
      if (!dir) continue;
      const pts=[]; for (const fx of [.04,.5,.96,.25,.75]) for (const fy of [.86,.14,.5]) { const x=s.left+s.width*fx, y=t+(b-t)*fy, hit=document.elementFromPoint(x,y); if (hit && !hit.closest('.tr-card, .bd-item, .is-dragging, [data-draggable]')) pts.push({x,y}); }
      return { dir, t, b, l:s.left, r:s.right, pts };
    }
    return null`);
  if (!info || !info.pts.length) return false;
  const span = info.b - info.t, dy = Math.min(span * 0.6, 220);
  const mid = info.pts[0].x, startY = info.dir === 'down' ? info.b - span * 0.12 : info.t + span * 0.12;
  const p0 = { x: mid, y: startY }, p1 = { x: mid, y: info.dir === 'down' ? startY - dy : startY + dy };
  // the starting point must itself be a safe spot (not a draggable); fall back to the first safe point found
  const safe = await evalJs(`const t=document.elementFromPoint(${p0.x},${p0.y}); return !!t && !t.closest('.tr-card, .bd-item, .is-dragging, [data-draggable]')`);
  const a = safe ? p0 : { x: info.pts[0].x, y: info.pts[0].y };
  const b = { x: a.x, y: info.dir === 'down' ? a.y - dy : a.y + dy };
  await h.swipe(a, b, 350);
  return true;
}
// A harness whose click and dragSel swipe-scroll (with a real finger) when the strict check says the target is out of reach, then try again.
function scrollingHarness(base) {
  const retry = async (fn, targets) => {
    for (let n = 0; n < 10; n++) {
      try { return await fn(); } catch (e) {
        if (!/^strict: .*not tappable/.test(e.message)) throw e;
        let moved = false;
        for (const t of targets) moved = (await swipeToward(t[0], t[1])) || moved;
        if (!moved) throw e;
      }
    }
    return fn();
  };
  return {
    ...base,
    click: (sel, exact, ms) => retry(() => base.click(sel, exact, ms), [[sel, exact]]),
    dragSel: (from, to) => retry(() => base.dragSel(from, to), [[from], [to]])
  };
}

/* ---------- progress helpers ---------- */
async function clearStorage() { await nav(BASE); await evalJs(`localStorage.clear()`); await nav(BASE, 700); }
// Writes the progress of the first `n` islands into storage (all rounds at 3 stars, chests open), then reloads.
async function seedProgress(n) {
  await nav(BASE);
  await evalJs(`localStorage.clear(); for (let i = 0; i < ${n}; i++) { ['detective','pages','whoops','train','build'].forEach((t) => SQ.store.bestStars(SQ.rounds[t][i].id, 3)); SQ.store.openChest(i); } return 1`);
  await nav(BASE, 700);
}

// Plays one island through the real UI: home > island card > stone > game > result > next stone ... > chest. Returns the list of seeds used.
async function playIsland(play, isl, label, types) {
  const { click } = play;
  const seeds = [];
  await wait(`!!document.querySelector('.home')`, 'home before island ' + isl);
  await click(`.island-card[data-island="${isl}"]`);
  await wait(`!!document.querySelector('.map-screen')`, 'map ' + isl); await sleep(500);
  const got = await evalJs(`[...document.querySelectorAll('.stone')].map(s=>s.dataset.type)`);
  ok(got.length === 5 && new Set(got).size === 5, `${label}: island ${isl + 1} has five different mini-games (${got.join(', ')})`);
  for (let k = 0; k < 5; k++) {
    const type = got[k];
    if (k === 0) {
      ok(await evalJs(`document.querySelectorAll('.stone.is-next').length===1 && document.querySelector('.stone.is-next').dataset.stone==='0' && document.querySelectorAll('.stone.is-locked').length===4`), `${label}: island ${isl + 1} starts with stone 1 next and four locked`);
      await click('.stone.is-next');
      await wait(`!!document.querySelector('.round-screen[data-type="${type}"]') && !!SQ.debug.round`, `${type} round`); await sleep(500);
    }
    ok(await evalJs(`document.querySelector('.round-title').textContent.startsWith(${JSON.stringify(TITLES[type] + (/[!?]$/.test(TITLES[type]) ? ' ' : ': '))}) && document.querySelector('.round-screen').dataset.stone==='${k}'`), `${label}: island ${isl + 1} stone ${k + 1} (${type}) is open`);
    const seed = await evalJs(`SQ.debug.seed`);
    seeds.push(seed);
    console.log(`  ${label} island ${isl + 1} stone ${k + 1} ${type} seed ${seed}   (replay: ?play=${type}:${isl}&unlock=1&seed=${seed})`);
    await SOLVE[type](await getRound(h));
    await wait(`!!document.querySelector('[data-overlay="result"]')`, `result for ${type} on island ${isl + 1}`, 30000);
    await sleep(1700);
    const s = await starsOverlay();
    ok(s === 3, `${label}: island ${isl + 1} stone ${k + 1} (${type}) result shows 3 stars (got ${s})`);
    await click('[data-act="next-stone"]');
    if (k < 4) { await wait(`!!document.querySelector('.round-screen[data-type="${got[k + 1]}"]') && !!SQ.debug.round`, `next round ${got[k + 1]}`); await sleep(500); }
    else { await wait(`!!document.querySelector('.map-screen')`, 'map after the last stone'); await sleep(500); }
  }
  ok(await evalJs(`!!document.querySelector('.chest.is-ready') && document.querySelectorAll('.stone.is-done').length===5`), `${label}: island ${isl + 1}: five stones done, the chest is ready`);
  return seeds;
}
let SOLVE = null;
async function openChest(play, isl, label, last) {
  await play.click('.chest');
  await wait(`!!document.querySelector('[data-overlay="chest"]')`, 'chest overlay'); await sleep(800);
  ok((await stored()).chests[isl] === true, `${label}: island ${isl + 1} chest opened and saved`);
  await play.click(last ? '[data-act="home"]' : '[data-act="next-island"]');
}

async function phase1() {
  console.log('\n== 390x660: all 15 stones ==');
  await size(390, 660);
  await clearStorage();
  const play = h, label = '390x660';
  SOLVE = makeSolvers(play);
  ok(await evalJs(`location.search===''`), `${label}: no debug flags in the URL`);
  ok(await evalJs(`document.documentElement.classList.contains('is-phone') && document.querySelectorAll('.island-card').length===3 && document.querySelectorAll('.island-card.is-locked').length===2`), `${label}: phone class, three islands, two locked`);
  const seeds = new Set();
  for (let isl = 0; isl < 3; isl++) {
    await wait(`!!document.querySelector('.home')`, 'home');
    ok(await evalJs(`document.querySelectorAll('.island-card.is-locked').length===${2 - isl}`), `${label}: ${2 - isl} island(s) still locked on home`);
    if (isl < 2) {
      await play.click(`.island-card[data-island="${isl + 1}"]`);
      ok(await evalJs(`!document.querySelector('.map-screen')`), `${label}: ${ISLAND_NAMES[isl + 1]} will not open before the ${ISLAND_NAMES[isl]} chest is opened`);
    }
    (await playIsland(play, isl, label)).forEach((s) => seeds.add(s));
    ok(await evalJs(`document.querySelector('.map-head .chip').textContent.includes('15 / 15')`), `${label}: island ${isl + 1} map shows 15 / 15`);
    if (isl < 2) {
      await play.click('.map-head .round-btn'); await wait(`!!document.querySelector('.home')`, 'home'); await sleep(300);
      ok(await evalJs(`document.querySelector('.island-card[data-island="${isl + 1}"]').dataset.locked==='1'`), `${label}: ${ISLAND_NAMES[isl + 1]} is still locked before the chest is opened`);
      await play.click(`.island-card[data-island="${isl}"]`); await wait(`!!document.querySelector('.map-screen')`, 'map again'); await sleep(500);
    }
    await openChest(play, isl, label, isl === 2);
    if (isl < 2) {
      await wait(`!!document.querySelector('.map-screen')`, 'next island map'); await sleep(400);
      ok(await evalJs(`document.querySelectorAll('.stone.is-next').length===1 && document.querySelector('.stone.is-next').dataset.stone==='0'`), `${label}: "Next island" opens ${ISLAND_NAMES[isl + 1]} with its first stone next`);
      await play.click('.map-head .round-btn'); await wait(`!!document.querySelector('.home')`, 'home');
      ok(await evalJs(`document.querySelectorAll('.island-card.is-locked').length===${1 - isl}`), `${label}: after the ${ISLAND_NAMES[isl]} chest, ${ISLAND_NAMES[isl + 1]} is unlocked`);
    }
  }
  await wait(`!!document.querySelector('.home')`, 'home at the end'); await sleep(500);
  ok(await evalJs(`document.querySelector('.home-total').textContent.includes('45 / 45')`), `${label}: home shows 45 / 45 stars`);
  ok((await totalStars()) === 45, `${label}: storage holds 45 stars`);
  await nav(BASE);
  ok(await evalJs(`document.querySelector('.home-total').textContent.includes('45 / 45') && [...document.querySelectorAll('.island-card')].every(c=>c.textContent.includes('15 / 15')) && document.querySelectorAll('.ic-sticker').length===3 && document.querySelectorAll('.island-card.is-locked').length===0`), `${label}: a reload keeps 45 stars, 15 / 15 on every island, three stickers, nothing locked`);
  const st = await stored();
  ok(Object.keys(st.stars).length === 15 && Object.values(st.stars).every((v) => v === 3) && [0, 1, 2].every((n) => st.chests[n] === true), `${label}: storage "${KEY}": 15 rounds at 3 stars, 3 chests open`);
  ok(seeds.size === 15, `${label}: all 15 rounds used a different random seed (${seeds.size})`);
  ok(problems.length === 0, `${label}: zero console errors` + (problems.length ? ': ' + problems.slice(0, 4).join(' | ') : ''));
}

async function phase2() {
  console.log('\n== 360x600: island 1 ==');
  const label = '360x600'; await size(360, 600);
  await clearStorage();
  SOLVE = makeSolvers(h);
  const before = problems.length;
  ok(await evalJs(`location.search==='' && document.documentElement.classList.contains('is-phone')`), `${label}: phone class, no debug flags`);
  await playIsland(h, 0, label);
  ok((await totalStars()) === 15, `${label}: 15 stars saved`);
  await nav(BASE);
  ok(await evalJs(`document.querySelector('.home-total').textContent.includes('15 / 45') && document.querySelector('.island-card[data-island="0"]').textContent.includes('15 / 15')`), `${label}: a reload keeps island 1 at 15 / 15`);
  ok(problems.length === before, `${label}: zero console errors` + (problems.length > before ? ': ' + problems.slice(before, before + 4).join(' | ') : ''));
}

async function phase3() {
  console.log('\n== 960x540: island 2 ==');
  const label = '960x540'; await size(960, 540);
  await seedProgress(1);
  SOLVE = makeSolvers(h);
  const before = problems.length;
  ok(await evalJs(`location.search==='' && document.documentElement.classList.contains('is-short') && document.querySelectorAll('.island-card.is-locked').length===1`), `${label}: short class, no debug flags, island 1 done and island 2 open`);
  await playIsland(h, 1, label);
  ok((await totalStars()) === 30, `${label}: 30 stars saved`);
  ok(problems.length === before, `${label}: zero console errors` + (problems.length > before ? ': ' + problems.slice(before, before + 4).join(' | ') : ''));
}

async function phase4() {
  console.log('\n== 320x500: island 3, taps and real swipe-scrolling only ==');
  const label = '320x500'; await size(320, 500);
  await seedProgress(2);
  const play = scrollingHarness(h);
  SOLVE = makeSolvers(play);
  const before = problems.length;
  ok(await evalJs(`location.search==='' && document.documentElement.classList.contains('is-phone') && document.querySelectorAll('.island-card.is-locked').length===0`), `${label}: phone class, no debug flags, islands 1 and 2 done`);
  const swipesBefore = swipeCount;
  await playIsland(play, 2, label);
  console.log(`  ${label}: ${swipeCount - swipesBefore} finger swipes were needed to reach things`);
  ok((await totalStars()) === 45, `${label}: 45 stars saved`);
  // The random-seed run above only meets a Whoops round whose FIRST line is wrong by luck, so one is also played on a fixed seed where it is (island 3, seed 3):
  // the first line must start at the top of its scroll panel (it once sat 41px above it, out of reach) and the round must finish by touch alone.
  await nav(`${BASE}?play=whoops:2&unlock=1&seed=${WHOOPS_LINE0_WRONG_SEED}`, 700);
  await wait(`!!document.querySelector('.round-screen[data-type="whoops"]') && !!SQ.debug.round`, 'fixed-seed whoops round'); await sleep(500);
  ok(await evalJs(`SQ.debug.round.lines[0].wrong === true`), `${label}: Whoops seed ${WHOOPS_LINE0_WRONG_SEED} has a wrong first line (the generator changed if this fails: find a new seed)`);
  ok(await evalJs(`const p = document.querySelector('.wr-lines'), l = document.querySelector('.wr-line[data-i="0"]'); return p.scrollTop === 0 && l.getBoundingClientRect().top >= p.getBoundingClientRect().top + p.clientTop - 1`), `${label}: Whoops first line starts at the top of its scroll panel`);
  await SOLVE.whoops(await getRound(h));
  await wait(`!!document.querySelector('[data-overlay="result"]')`, 'result for the fixed-seed whoops round', 30000); await sleep(1700);
  ok((await starsOverlay()) === 3, `${label}: the fixed-seed Whoops round (first line wrong) finishes with 3 stars`);
  ok(problems.length === before, `${label}: zero console errors` + (problems.length > before ? ': ' + problems.slice(before, before + 4).join(' | ') : ''));
}

async function phase5() {
  console.log('\n== rotate mid-round (Build It!) ==');
  const label = '390x660 > 844x340 > 390x660'; await size(390, 660);
  await seedProgress(0);
  const before = problems.length;
  // open Build It! through the real UI: island 1, stones 1-4 are skipped by writing their stars (the app is still driven by touch from there)
  await evalJs(`['detective','pages','whoops','train'].forEach((t) => SQ.store.bestStars(SQ.rounds[t][0].id, 3)); return 1`);
  await nav(BASE, 600);
  await h.click('.island-card[data-island="0"]'); await wait(`!!document.querySelector('.map-screen')`, 'map'); await sleep(500);
  await h.click('.stone.is-next'); await wait(`!!document.querySelector('.round-screen[data-type="build"]') && !!SQ.debug.round`, 'build round'); await sleep(600);
  const round = await getRound(h), seed = await evalJs(`SQ.debug.seed`);
  console.log(`  rotate round: build seed ${seed}`);
  const job = round.jobs[0], plan = coinPlan(job.price, job.coins);
  const half = Math.max(1, Math.ceil(plan.length / 2));
  const coinSel = (c) => `.bd-stack .bd-coin[data-cents="${c}"]`;
  for (const c of plan.slice(0, half)) await h.dragSel(coinSel(c), '.bd-counter');
  const snap = await evalJs(`const rs=document.querySelector('.round-screen'); window.__snap={node:rs, coins:document.querySelectorAll('.bd-counter .bd-coin').length, html:rs.innerHTML}; return {coins:window.__snap.coins}`);
  ok(snap.coins === half, `${label}: ${half} coin(s) on the counter before turning`);
  await size(844, 340); await sleep(500);
  ok(await evalJs(`document.documentElement.classList.contains('is-rotate') && getComputedStyle(document.getElementById('rotate-card')).display !== 'none' && getComputedStyle(document.getElementById('rotate-card')).visibility !== 'hidden' && /upright/i.test(document.querySelector('.rc-text').textContent)`), `${label}: at 844x340 the rotate card shows`);
  ok(await evalJs(`document.querySelector('.round-screen') === __snap.node && document.querySelector('.round-screen').isConnected`), `${label}: the round is still mounted while turned sideways`);
  await size(390, 660); await sleep(500);
  ok(await evalJs(`document.documentElement.classList.contains('is-phone') && !document.documentElement.classList.contains('is-rotate')`), `${label}: back upright the phone layout is back and the card is gone`);
  ok(await evalJs(`document.querySelector('.round-screen') === __snap.node && document.querySelectorAll('.bd-counter .bd-coin').length === __snap.coins && document.querySelector('.round-screen').innerHTML === __snap.html`), `${label}: same node, same markup, ${half} coin(s) still on the counter`);
  ok(await evalJs(`!document.querySelector('.nudge') && !document.querySelector('.is-dragging')`), `${label}: no nudge or drag left over`);
  // finish the round: the rest of job 1, then jobs 2 and 3
  for (const c of plan.slice(half)) await h.dragSel(coinSel(c), '.bd-counter');
  await h.click('[data-act="check"]', undefined, 300);
  await wait(`!document.querySelector('[data-act="next"]').hidden`, 'build next');
  await h.click('[data-act="next"]', undefined, 350);
  await makeSolvers(h).build({ jobs: round.jobs.slice(1) });
  await wait(`!!document.querySelector('[data-overlay="result"]')`, 'result after the rotation', 30000); await sleep(1700);
  const s = await starsOverlay();
  ok(s === 3, `${label}: the round finished with 3 stars (got ${s}): no mistake was added by turning the phone`);
  ok(problems.length === before, `${label}: zero console errors` + (problems.length > before ? ': ' + problems.slice(before, before + 4).join(' | ') : ''));
}

// counts the finger swipes the 320x500 run needed (for the log)
let swipeCount = 0;
const realSwipe = h.swipe; h.swipe = async (...a) => { swipeCount++; return realSwipe(...a); };

async function main() {
  await phase1();
  await phase2();
  await phase3();
  await phase4();
  await phase5();
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
}

main().catch((e) => { console.log('ERROR ' + (e && e.stack || e)); failures++; }).finally(() => { h.cleanup(); process.exit(failures ? 1 : 0); });
