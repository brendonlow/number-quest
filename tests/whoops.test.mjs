// Whoops! Robot browser test. Run: node tests/whoops.test.mjs
// Starts its own static server and headless Chrome (CDP) on reserved ports, and kills only those.
// Ports: SQ_WHOOPS_PORT / SQ_WHOOPS_CDP (default 8343 / 9453).
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(here, '..');
const shotDir = path.resolve(here, '../.shots');
const HTTP_PORT = process.env.SQ_WHOOPS_PORT || '8343';
const CDP_PORT = process.env.SQ_WHOOPS_CDP || '9453';
const BASE = `http://127.0.0.1:${HTTP_PORT}/`;
mkdirSync(shotDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', HTTP_PORT, '--bind', '127.0.0.1'], { cwd: siteDir, stdio: 'ignore' });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, '--no-first-run', '--mute-audio',
  '--user-data-dir=/tmp/chrome-nq-whoops', '--window-size=1024,768'], { stdio: 'ignore' });

let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };
const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} };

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
    if (d.method === 'Runtime.exceptionThrown') problems.push('exception: ' + JSON.stringify(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'log' && d.params.args[0]?.value === 'OUT') console.log('  ' + d.params.args.map((a) => a.value).join(' '));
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
    if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };
  const wait = async (expr, label, ms = 8000) => {
    const t = Date.now();
    while (Date.now() - t < ms) { if (await evalJs(expr)) return true; await sleep(100); }
    throw new Error('timeout waiting for ' + label);
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(shotDir, name), Buffer.from(r.data, 'base64'));
  };
  const nav = async (url) => { await send('Page.navigate', { url }); await sleep(300); await wait(`document.readyState==='complete' && !!document.querySelector('.screen')`, 'load ' + url); await sleep(500); };
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
  // real touch input: a finger tap (touchStart/touchEnd), which the browser turns into the click
  const touch = async (rect) => {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rect.x, y: rect.y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(140);
  };
  const click = async (sel, exact) => {
    const ex = JSON.stringify(exact ?? null);
    const rect = await evalJs(`const els=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(e=>${ex}===null||e.dataset.val===${ex}||e.textContent.trim()===${ex}); const e=els[0]; if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}`);
    if (!rect) throw new Error('click target not found: ' + sel + ' ' + (exact ?? ''));
    await touch(rect);
  };
  const card = (i) => `.wr-line[data-i="${i}"]`;

  // Layout + size rules for the whole game area at the current viewport.
  // Measure only once every finite animation and transition has finished. A screen fades in with transform: scale(.985) for 300 ms (.screen in
  // base.css), and getBoundingClientRect() includes the transform: the 56px Read it to me button measures 55.2px during that time, so a slow or
  // busy machine (or a late first frame) could catch it mid-animation and fail "tap target 55px". Waiting for the animations is the principled fix.
  const settle = (label) => wait(`return document.getAnimations().every((a) => { const t = a.effect && a.effect.getComputedTiming(); return !t || !isFinite(t.endTime) || a.playState === 'finished' || a.playState === 'idle'; })`, 'animations to finish before measuring ' + label, 8000);
  async function layout(label) {
    await settle(label);
    const res = await evalJs(`
      const problems = [];
      const body = document.querySelector('.round-body');
      if (!body) return ['no round body'];
      const vw = innerWidth, vh = innerHeight;
      const inScroll = (e) => !!e.closest('.sq-scroll');
      const all = [...body.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height && !e.closest('.nudge') && !inScroll(e); });
      all.forEach(e => { const r = e.getBoundingClientRect(); if (r.left < -1 || r.right > vw + 1 || r.top < -1 || r.bottom > vh + 1) problems.push('off screen: ' + e.className + ' ' + Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.right) + ',' + Math.round(r.bottom)); });
      if (body.scrollHeight > body.clientHeight + 2 || body.scrollWidth > body.clientWidth + 2) problems.push('round body scrolls ' + body.scrollHeight + '/' + body.clientHeight);
      if (document.documentElement.scrollWidth > vw) problems.push('page scrolls sideways');
      // clipping: nothing may be wider/taller than its box (the bubble may scroll, but must not need to)
      const clipSel = '.wr-line, .wr-text, .wr-dock, .wr-count, .wr-opt, .wr-fix-line, .wr-idle, .btn, .wr-badge, .wr-say-scroll';
      [...body.querySelectorAll(clipSel)].forEach(e => { if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) problems.push('clipped: ' + e.className + ' ' + e.scrollWidth + 'x' + e.scrollHeight + ' in ' + e.clientWidth + 'x' + e.clientHeight); });
      // overlap between the blocks a child sees (siblings, never nested)
      const blocks = [...body.querySelectorAll('.wr-bolt, .wr-say, .wr-count, .wr-side .read-btn, .wr-line, .wr-dock')];
      for (let a = 0; a < blocks.length; a++) for (let b = a + 1; b < blocks.length; b++) {
        const A = blocks[a].getBoundingClientRect(), B = blocks[b].getBoundingClientRect();
        const w = Math.min(A.right, B.right) - Math.max(A.left, B.left), h = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
        if (w > 1.5 && h > 1.5) problems.push('overlap: ' + blocks[a].className + ' / ' + blocks[b].className);
      }
      const inner = [...body.querySelectorAll('.wr-opt, .wr-fix-head .read-btn, .wr-fix-line')];
      for (let a = 0; a < inner.length; a++) for (let b = a + 1; b < inner.length; b++) {
        const A = inner[a].getBoundingClientRect(), B = inner[b].getBoundingClientRect();
        const w = Math.min(A.right, B.right) - Math.max(A.left, B.left), h = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
        if (w > 1.5 && h > 1.5) problems.push('overlap: ' + inner[a].className + ' / ' + inner[b].className);
      }
      // fonts: nothing under 18px; lines, questions, options 22px or more
      [...body.querySelectorAll('*')].filter(e => e.childNodes && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && !e.closest('.nudge')).forEach(e => {
        const fs = parseFloat(getComputedStyle(e).fontSize), big = e.closest('.wr-text, .wr-opt, .wr-fix-line, .wr-idle');
        if (fs < 17.95) problems.push('font ' + fs + ' < 18: ' + e.className + ' "' + e.textContent.slice(0, 20) + '"');
        if (big && fs < 21.95) problems.push('font ' + fs + ' < 22: ' + e.className + ' "' + e.textContent.slice(0, 20) + '"');
      });
      // tap targets
      [...body.querySelectorAll('button')].forEach(e => { const r = e.getBoundingClientRect(); if (r.width && r.height < 55.5) problems.push('tap target ' + Math.round(r.height) + 'px: ' + e.className); });
      return problems;`);
    ok(res.length === 0, 'layout ok: ' + label + (res.length ? ' :: ' + res.slice(0, 6).join(' | ') : ''));
  }

  await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true }); await send('Page.enable'); await send('Log.enable');
  await size(1024, 650);
  const url = (i, seed, wide) => `${BASE}?play=whoops:${i}&unlock=1&seed=${seed}${wide ? '&widefont=1' : ''}`;
  const roundNow = () => evalJs(`JSON.parse(JSON.stringify(SQ.debug.round))`);
  const stars = () => evalJs(`document.querySelectorAll('[data-overlay="result"] .big-stars span:not(.is-empty)').length`);
  const waitResult = async (label) => { await wait(`!!document.querySelector('[data-overlay="result"]')`, 'result ' + label, 9000); await sleep(200); };
  const counter = () => evalJs(`document.querySelector('.wr-count').textContent.replace(/\\s+/g, ' ').trim()`);
  const lineIdx = (R, wrong) => R.lines.map((l, i) => [l, i]).filter(([l]) => l.wrong === wrong).map(([, i]) => i);
  const SHOTS = [];
  const snap = async (name) => { await shot(name); SHOTS.push(name); };

  /* ---------- data + different numbers per seed ---------- */
  for (let i = 0; i < 3; i++) {
    await nav(url(i, 7)); const a = await roundNow();
    await nav(url(i, 8)); const b = await roundNow();
    ok(JSON.stringify(a.lines) !== JSON.stringify(b.lines), `island ${i}: two seeds give different numbers`);
    await nav(url(i, 7)); const a2 = await roundNow();
    ok(JSON.stringify(a.lines) === JSON.stringify(a2.lines), `island ${i}: same seed gives the same round`);
    ok(a.lines.length === 6 && a.lines.filter((l) => l.wrong).length === 3, `island ${i}: 6 lines, exactly 3 wrong`);
  }

  /* ---------- a perfect run, then a run with deliberate misses, on every island ---------- */
  async function perfect(i, seed, shots) {
    await nav(url(i, seed));
    const R = await roundNow();
    const wrongs = lineIdx(R, true), rights = lineIdx(R, false);
    ok(await evalJs(`document.querySelectorAll('.wr-line').length===6 && document.querySelector('.wr-say').textContent.includes('3 whoopsies') && document.querySelector('.wr-dock').textContent.includes('Tap a line')`), `whoops ${i}: Bolt, bubble, six lines and the prompt`);
    ok((await counter()) === 'Whoopsies fixed: 0 / 3', `whoops ${i}: counter starts at 0 / 3`);
    ok(await evalJs(`[...document.querySelectorAll('.wr-line .wr-text')].every((t,k)=>t.textContent===${JSON.stringify(R.lines.map((l) => l.before + l.shown + l.after))}[k])`), `whoops ${i}: lines show Bolt's working`);
    ok(await evalJs(`!!document.querySelector('.round-progress') && document.querySelector('.round-progress').textContent.includes('0 of 3 whoopsies fixed')`), `whoops ${i}: progress chip`);
    await click('.read-btn'); await click('.read-btn'); // read-aloud buttons do not break anything
    if (shots) { await sleep(500); await snap(`whoops-${i}-fresh.png`); await layout(`island ${i} fresh`); }
    for (let k = 0; k < 3; k++) {
      const L = R.lines[wrongs[k]];
      await click(card(wrongs[k]));
      const opts = await evalJs(`[...document.querySelectorAll('.wr-opt')].map(b=>b.textContent.trim())`);
      ok(opts.length === 3 && opts.includes(L.right) && !opts.includes(L.shown) && L.others.every((o) => opts.includes(o)), `whoops ${i} wrong line ${k}: fix picker offers the right value plus 2 others, not Bolt's`);
      ok(await evalJs(`document.querySelector(${JSON.stringify(card(wrongs[k]))}).classList.contains('is-selected') && document.querySelector('.wr-fix-q').textContent==='What should it be?' && !!document.querySelector('.wr-blank')`), `whoops ${i}: tapped line is highlighted, picker asks the question`);
      ok(await evalJs(`document.querySelector(${JSON.stringify(card(wrongs[k]))}).getBoundingClientRect().bottom <= document.querySelector('.wr-dock').getBoundingClientRect().top + 1`), `whoops ${i}: picker does not cover the tapped line`);
      if (shots && k === 0) { await sleep(560); await snap(`whoops-${i}-fix.png`); await layout(`island ${i} fix open`); }
      await click('.wr-opt', L.right);
      ok(await evalJs(`const c=document.querySelector(${JSON.stringify(card(wrongs[k]))}); return c.classList.contains('is-fixed') && c.textContent.includes('fixed ✓') && c.querySelector('.wr-old').textContent===${JSON.stringify(L.shown)} && c.querySelector('.wr-new').textContent===${JSON.stringify(L.right)}`), `whoops ${i} fix ${k}: line rewritten with the right value and a tick`);
      ok((await counter()) === `Whoopsies fixed: ${k + 1} / 3`, `whoops ${i}: counter ${k + 1} / 3`);
      ok(await evalJs(`document.querySelector('.round-progress').textContent.includes('${k + 1} of 3 whoopsies fixed')`), `whoops ${i}: progress chip ${k + 1} of 3`);
      if (k < 2) ok(await evalJs(`document.querySelector('.wr-say').textContent.includes('Thank')`), `whoops ${i}: Bolt says thanks`);
    }
    ok(await evalJs(`${JSON.stringify(rights)}.every(i=>document.querySelector('.wr-line[data-i="'+i+'"]').textContent.includes('right ✓'))`), `whoops ${i}: remaining right lines get ticks`);
    ok(await evalJs(`document.querySelector('.wr-say').textContent.includes('Hooray') && !document.querySelector('.wr-party').hidden`), `whoops ${i}: Bolt celebrates`);
    await sleep(560);
    if (shots) { await snap(`whoops-${i}-done.png`); await layout(`island ${i} all fixed`); }
    await waitResult(`whoops ${i}`);
    const s = await stars();
    ok(s === 3, `whoops ${i} perfect: 3 stars (got ${s})`);
  }

  async function misses(i, seed) {
    await nav(url(i, seed));
    const R = await roundNow();
    const wrongs = lineIdx(R, true), rights = lineIdx(R, false);
    // 1. tap a line that is actually right
    await click(card(rights[0]));
    ok(await evalJs(`!!document.querySelector('.nudge') && document.querySelector('.nudge').textContent.includes('That one is right!')`), `whoops ${i}: tapping a right line nudges kindly`);
    ok(await evalJs(`const c=document.querySelector(${JSON.stringify(card(rights[0]))}); return c.classList.contains('is-checked') && c.textContent.includes('checked ✓')`), `whoops ${i}: right line gets "checked ✓"`);
    ok(await evalJs(`document.querySelector('.wr-say').textContent.includes(${JSON.stringify(R.lines[rights[0]].why)})`), `whoops ${i}: Bolt shows why it is right`);
    ok((await counter()) === 'Whoopsies fixed: 0 / 3', `whoops ${i}: a right line does not move the counter`);
    await click(card(rights[0])); // tapping it again must not count again
    // 2. open a wrong line and pick a wrong option
    const L0 = R.lines[wrongs[0]];
    await click(card(wrongs[0]));
    await click('.wr-opt', L0.others[0]);
    ok(await evalJs(`!!document.querySelector('.nudge') && document.querySelector('.nudge').textContent.includes('Not quite')`), `whoops ${i}: wrong pick nudges with the hint`);
    ok(await evalJs(`document.querySelector('.wr-say').textContent.includes(${JSON.stringify(L0.hint)})`), `whoops ${i}: Bolt repeats the hint`);
    await sleep(600);
    ok(await evalJs(`[...document.querySelectorAll('.wr-opt')].some(b=>b.dataset.val===${JSON.stringify(L0.others[0])} && b.disabled)`), `whoops ${i}: wrong option dims`);
    if (i === 1) { await sleep(300); await snap(`whoops-${i}-miss.png`); await layout(`island ${i} after a miss`); }
    ok(await evalJs(`document.querySelectorAll('.wr-opt:not(:disabled)').length===2`), `whoops ${i}: play continues, 2 options left`);
    await click('.wr-opt', L0.right);
    for (const w of wrongs.slice(1)) { await click(card(w)); await click('.wr-opt', R.lines[w].right); }
    await waitResult(`whoops ${i} misses`);
    const s = await stars();
    ok(s === 2, `whoops ${i} with 2 misses: 2 stars (got ${s})`);
  }

  for (let i = 0; i < 3; i++) { await perfect(i, 7, true); await misses(i, 9); }
  // three or more misses: one star
  {
    await nav(url(0, 11)); const R = await roundNow(); const rights = lineIdx(R, false), wrongs = lineIdx(R, true);
    for (const r of rights) await click(card(r));
    for (const w of wrongs) { await click(card(w)); await click('.wr-opt', R.lines[w].right); }
    await waitResult('three misses');
    const s = await stars();
    ok(s === 1, `whoops 0 with 3 right lines tapped: 1 star (got ${s})`);
  }

  /* ---------- portrait screenshots of the main states ---------- */
  await size(768, 900);
  for (let i = 0; i < 3; i++) {
    await nav(url(i, 7)); const R = await roundNow(); const wrongs = lineIdx(R, true), rights = lineIdx(R, false);
    await snap(`whoops-${i}-fresh-portrait.png`);
    await click(card(wrongs[0])); await sleep(560); await snap(`whoops-${i}-fix-portrait.png`);
    await click('.wr-opt', R.lines[wrongs[0]].right);
    await click(card(rights[0])); await sleep(560); await snap(`whoops-${i}-checked-portrait.png`);
    for (const w of wrongs.slice(1)) { await click(card(w)); await click('.wr-opt', R.lines[w].right); }
    await sleep(560); await snap(`whoops-${i}-done-portrait.png`);
    await waitResult(`portrait ${i}`);
  }
  await size(1024, 650);
  for (let i = 0; i < 3; i++) {
    await nav(url(i, 7)); const R = await roundNow(); const wrongs = lineIdx(R, true), rights = lineIdx(R, false);
    await click(card(rights[0])); await sleep(560); await snap(`whoops-${i}-checked.png`);
  }

  /* ---------- fit, fonts and tap targets at every viewport, with and without ?widefont=1 ---------- */
  const VIEWS = [[1024, 650, [7, 21, 33, 45]], [1133, 640, [7, 21]], [1366, 900, [7]], [768, 900, [7, 21, 33, 45]], [744, 1010, [7]]];
  for (const [w, h, seeds] of VIEWS) {
    await size(w, h);
    for (const wide of [false, true]) {
      for (let i = 0; i < 3; i++) {
        for (const seed of seeds) {
          await nav(url(i, seed, wide));
          const R = await roundNow(); const wrongs = lineIdx(R, true), rights = lineIdx(R, false);
          const tag = `${w}x${h}${wide ? ' widefont' : ''} island ${i} seed ${seed}`;
          await layout(`${tag} fresh`);
          for (const k of wrongs) { await click(card(k)); await sleep(560); await layout(`${tag} fix line ${k}`); }
          await click(card(rights[0])); await sleep(560); await layout(`${tag} right line tapped`);
          await click(card(wrongs[0])); await click('.wr-opt', R.lines[wrongs[0]].others[0]); await sleep(500); await layout(`${tag} after a miss`);
          for (const k of wrongs) { if (await evalJs(`!document.querySelector(${JSON.stringify(card(k))}).classList.contains('is-fixed')`)) { if (await evalJs(`document.querySelector('.wr-fix-line')===null || !document.querySelector(${JSON.stringify(card(k))}).classList.contains('is-selected')`)) await click(card(k)); await click('.wr-opt', R.lines[k].right); } }
          await sleep(560); await layout(`${tag} all fixed`);
          await waitResult(tag);
        }
      }
    }
  }

  /* ---------- phone and short runs: touch, device scale factor 2, STRICT taps (second Chrome on SQ_WHOOPS_PHONE_PORT / SQ_WHOOPS_PHONE_CDP, default 8383 / 9483) ---------- */
  await phoneRuns();

  ok(problems.length === 0, 'zero console errors and failed requests' + (problems.length ? ': ' + problems.join(' | ') : ''));
  writeFileSync(path.join(shotDir, 'whoops-index.md'), '# Whoops! Robot screenshots (Number Quest)\n\n' + SHOTS.map((s) => `- ${path.join(shotDir, s)}: ${s.replace('whoops-', '').replace('.png', '').replace(/-/g, ' ')}`).join('\n') + '\n');
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  ws.close();
}


