// Number Quest "Build It!" browser test. Run: node number-quest/tests/build.test.mjs
// Starts its own static server and headless Chrome (CDP, touch emulation) and kills only those.
// Part 1: real touch drags. Per island a perfect run (3 stars) and a run with deliberate misses (nudges, 1 star), plus the
//         12-coin counter cap, removing a coin by tap, and dragging items back to the tray.
// Part 2: layout matrix (5 viewports x widefont on/off x 3 islands x every job and state): nothing clipped, overlapping
//         or off screen; fonts >= 18px, instruction >= 22px, tap targets >= 56px.
// Part 3 (phones and small tablets, own Chrome on NQ_BUILD_PHONE_PORT / NQ_BUILD_PHONE_CDP, default 8348 / 9458): at 390x660, 360x600 and 960x540
//         with touch emulation and STRICT mode (every tap and drag is a real touch on something visible, nothing is scrolled by the test): a
//         perfect run by real touch drags (3 stars), a run with a wrong Check first on each job (the note states what is there now, 1 star),
//         a whole round by taps only, a drag probe (the item follows the finger, nothing scrolls), and layout checks of every state.
// Screenshots go to .shots/build-<island>-<job>-<state>[-p].png
import { spawn } from 'node:child_process';
import { startHarness } from './lib/harness.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(here, '..');
const shotDir = path.resolve(here, '../.shots');
const HTTP_PORT = process.env.NQ_BUILD_PORT || '8345';
const CDP_PORT = process.env.NQ_BUILD_CDP || '9455';
const BASE = `http://127.0.0.1:${HTTP_PORT}/`;
mkdirSync(shotDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', HTTP_PORT, '--bind', '127.0.0.1'], { cwd: siteDir, stdio: 'ignore' });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, '--no-first-run', '--mute-audio',
  '--user-data-dir=/tmp/chrome-nq-build', '--window-size=1024,768'], { stdio: 'ignore' });

let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };
let h2 = null;
const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} try { h2 && h2.cleanup(); } catch {} };

// ---------- the test's own money / coin helpers (independent of the game) ----------
const money = (c) => (c < 100 ? c + 'c' : '$' + (c / 100).toFixed(2).replace(/\.00$/, ''));
function coinPlan(price, coins) {
  const best = [0], pick = [0];
  for (let p = 1; p <= price; p++) { best[p] = Infinity; for (const c of coins) if (c <= p && best[p - c] + 1 < best[p]) { best[p] = best[p - c] + 1; pick[p] = c; } }
  const out = []; for (let p = price; p > 0; p -= pick[p]) out.push(pick[p]);
  return out.sort((a, b) => b - a);
}
const SPLIT = { 200: [100, 100], 100: [50, 50], 50: [20, 20, 10], 20: [10, 10], 10: [5, 5] };
function splitPlan(plan) {   // same total, more coins
  const out = plan.slice();
  for (let i = 0; i < out.length; i++) if (SPLIT[out[i]]) { out.splice(i, 1, ...SPLIT[out[i]]); return out; }
  return out;
}
const listNums = (a) => (a.length < 2 ? String(a[0]) : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

async function main() {
  let ver;
  for (let i = 0; i < 60; i++) {
    try { ver = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).json(); break; } catch { await sleep(500); }
  }
  if (!ver) throw new Error('Chrome did not start');
  const tab = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const problems = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(JSON.stringify(d.error))) : res(d.result); return; }
    if (d.method === 'Runtime.exceptionThrown') problems.push('exception: ' + JSON.stringify(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text) + ' at ' + (d.params.exceptionDetails.url || '?') + ':' + d.params.exceptionDetails.lineNumber);
    if (d.method === 'Runtime.consoleAPICalled' && (d.params.type === 'error' || d.params.type === 'warning')) problems.push('console.' + d.params.type + ': ' + d.params.args.map((a) => a.value || a.description).join(' '));
    if (d.method === 'Network.loadingFailed') problems.push('request failed: ' + d.params.errorText + ' ' + d.params.requestId);
    if (d.method === 'Network.responseReceived' && d.params.response.status >= 400) problems.push('HTTP ' + d.params.response.status + ' ' + d.params.response.url);
  };
  // no call can hang the suite: a CDP call with no reply in 25 s fails, naming it; a closed socket fails every call still waiting
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id;
    const t = setTimeout(() => { pending.delete(i); rej(new Error(`CDP ${method} got no reply in 25s ${JSON.stringify(params).slice(0, 100)}`)); }, 25000);
    pending.set(i, { res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  ws.onclose = () => { for (const { rej } of pending.values()) rej(new Error('CDP socket closed (Chrome went away) while a call was waiting')); pending.clear(); };
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: `(() => { ${/\breturn\b/.test(expr) ? expr : 'return (' + expr + ')'} })()`, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text) + ' in ' + expr.slice(0, 120));
    return r.result.value;
  };
  const wait = async (expr, label, ms = 9000) => {
    const t = Date.now();
    while (Date.now() - t < ms) { if (await evalJs(expr)) return true; await sleep(80); }
    throw new Error('timeout waiting for ' + label);
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(shotDir, name + '.png'), Buffer.from(r.data, 'base64'));
  };
  const nav = async (url) => { await send('Page.navigate', { url }); await sleep(300); await wait(`document.readyState==='complete' && !!document.querySelector('.bd-wrap')`, 'load ' + url); await sleep(450); };
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
  const centre = (sel) => evalJs(`const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}`);
  const need = async (sel) => { const p = await centre(sel); if (!p) throw new Error('not found: ' + sel); return p; };
  // a mouse click (used for quick taps and buttons)
  const click = async (sel, ms = 60) => {
    const p = await need(sel);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await sleep(ms);
  };
  // a real finger tap: touchStart + touchEnd at the same point (SQ.drag sees a tap, not a drag)
  const touchTap = async (sel) => {
    const p = await need(sel);
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(120);
  };
  // a real finger drag with intermediate moves
  const drag = async (a, b) => {
    const steps = 9, at = (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
    for (let s = 1; s <= steps; s++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(s / steps)] }); await sleep(14); }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(330);
  };
  const dragSel = async (from, to) => drag(await need(from), await need(to));
  const count = (sel) => evalJs(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  const text = (sel) => evalJs(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
  const nudgeText = () => evalJs(`document.querySelector('.nudge .nudge-bubble')?.textContent ?? ''`);
  const checkDisabled = () => evalJs(`document.querySelector('[data-act="check"]').disabled`);
  const result = async () => { await wait(`!!document.querySelector('[data-overlay="result"]')`, 'result overlay', 14000); await sleep(1700); return evalJs(`document.querySelectorAll('.big-stars .anim-pop').length`); };
  const urlFor = (isl, seed, extra = '') => BASE + `?play=build:${isl}&unlock=1&seed=${seed}${extra}`;

  await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true }); await send('Page.enable'); await send('Log.enable');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });

  /* ---------- in-page layout check: returns a list of problems ---------- */
  const LAYOUT_JS = `
    const out = []; const W = innerWidth, H = innerHeight;
    if (SQ.ui.sizeClass() !== 'regular' || visualViewport.scale !== 1) out.push('size class is ' + SQ.ui.sizeClass() + ', zoom ' + visualViewport.scale + ' in ' + W + 'x' + H);
    const wrap = document.querySelector('.bd-wrap'); if (!wrap) return ['no .bd-wrap'];
    const R = (e) => e.getBoundingClientRect();
    const vis = (e) => { const r = R(e); return r.width > 0 && r.height > 0; };
    const nm = (e) => e.className && e.className.baseVal === undefined ? String(e.className).split(' ').slice(0, 2).join('.') : e.tagName;
    const inView = (e) => { const r = R(e); if (!(r.left >= -1 && r.right <= W + 1 && r.top >= -1 && r.bottom <= H + 1)) out.push(nm(e) + ' off screen ' + [r.left, r.top, r.right, r.bottom].map(Math.round)); };
    const rb = document.querySelector('.round-body');
    if (rb.scrollHeight > rb.clientHeight + 1 || rb.scrollWidth > rb.clientWidth + 1) out.push('round-body scrolls ' + rb.scrollHeight + '/' + rb.clientHeight);
    if (document.documentElement.scrollHeight > H + 1 || document.documentElement.scrollWidth > W + 1) out.push('page scrolls');
    const parts = ['.bd-head', '.bd-note:not([hidden])', '.bd-work', '.bd-bottom'].map((s) => document.querySelector(s)).filter(Boolean);
    parts.forEach((p, i) => { inView(p); for (let j = i + 1; j < parts.length; j++) { const a = R(p), b = R(parts[j]); if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push('overlap ' + nm(p) + ' / ' + nm(parts[j])); } });
    const th = document.querySelector('.bd-trayhost'), ac = document.querySelector('.bd-actions');
    { const a = R(th), b = R(ac); if (a.right > b.left + 1) out.push('tray overlaps the Check button'); }
    const within = (e, box, label) => { const r = R(e), b = R(box); if (!(r.left >= b.left - 1.5 && r.right <= b.right + 1.5 && r.top >= b.top - 1.5 && r.bottom <= b.bottom + 1.5)) out.push(label + ' sticks out of its box ' + [r.left, r.top, r.right, r.bottom].map(Math.round) + ' vs ' + [b.left, b.top, b.right, b.bottom].map(Math.round)); };
    const items = [...wrap.querySelectorAll('.bd-item')].filter(vis);
    items.forEach((e) => {
      inView(e);
      if (e.classList.contains('bd-pp')) return;
      const box = e.closest('.bd-plate-items, .bd-counter, .bd-space, .bd-tray');
      if (box && !e.classList.contains('bd-pile')) within(e, box, nm(e));
    });
    // items never overlap their siblings
    const groups = new Map(); items.forEach((e) => { const k = e.parentElement; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); });
    groups.forEach((list) => { for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const a = R(list[i]), b = R(list[j]); if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) out.push('items overlap ' + nm(list[i])); } });
    // sizes
    [...wrap.querySelectorAll('.btn')].filter(vis).forEach((e) => { if (R(e).height < 55.5) out.push('button under 56px tall: ' + e.textContent); });
    [...document.querySelectorAll('.read-btn')].filter(vis).forEach((e) => { if (R(e).height < 55.5) out.push('read button under 56px'); });
    [...wrap.querySelectorAll('.bd-coin')].filter(vis).forEach((e) => { const r = R(e); if (r.width < 55.5 || r.height < 55.5) out.push('coin under 56px ' + Math.round(r.width)); });
    [...wrap.querySelectorAll('.bd-space, .bd-pile')].filter(vis).forEach((e) => { const r = R(e); if (r.width < 55.5 || r.height < 55.5) out.push('target under 56px ' + nm(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); });
    [...wrap.querySelectorAll('.bd-token')].filter(vis).forEach((e) => { const r = R(e); if (r.width < 35.5 || r.height < 35.5) out.push('token under 36px ' + Math.round(r.width)); const a = getComputedStyle(e, '::after'); if (parseFloat(a.width) < 55.5 || parseFloat(a.height) < 55.5) out.push('token hit area under 56px'); });
    // text
    [...wrap.querySelectorAll('*')].filter(vis).forEach((e) => {
      const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (own && parseFloat(getComputedStyle(e).fontSize) < 17.9) out.push('text under 18px: ' + e.textContent.slice(0, 30));
    });
    const big = (sel, px) => [...wrap.querySelectorAll(sel)].filter(vis).forEach((e) => { if (parseFloat(getComputedStyle(e).fontSize) < px - 0.1) out.push(sel + ' under ' + px + 'px'); });
    big('.bd-instr', 22); big('.bd-note.is-win', 22); big('.bd-price', 22);
    [...wrap.querySelectorAll('.bd-instr, .bd-note, .btn, .bd-plate-name, .bd-pile-hint, .bd-price, .bd-ghost, .bd-jobchip, .bd-frac')].filter(vis).forEach((e) => {
      if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) out.push('text clipped in ' + nm(e) + ' ' + e.scrollWidth + 'x' + e.scrollHeight + ' in ' + e.clientWidth + 'x' + e.clientHeight);
    });
    return out;`;
  async function layout(label, settle = 520) {
    await sleep(settle);   // let pop-in and celebration animations settle before measuring
    const bad = await evalJs(LAYOUT_JS);
    ok(bad.length === 0, 'layout ' + label + (bad.length ? ' :: ' + [...new Set(bad)].slice(0, 5).join(' | ') : ''));
    return bad.length === 0;
  }

  /* ---------- job helpers (real drags) ---------- */
  const coinSel = (c) => `.bd-stack .bd-coin[data-cents="${c}"]`;
  async function dragCoins(list) { for (const c of list) await dragSel(coinSel(c), '.bd-counter'); }
  async function tapCoins(list) { for (const c of list) await click(coinSel(c), 50); }
  async function clearCounter() { while ((await count('.bd-counter .bd-coin')) > 0) await click('.bd-counter .bd-coin', 70); }
  const trayTokens = () => count('.bd-items-tray .bd-token');
  const plateCount = (g) => count(`.bd-plate[data-zone="${g}"] .bd-token`);
  async function toPlate(g, n, how = 'drag') {
    for (let k = 0; k < n; k++) {
      if (how === 'drag') await dragSel('.bd-items-tray .bd-token', `.bd-plate[data-zone="${g}"]`);
      else { await click('.bd-items-tray .bd-token', 40); await click(`.bd-plate[data-zone="${g}"] .bd-plate-name`, 50); }
    }
  }
  const filledSpaces = () => count('.bd-space .bd-piece');
  async function fillSpaces(n, how = 'drag') {
    for (let k = 0; k < n; k++) {
      if (how === 'drag') { const idx = await evalJs(`[...document.querySelectorAll('.bd-space')].findIndex(s=>!s.querySelector('.bd-piece'))`); await dragSel('.bd-pile', `.bd-space[data-space="${idx}"]`); }
      else await click('.bd-pile', 50);
    }
  }
  const startRound = async (isl, seed, extra = '') => { await nav(urlFor(isl, seed, extra)); return evalJs(`JSON.parse(JSON.stringify(SQ.debug.round))`); };

  /* ---------- fast solvers (taps) for the layout matrix ---------- */
  async function fastSolve(job) {
    if (job.kind === 'pay') await tapCoins(coinPlan(job.price, job.coins));
    else if (job.kind === 'share') { for (let g = 0; g < job.groups; g++) await toPlate(g, job.perGroup, 'tap'); }
    else await fillSpaces(job.need, 'tap');
  }
  async function fastWrongPart(job) {   // one placed thing that is certainly wrong
    if (job.kind === 'pay') await click(coinSel(5), 50);
    else if (job.kind === 'share') await toPlate(0, 1, 'tap');
    else await fillSpaces(job.need === 1 ? 2 : 1, 'tap');
  }
  async function fastFix(job) {          // from the wrong part to the right answer
    if (job.kind === 'pay') { await clearCounter(); await tapCoins(coinPlan(job.price, job.coins)); }
    else if (job.kind === 'share') { await toPlate(0, job.perGroup - 1, 'tap'); for (let g = 1; g < job.groups; g++) await toPlate(g, job.perGroup, 'tap'); }
    else if (job.need === 1) await click('.bd-space .bd-piece', 70);
    else await fillSpaces(job.need - 1, 'tap');
  }
  async function stress(job) {   // fill the work area as full as a child can make it
    if (job.kind === 'pay') { for (let k = 0; k < 12; k++) await click(coinSel(job.coins.includes(50) ? 50 : 5), 40); }
    else if (job.kind === 'share') await toPlate(0, job.total, 'tap');
    else await fillSpaces(job.spaces, 'tap');
  }
  const KIND = ['pay', 'share', 'fraction'];

  /* ================= PART 1: data and real touch drags ================= */
  await size(1024, 650);

  // different seeds give different numbers
  for (let isl = 0; isl < 3; isl++) {
    const a = await startRound(isl, 3), b = await startRound(isl, 4);
    ok(JSON.stringify(a) !== JSON.stringify(b), `island ${isl}: seeds 3 and 4 give different rounds`);
    const a2 = await startRound(isl, 3);
    ok(JSON.stringify(a) === JSON.stringify(a2), `island ${isl}: the same seed gives the same round`);
  }

  // the 12-coin counter cap, removing a coin by tap, dragging a coin back to the tray
  {
    const r = await startRound(0, 7);
    ok(await checkDisabled(), 'pay: Check is disabled while the counter is empty');
    ok(await evalJs(`!!document.querySelector('.bd-ghost') && getComputedStyle(document.querySelector('.bd-ghost')).display!=='none'`), 'pay: the empty counter says where to put coins');
    ok(!(await evalJs(`document.body.innerText.includes('That makes')`)), 'pay: no running total shown while building');
    for (let k = 0; k < 12; k++) await click(coinSel(5), 40);
    ok((await count('.bd-counter .bd-coin')) === 12, 'pay: twelve coins fit on the counter');
    await click(coinSel(5), 80);
    ok((await count('.bd-counter .bd-coin')) === 12 && /counter is full/i.test(await nudgeText()), 'pay: a 13th coin is refused with a gentle "counter is full" nudge');
    ok(!(await evalJs(`!!document.querySelector('.bd-note:not([hidden])')`)), 'pay: the full-counter nudge is not a mistake note');
    await layout('pay cap 12 coins 1024x650');
    await touchTap('.bd-counter .bd-coin');
    ok((await count('.bd-counter .bd-coin')) === 11, 'pay: tapping a coin on the counter removes it');
    await dragSel('.bd-counter .bd-coin', '.bd-coins');
    ok((await count('.bd-counter .bd-coin')) === 10, 'pay: dragging a coin from the counter back to the tray removes it');
    ok((await count('.bd-stack .bd-coin')) === r.jobs[0].coins.length, 'pay: the coin stacks in the tray stay (unlimited supply)');
    await dragSel(coinSel(20), '.bd-counter');
    ok((await count('.bd-counter .bd-coin')) === 11 && (await count(coinSel(20))) === 1 && (await count('.bd-coin[data-cents="20"]')) === 2, 'pay: dragging from a stack puts a new coin on the counter and the stack stays');
    ok(!(await checkDisabled()), 'pay: Check is enabled once a coin is placed');
  }

  for (let isl = 0; isl < 3; isl++) {
    /* ---------------- perfect run ---------------- */
    const round = await startRound(isl, 7);
    const [pay, share, fr] = round.jobs;
    const pre = `build-${isl}`;
    ok(round.jobs.length === 3 && (await text('.bd-jobchip')) === 'Job 1 of 3', `island ${isl}: starts at "Job 1 of 3"`);
    ok((await text('.bd-instr')).includes('It costs ' + money(pay.price)), `island ${isl}: pay instruction shows the price`);
    ok(await evalJs(`!!document.querySelector('.read-btn')`), `island ${isl}: instruction has a Read it to me button`);
    await shot(`${pre}-pay-fresh`);
    const plan = coinPlan(pay.price, pay.coins);
    await dragCoins(plan.slice(0, Math.ceil(plan.length / 2)));
    await shot(`${pre}-pay-part`);
    await dragCoins(plan.slice(Math.ceil(plan.length / 2)));
    ok(await evalJs(`document.querySelectorAll('.bd-counter .bd-coin').length`) === plan.length, `island ${isl}: counter shows the ${plan.length} coins`);
    await click('[data-act="check"]', 300);
    ok((await text('.bd-note.is-win')) === plan.map(money).join(' + ') + ' = ' + money(pay.price), `island ${isl}: pay success line "${plan.map(money).join(' + ')} = ${money(pay.price)}"`);
    ok(await evalJs(`!document.querySelector('[data-act="next"]').hidden && document.querySelector('[data-act="check"]').hidden`), `island ${isl}: Next replaces Check after a right pay`);
    await shot(`${pre}-pay-solved`);
    await click('[data-act="next"]', 400);

    ok((await text('.bd-jobchip')) === 'Job 2 of 3' && (await text('.bd-instr')).startsWith('Share ' + share.total + ' '), `island ${isl}: job 2 is the share job`);
    ok(await checkDisabled(), `island ${isl}: share Check disabled until something is placed`);
    ok((await trayTokens()) === share.total, `island ${isl}: all ${share.total} items start in the tray`);
    await shot(`${pre}-share-fresh`);
    for (let g = 0; g < share.groups; g++) {
      await toPlate(g, share.perGroup);
      if (g === 0) await shot(`${pre}-share-part`);
    }
    ok((await trayTokens()) === share.spare, `island ${isl}: ${share.spare} left in the tray`);
    await click('[data-act="check"]', 300);
    const expectShare = share.total + ' ÷ ' + share.groups + ' = ' + share.perGroup + (share.spare ? ' and ' + share.spare + ' left over' : '');
    ok((await text('.bd-note.is-win')) === expectShare, `island ${isl}: share success line "${expectShare}"`);
    await shot(`${pre}-share-solved`);
    await click('[data-act="next"]', 400);

    ok((await text('.bd-jobchip')) === 'Job 3 of 3' && (await evalJs(`!!document.querySelector('.bd-instr .bd-frac .bd-fn')`)), `island ${isl}: job 3 shows a stacked fraction`);
    ok((await text('.bd-fn')) === String(fr.num) && (await text('.bd-fd')) === String(fr.den), `island ${isl}: stacked fraction is ${fr.num} over ${fr.den}`);
    ok((await count('.bd-space')) === fr.spaces, `island ${isl}: ${fr.spaces} spaces in the tray`);
    await shot(`${pre}-fraction-fresh`);
    await fillSpaces(1);
    await shot(`${pre}-fraction-part`);
    await fillSpaces(fr.need - 1);
    ok((await filledSpaces()) === fr.need, `island ${isl}: ${fr.need} pieces placed`);
    await click('[data-act="check"]', 300);
    ok((await text('.bd-note.is-win')) === `${fr.num}/${fr.den} of ${fr.spaces} is ${fr.need}`, `island ${isl}: fraction success line "${fr.num}/${fr.den} of ${fr.spaces} is ${fr.need}"`);
    await shot(`${pre}-fraction-solved`);
    ok((await text('[data-act="next"]')).startsWith('Finish'), `island ${isl}: last job button says Finish`);
    await click('[data-act="next"]', 300);
    ok((await result()) === 3, `island ${isl}: perfect run earns 3 stars`);

    /* ---------------- run with deliberate misses ---------------- */
    await startRound(isl, 7);
    // PAY: wrong total, then (island 2) right total with too many coins
    const wrongPlan = plan.length > 1 ? plan.slice(0, -1) : plan.concat([5]);
    const wrongTotal = wrongPlan.reduce((a, b) => a + b, 0);
    await dragCoins(wrongPlan);
    await click('[data-act="check"]', 250);
    const n1 = await nudgeText();
    ok(n1.includes('That makes ' + money(wrongTotal)), `island ${isl}: wrong pay nudge states the actual total (${money(wrongTotal)}): "${n1}"`);
    ok(wrongTotal < pay.price ? n1.includes('You need ' + money(pay.price)) && n1.includes(money(pay.price - wrongTotal) + ' more') : n1.includes(money(wrongTotal - pay.price) + ' too much'), `island ${isl}: nudge says what is needed or too much`);
    ok(await checkDisabled(), `island ${isl}: Check waits for a change after a miss`);
    ok(await evalJs(`document.querySelector('.bd-note.is-hint') && !document.querySelector('.bd-note').hidden`), `island ${isl}: the hint stays on screen as a note`);
    await shot(`${pre}-pay-wrong`);
    if (isl === 2) {
      await clearCounter();
      const sp = splitPlan(plan);
      await dragCoins(sp);
      await click('[data-act="check"]', 250);
      const n2 = await nudgeText();
      ok(n2.includes(`That is ${money(pay.price)}, but you used ${sp.length} coins`) && n2.includes('Try bigger coins'), `island ${isl}: right total, too many coins gets its own nudge: "${n2}"`);
      await shot(`${pre}-pay-toomany`);
      await clearCounter();
      await dragCoins(plan);
    } else if (plan.length > 1) {
      await dragCoins([plan[plan.length - 1]]);
    } else {
      await touchTap('.bd-counter .bd-c5');
    }
    ok(!(await checkDisabled()), `island ${isl}: Check is enabled again after changing the counter`);
    await click('[data-act="check"]', 300);
    ok(await evalJs(`!!document.querySelector('.bd-note.is-win')`), `island ${isl}: pay is right after fixing it`);
    await click('[data-act="next"]', 400);

    // SHARE: drag back to the tray, unfair, leftovers, then right
    await toPlate(0, 1);
    ok((await plateCount(0)) === 1 && (await trayTokens()) === share.total - 1, `island ${isl}: one item on plate 1`);
    await dragSel('.bd-plate[data-zone="0"] .bd-token', '.bd-items-tray');
    ok((await plateCount(0)) === 0 && (await trayTokens()) === share.total, `island ${isl}: dragging an item from a plate back to the tray works`);
    await dragSel('.bd-items-tray .bd-token', '.bd-plate[data-zone="0"]');
    if (isl === 0) {
      // every plate one short: equal, but items are left in the tray
      await toPlate(0, share.perGroup - 2);   // plate 1 already has one
      for (let g = 1; g < share.groups; g++) await toPlate(g, share.perGroup - 1);
      await click('[data-act="check"]', 250);
      const n3 = await nudgeText();
      const left = share.groups;
      ok(n3.includes(`There are still ${left} ${share.itemNamePlural} in the tray`), `island ${isl}: leftovers nudge: "${n3}"`);
      await shot(`${pre}-share-wrong`);
      for (let g = 0; g < share.groups; g++) await toPlate(g, 1);
    } else {
      // unfair: plate 1 gets one extra, the last plate one fewer
      await toPlate(0, share.perGroup + 1 - 1);
      for (let g = 1; g < share.groups - 1; g++) await toPlate(g, share.perGroup);
      await toPlate(share.groups - 1, share.perGroup - 1);
      const counts = []; for (let g = 0; g < share.groups; g++) counts.push(await plateCount(g));
      await click('[data-act="check"]', 250);
      const n3 = await nudgeText();
      ok(n3 === `The ${share.groupNamePlural} have ${listNums(counts)}. Fair means the same on every ${share.groupName}.`, `island ${isl}: unfair nudge lists the real counts (${counts.join(',')}): "${n3}"`);
      await shot(`${pre}-share-wrong`);
      await dragSel('.bd-plate[data-zone="0"] .bd-token', `.bd-plate[data-zone="${share.groups - 1}"]`);
      ok((await plateCount(0)) === share.perGroup && (await plateCount(share.groups - 1)) === share.perGroup, `island ${isl}: an item moves from one plate to another`);
    }
    await click('[data-act="check"]', 300);
    ok(await evalJs(`!!document.querySelector('.bd-note.is-win')`), `island ${isl}: share is right after fixing it`);
    await click('[data-act="next"]', 400);

    // FRACTION: wrong number of spaces, move a piece, fix
    const wrongN = fr.need > 1 ? fr.need - 1 : fr.need + 1;
    await fillSpaces(wrongN);
    if (isl === 0) {
      const lastFree = await evalJs(`[...document.querySelectorAll('.bd-space')].findIndex(s=>!s.querySelector('.bd-piece'))`);
      if (lastFree >= 0) {
        await dragSel('.bd-space[data-space="0"] .bd-piece', `.bd-space[data-space="${lastFree}"]`);
        ok(await evalJs(`!document.querySelector('.bd-space[data-space="0"] .bd-piece') && !!document.querySelector('.bd-space[data-space="${lastFree}"] .bd-piece')`), `island ${isl}: a piece moves between spaces`);
        await dragSel(`.bd-space[data-space="${lastFree}"] .bd-piece`, '.bd-space[data-space="0"]');
      }
    }
    await click('[data-act="check"]', 250);
    const n4 = await nudgeText();
    ok(n4.includes(`You filled ${wrongN} of ${fr.spaces} spaces.`) && (fr.spaces === fr.den ? n4.includes(`${fr.num}/${fr.den} means`) : n4.includes(`Split the ${fr.spaces} spaces into ${fr.den} equal groups`)), `island ${isl}: fraction nudge: "${n4}"`);
    await shot(`${pre}-fraction-wrong`);
    if (wrongN > fr.need) { await dragSel('.bd-space .bd-piece', '.bd-pilezone'); ok((await filledSpaces()) === fr.need, `island ${isl}: a piece can be dragged back out of the tray`); }
    else await fillSpaces(1);
    await click('[data-act="check"]', 300);
    ok(await evalJs(`!!document.querySelector('.bd-note.is-win')`), `island ${isl}: fraction is right after fixing it`);
    await click('[data-act="next"]', 300);
    ok((await result()) === 1, `island ${isl}: a run with several misses earns 1 star`);
  }

  /* ================= PART 2: layout matrix ================= */
  // seeds that give the hardest screens: 24 items into 5 groups (island 2), a 12-space fraction tray, 24 items on island 1
  await nav(urlFor(2, 1));
  const worst = await evalJs(`const find = (isl, fn) => { for (let s = 1; s < 2000; s++) { const r = SQ.rounds.build[isl].make(SQ.maths.rngFor(s, 'build-' + isl)); if (fn(r)) return s; } return null; };
    return { share24in5: find(2, (r) => r.jobs[1].total === 24 && r.jobs[1].groups === 5), frac12: find(2, (r) => r.jobs[2].spaces === 12), share24: find(1, (r) => r.jobs[1].total === 24) }`);
  ok(worst.share24in5 && worst.frac12 && worst.share24, 'found seeds for 24 into 5 groups, a 12-space tray and 24 items on island 1: ' + JSON.stringify(worst));
  const SIZES = [[1024, 650, ''], [1133, 640, ''], [1366, 900, ''], [768, 900, 'p'], [744, 1010, 'p']];
  const isMain = (w, h) => (w === 1024 && h === 650) || (w === 768 && h === 900);
  for (const [w, h, ori] of SIZES) {
    await size(w, h);
    for (const wide of [0, 1]) {
      for (let isl = 0; isl < 3; isl++) {
        const round = await startRound(isl, 11, wide ? '&widefont=1' : '');
        const shots = isMain(w, h) && !wide && isl === 1;
        const sfx = (ori ? '-p' : '');
        for (let j = 0; j < 3; j++) {
          const job = round.jobs[j], tag = `${w}x${h}${wide ? ' widefont' : ''} island ${isl} ${KIND[j]}`;
          const sn = `build-${isl}-${KIND[j]}`;
          await layout(`${tag} fresh`);
          if (shots) await shot(`${sn}-fresh${sfx}`);
          await fastWrongPart(job);
          await layout(`${tag} part-built`);
          if (shots) await shot(`${sn}-part${sfx}`);
          await click('[data-act="check"]', 250);
          await layout(`${tag} after a wrong check`);
          if (shots) await shot(`${sn}-wrong${sfx}`);
          await fastFix(job);
          await click('[data-act="check"]', 300);
          ok(await evalJs(`!!document.querySelector('.bd-note.is-win')`), `${tag}: solved`);
          await layout(`${tag} solved`, 1250);
          if (shots) await shot(`${sn}-solved${sfx}`);
          if (j < 2) await click('[data-act="next"]', 350);
        }
        // the fullest a child can make each work area (many items on one plate, 12 coins, every space)
        const stuffJobs = isl === 1 ? [0, 1, 2] : isl === 2 ? [1, 2] : [];
        for (const sj of stuffJobs) {
          // worst cases: island 2 shares 24 into 5; island 2 fills 12 spaces; island 1 shares 24
          let seed = 11;
          if (isl === 2 && sj === 1) seed = worst.share24in5;
          if (isl === 2 && sj === 2) seed = worst.frac12;
          if (isl === 1 && sj === 1) seed = worst.share24;
          const r2 = await startRound(isl, seed, wide ? '&widefont=1' : '');
          for (let j = 0; j < sj; j++) { await fastSolve(r2.jobs[j]); await click('[data-act="check"]', 250); await click('[data-act="next"]', 300); }
          await stress(r2.jobs[sj]);
          const what = r2.jobs[sj].kind === 'share' ? ` (${r2.jobs[sj].total} into ${r2.jobs[sj].groups})` : r2.jobs[sj].kind === 'fraction' ? ` (${r2.jobs[sj].spaces} spaces)` : '';
          await layout(`${w}x${h}${wide ? ' widefont' : ''} island ${isl} ${KIND[sj]}${what} stuffed full`);
          if (isMain(w, h) && !wide) await shot(`build-${isl}-${KIND[sj]}-stuffed${sfx}`);
        }
      }
    }
  }

  // leaving a round mid-game is clean
  await size(1024, 650);
  await startRound(1, 5);
  await click(coinSel(20), 60);
  await click('[data-act="close"]', 400);
  ok(await evalJs(`!!document.querySelector('.map-screen')`), 'closing a Build It round mid-game returns to the map');


  /* ================= PART 3: phones and small tablets (real touch, STRICT) ================= */
  await runSmall({ money, coinPlan, splitPlan, listNums, ok, worst });

  ok(problems.length === 0, 'zero console errors and failed requests' + (problems.length ? ': ' + problems.join(' | ') : ''));
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  ws.close();
}