/* A perfect round and a round with misses on every island at 390x660, 360x600 and 960x540, by real touch taps only (the harness's strict mode asserts
   every target is on screen and is what a finger would hit, and never scrolls programmatically). Optional screenshots of five states at five sizes
   into SQ_WHOOPS_SHOTS (a folder), named <w>x<h>-whoops-<state>.png. */
async function phoneRuns() {
  const { startHarness } = await import('./lib/harness.mjs');
  const h = await startHarness({ httpPort: process.env.SQ_WHOOPS_PHONE_PORT || '8383', cdpPort: process.env.SQ_WHOOPS_PHONE_CDP || '9483', userData: '/tmp/chrome-nq-whoops-phone', shotDir: path.join(shotDir, 'phone') });
  const { BASE, evalJs, wait, click, size, nav } = h;
  const url = (i, seed) => `${BASE}?play=whoops:${i}&unlock=1&seed=${seed}`;
  const card = (i) => `.wr-line[data-i="${i}"]`;
  const roundNow = () => evalJs(`JSON.parse(JSON.stringify(SQ.debug.round))`);
  const idx = (R, wrong) => R.lines.map((l, i) => [l, i]).filter(([l]) => l.wrong === wrong).map(([, i]) => i);
  const stars = () => evalJs(`document.querySelectorAll('[data-overlay="result"] .big-stars span:not(.is-empty)').length`);
  const result = async (label) => { await wait(`!!document.querySelector('[data-overlay="result"]')`, 'result ' + label, 9000); await sleep(200); };
  const counter = () => evalJs(`document.querySelector('.wr-count').textContent.replace(/\\s+/g, ' ').trim()`);
  const nudgeUp = () => evalJs(`!!document.querySelector('.nudge-bubble')`);
  const nudgeText = () => evalJs(`document.querySelector('.nudge-bubble') ? document.querySelector('.nudge-bubble').textContent : ''`);
  // a child taps the nudge away when it is in the way
  const dismiss = async () => { if (h.cur.cls === 'phone' && await nudgeUp()) {   // on a short screen the nudge sits in the top bar, clear of the game
     await click('.nudge-bubble'); await sleep(450); } };
  const tapLine = async (i) => { await dismiss(); await click(card(i)); };
  console.log('\nPhone runs: touch, strict taps');
  try {
    for (const [w, hh] of [[390, 660], [360, 600], [960, 540]]) {
      await size(w, hh);
      ok(h.cur.strict, `${w}x${hh}: strict mode is on`);
      for (let i = 0; i < 3; i++) {
        const tag = `${w}x${hh} island ${i}`;
        // perfect round
        await nav(url(i, 7));
        let R = await roundNow(); let wr = idx(R, true), rt = idx(R, false);
        await click('.read-btn'); await click('.read-btn');
        for (let k = 0; k < 3; k++) {
          await tapLine(wr[k]);
          ok(await evalJs(`const c=document.querySelector(${JSON.stringify(card(wr[k]))}).getBoundingClientRect(), d=document.querySelector('.wr-dock').getBoundingClientRect(); return c.bottom <= d.top + 1`), `${tag} perfect: picker does not cover line ${wr[k]}`);
          await click('.wr-opt', R.lines[wr[k]].right);
          ok((await counter()) === `Whoopsies fixed: ${k + 1} / 3`, `${tag} perfect: counter ${k + 1} / 3`);
        }
        await result(tag + ' perfect');
        let s = await stars(); ok(s === 3, `${tag} perfect: 3 stars (got ${s})`);
        // a round with misses: a right line tapped, then a wrong fix option, then play on
        await nav(url(i, 9));
        R = await roundNow(); wr = idx(R, true); rt = idx(R, false);
        await tapLine(rt[0]);
        ok(await nudgeUp() && (await nudgeText()).includes('That one is right!'), `${tag} misses: tapping a right line shows the nudge`);
        ok(await evalJs(`document.querySelector(${JSON.stringify(card(rt[0]))}).textContent.includes('checked ✓')`), `${tag} misses: right line is marked checked`);
        await tapLine(wr[0]);
        await click('.wr-opt', R.lines[wr[0]].others[0]);
        ok(await nudgeUp() && (await nudgeText()).includes('Not quite'), `${tag} misses: a wrong option shows the nudge`);
        await sleep(600);
        ok(await evalJs(`document.querySelectorAll('.wr-opt:not(:disabled)').length === 2`), `${tag} misses: play continues with 2 options left`);
        await dismiss();
        await click('.wr-opt', R.lines[wr[0]].right);
        for (const k of wr.slice(1)) { await tapLine(k); await click('.wr-opt', R.lines[k].right); }
        await result(tag + ' misses');
        s = await stars(); ok(s === 2, `${tag} with 2 misses: 2 stars (got ${s})`);
      }
    }
    ok(h.problems.length === 0, 'phone runs: zero console errors and failed requests' + (h.problems.length ? ': ' + h.problems.join(' | ') : ''));

    if (process.env.SQ_WHOOPS_SHOTS) {
      const dir = path.resolve(process.env.SQ_WHOOPS_SHOTS);
      mkdirSync(dir, { recursive: true });
      for (const [w, hh] of [[390, 660], [360, 600], [320, 500], [960, 540], [600, 900]]) {
        await size(w, hh); h.setStrict(false);
        const name = (st) => `${w}x${hh}-whoops-${st}.png`;
        const sh = async (st) => { await sleep(700); await h.shot(name(st), dir); };
        await nav(url(1, 7)); let R = await roundNow(); let wr = idx(R, true), rt = idx(R, false);
        await sh('fresh');
        await dismiss(); await click(card(wr[0])); await sh('fix-first');
        let sd = 7; for (; sd < 60; sd++) { await nav(url(1, sd)); R = await roundNow(); if (R.lines[5].wrong) break; }   // a round whose LAST line is a whoopsy
        await dismiss(); await click(card(5)); await sh('fix-last');
        await nav(url(1, 7)); R = await roundNow(); wr = idx(R, true); rt = idx(R, false);
        await dismiss(); await click(card(rt[0])); await sh('right-tapped');
        await nav(url(1, 7)); await dismiss();
        for (const k of wr) { await click(card(k)); await click('.wr-opt', R.lines[k].right); }
        await sh('all-fixed');
        h.setStrict(true);
      }
    }
  } catch (e) { ok(false, 'phone runs crashed: ' + e.message); } finally { h.cleanup(); }
}

main().catch((e) => { console.log('ERROR ' + e.message); failures++; }).finally(() => { cleanup(); process.exit(failures ? 1 : 0); });