/* ---------- part 3 ---------- */
// in-page layout check for the phone / short layout: nothing clipped, overlapping or off screen, minimums met. Returns a list of problems.
const SMALL_LAYOUT_JS = `
  const out = []; const W = innerWidth, H = innerHeight;
  const wrap = document.querySelector('.bd-wrap'); if (!wrap) return ['no .bd-wrap'];
  const R = (e) => e.getBoundingClientRect();
  const vis = (e) => { const r = R(e); return r.width > 0 && r.height > 0; };
  const nm = (e) => (e.className && typeof e.className === 'string' ? e.className.split(' ').slice(0, 2).join('.') : e.tagName) + ' "' + (e.textContent || '').slice(0, 14) + '"';
  const inView = (e) => { const r = R(e); if (!(r.left >= -1 && r.right <= W + 1 && r.top >= -1 && r.bottom <= H + 1)) out.push(nm(e) + ' off screen ' + [r.left, r.top, r.right, r.bottom].map(Math.round)); };
  const rb = document.querySelector('.round-body');
  if (rb.scrollHeight > rb.clientHeight + 1 || rb.scrollWidth > rb.clientWidth + 1) out.push('round-body scrolls ' + rb.scrollHeight + '/' + rb.clientHeight);
  if (document.documentElement.scrollHeight > H + 1 || document.documentElement.scrollWidth > W + 1) out.push('page scrolls');
  const parts = ['.bd-head', '.bd-work', '.bd-note:not([hidden])', '.bd-bottom'].map((s) => document.querySelector(s)).filter(Boolean);
  parts.forEach((p, i) => { inView(p); for (let j = i + 1; j < parts.length; j++) { const a = R(p), b = R(parts[j]); if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push('overlap ' + nm(p) + ' / ' + nm(parts[j])); } });
  const chk = document.querySelector('.bd-actions .btn:not([hidden])'); if (chk) { inView(chk); if (R(chk).height < 43.5) out.push('Check/Next under 44px tall'); }
  const read = document.querySelector('.bd-head .read-btn'); if (read) { inView(read); const r = R(read); if (r.width < 43.5 || r.height < 43.5) out.push('Read button under 44px ' + Math.round(r.width) + 'x' + Math.round(r.height)); }
  const within = (e, box, label) => { const r = R(e), b = R(box); if (!(r.left >= b.left - 1.5 && r.right <= b.right + 1.5 && r.top >= b.top - 1.5 && r.bottom <= b.bottom + 1.5)) out.push(label + ' sticks out of its box ' + [r.left, r.top, r.right, r.bottom].map(Math.round) + ' vs ' + [b.left, b.top, b.right, b.bottom].map(Math.round)); };
  const items = [...wrap.querySelectorAll('.bd-item')].filter(vis);
  items.forEach((e) => { inView(e); if (e.classList.contains('bd-pp')) return; const box = e.closest('.bd-plate-items, .bd-counter, .bd-space, .bd-tray'); if (box && !e.classList.contains('bd-pile')) within(e, box, nm(e)); });
  const groups = new Map(); items.forEach((e) => { const k = e.parentElement; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); });
  groups.forEach((list) => { for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const a = R(list[i]), b = R(list[j]); if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) out.push('items overlap ' + nm(list[i])); } });
  // groups: inside the work area, never overlapping each other, content inside the group
  const plates = [...wrap.querySelectorAll('.bd-plate')].filter(vis), work = document.querySelector('.bd-work');
  plates.forEach((p, i) => { within(p, work, nm(p)); for (let j = i + 1; j < plates.length; j++) { const a = R(p), b = R(plates[j]); if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push('groups overlap ' + nm(p) + ' / ' + nm(plates[j])); }
    const pr = R(p); if (p.scrollHeight > p.clientHeight + 2 || p.scrollWidth > p.clientWidth + 2) out.push('group content overflows ' + nm(p) + ' ' + p.scrollWidth + 'x' + p.scrollHeight + ' in ' + p.clientWidth + 'x' + p.clientHeight);
    const nmEl = p.querySelector('.bd-plate-name'); if (nmEl && nmEl.scrollWidth > nmEl.clientWidth + 1) out.push('group name clipped ' + nm(p)); });
  // sizes
  [...wrap.querySelectorAll('.bd-coin')].filter(vis).forEach((e) => { const r = R(e); if (r.width < 43.5 || r.height < 43.5) out.push('coin under 44px ' + Math.round(r.width)); });
  [...wrap.querySelectorAll('.bd-space')].filter(vis).forEach((e) => { const r = R(e); if (r.width < 47.5 || r.height < 47.5) out.push('space under 48px (a 44px piece) ' + Math.round(r.width) + 'x' + Math.round(r.height)); });
  [...wrap.querySelectorAll('.bd-pile')].filter(vis).forEach((e) => { const r = R(e); if (r.width < 43.5 || r.height < 43.5) out.push('pile under 44px'); });
  [...wrap.querySelectorAll('.bd-token')].filter(vis).forEach((e) => { const r = R(e); if (r.width < 27.5 || r.height < 27.5) out.push('item under 28px ' + Math.round(r.width)); const a = getComputedStyle(e, '::after'); if (parseFloat(a.width) < 43.5 || parseFloat(a.height) < 43.5) out.push('item touch area under 44px'); });
  [...wrap.querySelectorAll('*')].filter(vis).forEach((e) => { const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()); if (own && !e.closest('[aria-hidden="true"]') && parseFloat(getComputedStyle(e).fontSize) < 15.9) out.push('text under 16px: ' + e.textContent.slice(0, 30)); });
  [...wrap.querySelectorAll('.bd-instr, .bd-note, .bd-price')].filter(vis).forEach((e) => { if (parseFloat(getComputedStyle(e).fontSize) < 17.9) out.push(nm(e) + ' under 18px'); });
  [...wrap.querySelectorAll('.bd-instr, .bd-note, .btn, .bd-plate-name, .bd-pile-hint, .bd-price, .bd-ghost, .bd-jobchip, .bd-frac')].filter(vis).forEach((e) => { if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + (e.classList.contains('bd-plate-name') ? 4 : 1)) out.push('text clipped in ' + nm(e) + ' ' + e.scrollWidth + 'x' + e.scrollHeight + ' in ' + e.clientWidth + 'x' + e.clientHeight); });
  // pay: the tray holds the six coin stacks in ONE row, the $2 smaller than the $1
  const stacks = [...wrap.querySelectorAll('.bd-stack .bd-coin')].filter(vis);
  if (stacks.length) { const ys = stacks.map((e) => Math.round(R(e).top)); if (Math.max(...ys) - Math.min(...ys) > 6 && innerWidth >= 340) out.push('coin stacks are not in one row ' + ys); const one = stacks.find((e) => e.dataset.cents === '100'), two = stacks.find((e) => e.dataset.cents === '200'); if (one && two && !(R(two).width < R(one).width - 3)) out.push('the $2 is not visibly smaller than the $1'); }
  return out;`;

async function runSmall({ money, coinPlan, splitPlan, listNums, ok, worst }) {
  const PORT = process.env.NQ_BUILD_PHONE_PORT || '8348', CDP = process.env.NQ_BUILD_PHONE_CDP || '9458';
  h2 = await startHarness({ httpPort: PORT, cdpPort: CDP, userData: '/tmp/chrome-nq-build-phone-' + CDP, shotDir: path.join(shotDir, 'phone') });
  const { evalJs, wait, click, dragSel, drag, need, size, nav, send, BASE: B2 } = h2;
  const sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
  const count = (sel) => evalJs(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  const text = (sel) => evalJs(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
  const noteText = () => evalJs(`return (() => { const n = document.querySelector('.bd-note:not([hidden])'); return n ? n.textContent : '' })()`);
  const checkDisabled = () => evalJs(`document.querySelector('[data-act="check"]').disabled`);
  const result = async () => { await wait(`!!document.querySelector('[data-overlay="result"]')`, 'result overlay', 14000); await sleep2(1700); return evalJs(`document.querySelectorAll('.big-stars .anim-pop').length`); };
  const start = async (isl, seed) => { await nav(B2 + `?play=build:${isl}&unlock=1&seed=${seed}`, 450); await wait(`!!document.querySelector('.bd-wrap')`, 'build round'); return evalJs(`JSON.parse(JSON.stringify(SQ.debug.round))`); };
  const coinSel = (c) => `.bd-stack .bd-coin[data-cents="${c}"]`;
  const KIND = ['pay', 'share', 'fraction'];
  async function layout(label, settle = 450) {
    await sleep2(settle);
    const bad = await evalJs(SMALL_LAYOUT_JS);
    ok(bad.length === 0, 'layout ' + label + (bad.length ? ' :: ' + [...new Set(bad)].slice(0, 5).join(' | ') : ''));
  }
  const check = () => click('[data-act="check"]', undefined, 350);
  const next = () => click('[data-act="next"]', undefined, 400);
  const toPlateDrag = async (g, n) => { for (let k = 0; k < n; k++) await dragSel('.bd-items-tray .bd-token', `.bd-plate[data-zone="${g}"]`); };
  const toPlateTap = async (g, n) => { for (let k = 0; k < n; k++) { await click('.bd-items-tray .bd-token', undefined, 60); await click(`.bd-plate[data-zone="${g}"] .bd-plate-name`, undefined, 360); } };
  const freeSpace = () => evalJs(`[...document.querySelectorAll('.bd-space')].findIndex(s=>!s.querySelector('.bd-piece'))`);
  const fillDrag = async (n) => { for (let k = 0; k < n; k++) await dragSel('.bd-pile', `.bd-space[data-space="${await freeSpace()}"]`); };
  const fillTap = async (n) => { for (let k = 0; k < n; k++) await click('.bd-pile', undefined, 120); };
  const plateCount = (g) => count(`.bd-plate[data-zone="${g}"] .bd-token`);
  const trayCount = () => count('.bd-items-tray .bd-token');
  const noteOnScreen = () => evalJs(`return (() => { const n = document.querySelector('.bd-note:not([hidden])'), c = document.querySelector('.bd-actions .btn:not([hidden])'), w = document.querySelector('.bd-work'); if (!n) return 'no note'; const a = n.getBoundingClientRect(), b = c.getBoundingClientRect(), k = w.getBoundingClientRect(); const inV = (r) => r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; if (!inV(a) || !inV(b)) return 'note or button off screen'; if (a.top < k.bottom - 1 && k.top < a.bottom - 1) return 'note covers the work area'; return 'ok' })()`);

  for (const [w, hh] of [[390, 660], [360, 600], [960, 540]]) {
    const sz = `${w}x${hh}`;
    await size(w, hh);
    ok(await (async () => { await nav(B2 + '?unlock=1', 200); return evalJs(`SQ.ui.sizeClass() === ${JSON.stringify(w > hh ? 'short' : 'phone')}`); })(), `${sz}: size class is ${w > hh ? 'short' : 'phone'} and strict touch mode is on (${h2.cur.strict})`);
    for (let isl = 0; isl < 3; isl++) {
      const tag = `${sz} island ${isl}`;
      /* ---- perfect run, real touch drags ---- */
      let round = await start(isl, 7);
      const [pay, share, fr] = round.jobs, plan = coinPlan(pay.price, pay.coins);
      await layout(`${tag} pay fresh`);
      // a drag probe: the coin follows the finger and nothing scrolls
      {
        const a = await need(coinSel(plan[0])), b = await need('.bd-counter'), mid = { x: a.x + (b.x - a.x) * 0.7, y: a.y + (b.y - a.y) * 0.7 };
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
        for (let s = 1; s <= 9; s++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + (mid.x - a.x) * s / 9, y: a.y + (mid.y - a.y) * s / 9 }] }); await sleep2(16); }
        const probe = await evalJs(`return (() => { const c = document.querySelector('.bd-coin.is-dragging'); if (!c) return null; const r = c.getBoundingClientRect(); const rb = document.querySelector('.round-body'); return { cx: r.x + r.width / 2, cy: r.y + r.height / 2, over: !!document.querySelector('.bd-counter.is-over'), scroll: window.scrollY + document.scrollingElement.scrollTop + rb.scrollTop + (document.querySelector('.screen')?.scrollTop || 0) } })()`);
        ok(probe && Math.abs(probe.cx - mid.x) < 8 && Math.abs(probe.cy - mid.y) < 8, `${tag}: the dragged coin follows the finger (${probe ? Math.round(probe.cx - mid.x) + ',' + Math.round(probe.cy - mid.y) : 'no drag'})`);
        ok(probe && probe.over && probe.scroll === 0, `${tag}: the counter lights up under the finger and nothing scrolled during the drag`);
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep2(400);
        ok((await count('.bd-counter .bd-coin')) === 1, `${tag}: the coin drops where the finger is released`);
        await dragSel('.bd-counter .bd-coin', '.bd-coins'); await sleep2(100);   // take it off again
        ok((await count('.bd-counter .bd-coin')) === 0, `${tag}: dragging the coin back to the tray takes it off`);
      }
      for (const c of plan) await dragSel(coinSel(c), '.bd-counter');
      await layout(`${tag} pay built`);
      await check();
      ok((await text('.bd-note.is-win')) === plan.map(money).join(' + ') + ' = ' + money(pay.price), `${tag}: pay success line`);
      ok((await noteOnScreen()) === 'ok', `${tag}: the success line is on screen, off the work area, with Check/Next visible`);
      await layout(`${tag} pay solved`, 1200);
      await next();
      ok((await trayCount()) === share.total, `${tag}: all ${share.total} items start in the tray, all visible`);
      await layout(`${tag} share fresh`);
      for (let g = 0; g < share.groups; g++) await toPlateDrag(g, share.perGroup);
      ok((await trayCount()) === share.spare, `${tag}: ${share.spare} left in the tray`);
      await layout(`${tag} share built`);
      await check();
      const expectShare = share.total + ' ÷ ' + share.groups + ' = ' + share.perGroup + (share.spare ? ' and ' + share.spare + ' left over' : '');
      ok((await text('.bd-note.is-win')) === expectShare, `${tag}: share success line "${expectShare}"`);
      await layout(`${tag} share solved`, 1200);
      await next();
      await layout(`${tag} fraction fresh`);
      await fillDrag(fr.need);
      await layout(`${tag} fraction built`);
      await check();
      ok((await text('.bd-note.is-win')) === `${fr.num}/${fr.den} of ${fr.spaces} is ${fr.need}`, `${tag}: fraction success line`);
      await layout(`${tag} fraction solved`, 1200);
      await next();
      ok((await result()) === 3, `${tag}: a perfect run by real touch drags earns 3 stars`);

      /* ---- run with a wrong Check first on every job ---- */
      round = await start(isl, 7);
      const wrongPlan = plan.length > 1 ? plan.slice(0, -1) : plan.concat([5]), wrongTotal = wrongPlan.reduce((a, b) => a + b, 0);
      for (const c of wrongPlan) await dragSel(coinSel(c), '.bd-counter');
      await check();
      let n1 = await noteText();
      ok(n1.includes('That makes ' + money(wrongTotal)) && (wrongTotal < pay.price ? n1.includes('You need ' + money(pay.price)) : n1.includes('too much')), `${tag}: the pay note states the real total (${money(wrongTotal)}): "${n1}"`);
      ok((await noteOnScreen()) === 'ok' && (await checkDisabled()), `${tag}: the pay note is on screen without covering the work area; Check waits for a change`);
      await layout(`${tag} pay wrong`, 300);
      if (isl === 2) {
        while ((await count('.bd-counter .bd-coin')) > 0) await click('.bd-counter .bd-coin', undefined, 120);
        const sp = splitPlan(plan); for (const c of sp) await dragSel(coinSel(c), '.bd-counter');
        await check(); n1 = await noteText();
        ok(n1.includes(`That is ${money(pay.price)}, but you used ${sp.length} coins`) && n1.includes('Try bigger coins'), `${tag}: right total but too many coins: "${n1}"`);
        await layout(`${tag} pay too many`, 300);
        while ((await count('.bd-counter .bd-coin')) > 0) await click('.bd-counter .bd-coin', undefined, 120);
        for (const c of plan) await dragSel(coinSel(c), '.bd-counter');
      } else if (plan.length > 1) await dragSel(coinSel(plan[plan.length - 1]), '.bd-counter');
      else await click('.bd-counter .bd-c5', undefined, 150);
      await check();
      ok(await evalJs(`!!document.querySelector('.bd-note.is-win')`), `${tag}: pay is right after fixing it`);
      await next();
      // share: items back and forth, then a wrong check that names what is there now
      await toPlateDrag(0, 1);
      await dragSel('.bd-plate[data-zone="0"] .bd-token', '.bd-items-tray');
      ok((await plateCount(0)) === 0 && (await trayCount()) === share.total, `${tag}: an item dragged from a group back to the tray returns`);
      if (isl === 0) {
        for (let g = 0; g < share.groups; g++) await toPlateDrag(g, share.perGroup - 1);
        await check(); const n3 = await noteText();
        ok(n3.includes(`There are still ${share.groups} ${share.itemNamePlural} in the tray`), `${tag}: leftovers note: "${n3}"`);
        await layout(`${tag} share wrong`, 300);
        for (let g = 0; g < share.groups; g++) await toPlateDrag(g, 1);
      } else {
        await toPlateDrag(0, 1 + share.perGroup);   // one extra in the first group, one short in the last
        for (let g = 1; g < share.groups - 1; g++) await toPlateDrag(g, share.perGroup);
        await toPlateDrag(share.groups - 1, share.perGroup - 1);
        const counts = []; for (let g = 0; g < share.groups; g++) counts.push(await plateCount(g));
        await check(); const n3 = await noteText();
        ok(n3 === `The ${share.groupNamePlural} have ${listNums(counts)}. Fair means the same on every ${share.groupName}.`, `${tag}: unfair note lists the real counts (${counts}): "${n3}"`);
        ok((await noteOnScreen()) === 'ok', `${tag}: the share note is on screen without covering the work area`);
        await layout(`${tag} share wrong`, 300);
        await dragSel('.bd-plate[data-zone="0"] .bd-token', `.bd-plate[data-zone="${share.groups - 1}"]`);
        ok((await plateCount(0)) === share.perGroup && (await plateCount(share.groups - 1)) === share.perGroup, `${tag}: an item moves from one group to another`);
      }
      await check();
      ok(await evalJs(`!!document.querySelector('.bd-note.is-win')`), `${tag}: share is right after fixing it`);
      await next();
      // fraction
      const wrongN = fr.need > 1 ? fr.need - 1 : fr.need + 1;
      await fillDrag(wrongN);
      await check(); const n4 = await noteText();
      ok(n4.includes(`You filled ${wrongN} of ${fr.spaces} spaces.`), `${tag}: fraction note states what is filled: "${n4}"`);
      ok((await noteOnScreen()) === 'ok', `${tag}: the fraction note is on screen without covering the work area`);
      await layout(`${tag} fraction wrong`, 300);
      if (wrongN > fr.need) { await dragSel('.bd-space .bd-piece', '.bd-pilezone'); } else await fillDrag(1);
      await check();
      ok(await evalJs(`!!document.querySelector('.bd-note.is-win')`), `${tag}: fraction is right after fixing it`);
      await next();
      ok((await result()) === 1, `${tag}: a run with a wrong Check on every job earns 1 star`);
    }

    /* ---- one whole round by taps only ---- */
    {
      const tag = `${sz} taps only`;
      const round = await start(1, 9);
      for (const job of round.jobs) {
        if (job.kind === 'pay') for (const c of coinPlan(job.price, job.coins)) await click(coinSel(c), undefined, 120);
        else if (job.kind === 'share') { for (let g = 0; g < job.groups; g++) await toPlateTap(g, job.perGroup); }
        else await fillTap(job.need);
        await check();
        ok(await evalJs(`!!document.querySelector('.bd-note.is-win')`), `${tag}: ${job.kind} solved by taps alone`);
        await next();
      }
      ok((await result()) === 3, `${tag}: a whole round by taps alone earns 3 stars`);
    }
    // the crowded worst cases, by taps (12 coins, all 24 items in one group, every space)
    {
      const r = await start(2, worst.share24in5);
      for (const c of coinPlan(r.jobs[0].price, r.jobs[0].coins)) await click(coinSel(c), undefined, 100);
      await check(); await next();
      await toPlateTap(0, r.jobs[1].total);
      ok((await plateCount(0)) === r.jobs[1].total, `${sz}: all ${r.jobs[1].total} items can be piled into one group`);
      await layout(`${sz} island 2 share 24 into 5, all in one group`);
      const r2 = await start(1, 4);
      for (let k = 0; k < 12; k++) await click(coinSel(50), undefined, 80);
      ok((await count('.bd-counter .bd-coin')) === 12, `${sz}: twelve coins sit on the counter`);
      await layout(`${sz} pay 12 coins on the counter`);
      await click(coinSel(20), undefined, 120);
      ok((await count('.bd-counter .bd-coin')) === 12, `${sz}: a 13th coin is refused`);
      const r3 = await start(2, worst.frac12);
      for (const j of [0, 1]) { const job = r3.jobs[j]; if (job.kind === 'pay') for (const c of coinPlan(job.price, job.coins)) await click(coinSel(c), undefined, 100); else for (let g = 0; g < job.groups; g++) await toPlateTap(g, job.perGroup); await check(); await next(); }
      await fillTap(r3.jobs[2].spaces);
      await layout(`${sz} fraction with all ${r3.jobs[2].spaces} spaces filled`);
      ok(await evalJs(`return [...document.querySelectorAll('.bd-space')].every((s) => { const r = s.getBoundingClientRect(); return r.width >= 47.5 && r.height >= 47.5; })`), `${sz}: every one of the ${r3.jobs[2].spaces} spaces is at least 48px`);
    }
  }

  // emergency size: scrolling allowed, but every job can be completed by taps alone
  await size(320, 500, { strict: false });
  {
    const round = await start(2, worst.share24in5);
    for (const job of round.jobs) {
      if (job.kind === 'pay') for (const c of coinPlan(job.price, job.coins)) await click(coinSel(c), undefined, 120);
      else if (job.kind === 'share') for (let g = 0; g < job.groups; g++) await toPlateTap(g, job.perGroup);
      else await fillTap(job.need);
      await check();
      ok(await evalJs(`!!document.querySelector('.bd-note.is-win')`), `320x500: ${job.kind} can be completed by taps alone`);
      await next();
    }
    ok((await result()) === 3, '320x500: a whole round by taps alone earns 3 stars');
  }
  ok(h2.problems.length === 0, 'phone runs: zero console errors and failed requests' + (h2.problems.length ? ': ' + [...new Set(h2.problems)].slice(0, 3).join(' | ') : ''));
}

main().catch((e) => { console.log('ERROR ' + e.message); failures++; }).finally(() => { cleanup(); process.exit(failures ? 1 : 0); });
