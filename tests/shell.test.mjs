// Number Quest shell test. Run: node tests/shell.test.mjs
// Starts its own static server and headless Chrome (CDP), and kills only those. Phase 1 is the iPad-size shell test; phase 2 (a second Chrome on
// SQ_PHONE_PORT / SQ_PHONE_CDP, default 8321 / 9434) is the phone run: 390x660 with touch, device scale factor 2 and STRICT taps (every
// tap and drag asserts its target is on screen and is what a finger would hit), then touch-swipe scrolling at 320x500 and the rotate card.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(here, '..');
const shotDir = path.resolve(here, '../.shots');
const HTTP_PORT = process.env.SQ_PORT || '8320';
const CDP_PORT = process.env.SQ_CDP || '9433';
const BASE = `http://127.0.0.1:${HTTP_PORT}/`;
mkdirSync(shotDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', HTTP_PORT, '--bind', '127.0.0.1'], { cwd: siteDir, stdio: 'ignore' });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, '--no-first-run', '--mute-audio',
  '--user-data-dir=/tmp/chrome-nq-shell', '--window-size=1024,768'], { stdio: 'ignore' });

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
    if (d.method === 'Runtime.consoleAPICalled' && (d.params.type === 'error' || d.params.type === 'warning')) problems.push('console.' + d.params.type + ': ' + d.params.args.map((a) => a.value || a.description).join(' '));
    if (d.method === 'Network.loadingFailed') problems.push('request failed: ' + d.params.errorText + ' ' + (d.params.requestId));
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
  const nav = async (url) => { await send('Page.navigate', { url }); await sleep(300); await wait(`document.readyState==='complete' && !!document.querySelector('.screen')`, 'load ' + url); await sleep(400); };
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
  // Real mouse click at the centre of the first element matching selector (optionally containing text).
  const click = async (sel, text) => {
    const rect = await evalJs(`const els=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(e=>!${JSON.stringify(text || '')}||e.textContent.includes(${JSON.stringify(text || '')})); const e=els[0]; if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}`);
    if (!rect) throw new Error('click target not found: ' + sel + ' ' + (text || ''));
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
    await sleep(120);
  };

  await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true }); await send('Page.enable'); await send('Log.enable');
  await size(1024, 768);

  // Clean slate. ?placeholders=1 makes the shell ignore the registered games and mount the placeholder on every stone.
  const PH = BASE + '?placeholders=1';
  await nav(BASE);
  await evalJs(`localStorage.clear()`);
  await nav(PH);

  // Home
  ok(await evalJs(`document.querySelectorAll('.island-card').length===3`), 'home renders 3 island cards');
  ok(await evalJs(`document.querySelectorAll('.island-card.is-locked').length===2`), 'two islands locked');
  ok(await evalJs(`!!document.querySelector('.home-title') && document.querySelector('.home-title').textContent==='Number Quest' && document.title==='Number Quest'`), 'title is Number Quest');
  ok(await evalJs(`JSON.stringify([...document.querySelectorAll('.ic-name')].map(e=>e.textContent))===JSON.stringify(['Tally Bay','Coin Cove','Countdown Rock'])`), 'islands are Tally Bay, Coin Cove, Countdown Rock');
  await shot('home.png');

  // Locked card does not open
  await click('.island-card[data-island="1"]');
  ok(await evalJs(`!document.querySelector('.map-screen') && !!document.querySelector('.nudge')`), 'locked island stays on home with a nudge');

  // Island 0 map
  await click('.island-card[data-island="0"]');
  await wait(`!!document.querySelector('.map-screen')`, 'map');
  await sleep(500);
  ok(await evalJs(`document.querySelectorAll('.stone').length===5 && !!document.querySelector('.chest')`), 'island 0 map has 5 stones and a chest');
  ok(await evalJs(`JSON.stringify([...document.querySelectorAll('.stone')].map(s=>s.dataset.type))===JSON.stringify(['detective','pages','whoops','train','build'])`), 'island 0 stone order is right');
  ok(await evalJs(`document.querySelectorAll('.stone.is-next').length===1 && document.querySelectorAll('.stone.is-locked').length===4`), 'one next stone, four locked');
  ok(await evalJs(`JSON.stringify([...document.querySelectorAll('.stone-wrap:not(.chest-wrap) .stone-label')].map(e=>e.textContent))===JSON.stringify(['Number DetectiveWord problems','Treasure TrailNumber facts','Whoops! RobotChecking','Number TrainOrdering and patterns','Build It!Money, sharing, fractions'])`), 'stone labels show game name and skill blurb');
  await shot('map.png');

  // Play all 5 placeholders with real clicks
  for (let n = 0; n < 5; n++) {
    if (n === 0) await click('.stone.is-next');
    await wait(`!!document.querySelector('.round-screen [data-act="placeholder-done"]')`, 'placeholder ' + n);
    if (n === 0) {
      ok(await evalJs(`document.querySelector('.round-title').textContent.startsWith('Number Detective:')`), 'round title is "<game>: <title>" (a game name ending in ! or ? is joined with a space)');
      await sleep(400); await shot('round-placeholder.png');
    }
    await click('[data-act="placeholder-done"]');
    await wait(`!!document.querySelector('[data-overlay="result"]')`, 'result ' + n);
    if (n === 0) { await sleep(1800); await shot('result.png'); } else await sleep(150);
    const lbl = await evalJs(`document.querySelector('[data-act="next-stone"]').textContent.trim()`);
    ok(n < 4 ? lbl.startsWith('Next stone') : lbl === 'To the treasure! 🎁', `result button on stone ${n + 1} reads "${lbl}"`);
    await click('[data-act="next-stone"]');
    await sleep(300);
  }
  await wait(`!!document.querySelector('.map-screen')`, 'back on map after last stone');
  const saved = await evalJs(`return JSON.parse(localStorage.getItem('numberquest.v1'))`);
  const starTotal = Object.values(saved.stars).reduce((a, b) => a + b, 0);
  ok(starTotal === 15, `15 stars saved (got ${starTotal})`);
  ok(await evalJs(`!!document.querySelector('.chest.is-ready')`), 'chest is bouncing after all 5 stones');
  ok(await evalJs(`document.querySelectorAll('.stone.is-done').length===5`), 'all 5 stones done');
  await sleep(400); await shot('map-done.png');

  // Chest
  await click('.chest');
  await wait(`!!document.querySelector('[data-overlay="chest"]')`, 'chest overlay');
  await sleep(900); await shot('chest.png');
  ok(await evalJs(`JSON.parse(localStorage.getItem('numberquest.v1')).chests['0']===true`), 'chest 0 opened and saved');
  await click('[data-act="next-island"]');
  await wait(`!!document.querySelector('.map-screen.theme-cove')`, 'island 1 map');
  ok(true, 'Next island goes to Coin Cove map');

  // Reload keeps progress
  await nav(PH);
  ok(await evalJs(`document.querySelectorAll('.island-card.is-locked').length===1`), 'after reload only one island locked');
  ok(await evalJs(`document.querySelector('.home-total').textContent.includes('15')`), 'after reload total stars is 15');
  ok(await evalJs(`document.querySelector('.island-card[data-island="0"]').textContent.includes('15 / 15')`), 'island 0 shows 15 / 15');

  // Settings: sound toggle + reset behind gate
  await click('.home-top .round-btn');
  await click('[data-act="sound"]');
  ok(await evalJs(`JSON.parse(localStorage.getItem('numberquest.v1')).sound===false`), 'sound toggle saved');
  await click('[data-act="reset"]');
  ok(await evalJs(`/\\d \\+ \\d/.test(document.querySelector('[data-gate]').textContent)`), 'reset shows a sum');
  await click('[data-ok="0"]');
  ok(await evalJs(`!!document.querySelector('[data-gate]')`), 'wrong sum keeps the gate');
  await click('[data-ok="1"]');
  await sleep(300);
  ok(await evalJs(`document.querySelector('.home-total').textContent.includes('0 /') && document.querySelectorAll('.island-card.is-locked').length===2`), 'right sum resets progress');

  // ?play=train:0
  await nav(PH + '&play=train:0');
  ok(await evalJs(`!!document.querySelector('.round-screen') && document.querySelector('.round-title').textContent.startsWith('Number Train')`), '?play=train:0 boots into a round');

  // ?unlock=1
  await nav(PH + '&unlock=1');
  ok(await evalJs(`document.querySelectorAll('.island-card.is-locked').length===0`), '?unlock=1 unlocks everything');
  ok(await evalJs(`localStorage.getItem('numberquest.v1')===null`), '?unlock=1 is not persisted');

  // Fake game + cleanup + api bits
  await nav(BASE);
  await evalJs(`window.__clean=0; SQ.registerGame('train',{mount(root,round,api){window.__api=api; root.textContent='FAKE GAME'; return function(){window.__clean++}}}); SQ.rounds.train[0]={id:'t0',title:'Fake Station'}; SQ.debug.start('train',0); return 1`);
  ok(await evalJs(`document.querySelector('.round-body').textContent==='FAKE GAME'`), 'registered game mounts instead of the placeholder');
  ok(await evalJs(`document.querySelector('.round-title').textContent==='Number Train: Fake Station'`), 'title uses round.title');
  await evalJs(`__api.setProgress(2,4,'clues'); __api.nudge('Look again, friend!'); return 1`);
  ok(await evalJs(`document.querySelector('.round-progress').textContent.includes('2 of 4 clues') && document.querySelectorAll('.pip.is-full').length===2 && document.querySelectorAll('.pip').length===4`), 'setProgress renders chip and pips');
  ok(await evalJs(`document.querySelector('.nudge')?.textContent.includes('Look again')`), 'nudge shows a bubble');
  await sleep(600);
  ok(await evalJs(`const n=document.querySelector('.nudge').getBoundingClientRect(), x=document.querySelector('[data-act="close"]').getBoundingClientRect(), b=document.querySelector('.round-body').getBoundingClientRect(); return n.left>=x.right && n.bottom<=b.top+30 && n.top>=0`), 'nudge sits at the top, clear of the close button and the play area');
  await sleep(400); await evalJs(`__api.sfx('right'); __api.sfx('wrong'); __api.speak('hi'); __api.stopSpeaking(); return 1`);
  const rb = await evalJs(`const b=SQ.ui.readButton('hello'); return b.tagName+':'+b.textContent`);
  ok(/BUTTON:.*Read it to me/.test(rb), 'readButton builds a button');
  await click('[data-act="close"]');
  ok(await evalJs(`window.__clean===1 && !!document.querySelector('.map-screen')`), 'cleanup called once on close, back on map');

  // Generated rounds: make(rng) is called on every mount; ?seed= pins it; no flag gives fresh numbers.
  await evalJs(`SQ.registerGame('build',{mount(root,round,api){window.__api=api; window.__round=round; root.textContent='GEN '+round.n; return null}}); SQ.rounds.build[1]={id:'gen1',title:'Generated',make(r){return {n:r.int(1,1000000)}}}; return 1`);
  const gen = async () => { await evalJs(`SQ.debug.start('build',1); return 1`); return evalJs(`return {n:__round.n, seed:SQ.debug.seed, dr:SQ.debug.round.n, id:SQ.debug.round.id, title:document.querySelector('.round-title').textContent}`); };
  const g1 = await gen(), g2 = await gen();
  ok(g1.n === g1.dr && g1.id === 'gen1' && g1.title === 'Build It! Generated', 'generated round is passed to the game and exposed as SQ.debug.round (id and title filled in)');
  ok(g1.seed !== g2.seed && g1.n !== g2.n, 'no ?seed= gives a new seed and new numbers on every mount');
  ok(await evalJs(`document.querySelector('.round-body').textContent==='GEN '+__round.n`), 'game rendered the generated numbers');
  ok(await evalJs(`SQ.registerGame('train',{mount(root,round){window.__plain=round; return null}}); SQ.rounds.train[0]={id:'plain',title:'Plain',x:7}; SQ.debug.start('train',0); return __plain.x===7 && SQ.debug.round.x===7`), 'a plain round object with no make still works');
  await nav(BASE + '?seed=12345');
  await evalJs(`SQ.registerGame('build',{mount(root,round){window.__round=round; return null}}); SQ.rounds.build[1]={id:'gen1',title:'Generated',make(r){return {n:r.int(1,1000000)}}}; SQ.rounds.build[0]={id:'gen0',title:'Other',make(r){return {n:r.int(1,1000000)}}}; return 1`);
  const s1 = await gen(), s2 = await gen();
  ok(s1.seed === 12345 && s1.n === s2.n, '?seed=12345 gives the same round every time');
  await evalJs(`SQ.debug.start('build',0); return 1`);
  ok(await evalJs(`__round.n!==${s1.n}`), 'a different round id with the same seed gives different numbers');
  await nav(BASE + '?seed=12345');
  await evalJs(`SQ.registerGame('build',{mount(root,round){window.__round=round; return null}}); SQ.rounds.build[1]={id:'gen1',title:'Generated',make(r){return {n:r.int(1,1000000)}}}; return 1`);
  ok((await gen()).n === s1.n, 'the same seed gives the same round after a reload');

  // Portrait
  await size(768, 1024);
  await nav(PH + '&unlock=1');
  await shot('home-portrait.png');
  const ov = (sel) => evalJs(`return document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll(${JSON.stringify(sel)})].every(e=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1})`);
  ok(await ov('.island-card'), 'portrait home fits');
  await click('.island-card[data-island="1"]');
  await wait(`!!document.querySelector('.map-screen')`, 'portrait map'); await sleep(500);
  await shot('map-portrait.png');
  ok(await ov('.stone-wrap'), 'portrait map stones and chest fit');
  await click('.stone[data-stone="0"]');
  await wait(`!!document.querySelector('.round-screen')`, 'portrait round'); await sleep(400);
  ok(await evalJs(`document.documentElement.scrollHeight<=innerHeight && document.body.scrollHeight<=innerHeight`), 'portrait round does not scroll the page');
  await shot('round-portrait.png');
  ok(await ov('.round-top, .placeholder'), 'portrait round fits');

  ok(problems.length === 0, 'zero console errors and failed requests' + (problems.length ? ': ' + problems.join(' | ') : ''));
  ws.close();
}

/* ------------------------------------------------------------------------------------------------ phase 2: the phone run */
async function phoneRun() {
  const { startHarness } = await import('./lib/harness.mjs');
  const h = await startHarness({ httpPort: process.env.SQ_PHONE_PORT || '8321', cdpPort: process.env.SQ_PHONE_CDP || '9434', userData: '/tmp/chrome-nq-shell-phone', shotDir: path.join(shotDir, 'phone') });
  const { BASE, evalJs, wait, click, size, nav, swipe, send } = h;
  const PH = BASE + '?placeholders=1';
  console.log('\nPhone run: 390x660, touch, strict');
  try {
    await size(390, 660);
    ok(h.cur.strict && h.cur.cls === 'phone', 'phone run: 390x660 is the phone class and strict mode is on');
    await nav(BASE); await evalJs(`localStorage.clear()`); await nav(PH);
    ok(await evalJs(`document.documentElement.classList.contains('is-phone') && SQ.ui.sizeClass() === 'phone'`), 'phone run: <html> has is-phone and SQ.ui.sizeClass() says phone');
    ok(await evalJs(`document.querySelector('meta[name=viewport]').content.includes('viewport-fit=cover')`), 'phone run: viewport-fit=cover is kept');

    // Home: three island cards stacked, star total and cog, everything on screen without scrolling
    ok(await evalJs(`const c=[...document.querySelectorAll('.island-card')].map(e=>e.getBoundingClientRect()); return c.length===3 && c.every((r,i)=>r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth && (i===0||r.top>=c[i-1].bottom-1))`), 'phone run: home shows three island cards stacked as rows, all on screen');
    ok(await evalJs(`const t=document.querySelector('.home-total').getBoundingClientRect(), g=document.querySelector('[aria-label="Settings"]').getBoundingClientRect(); return t.top>=0 && g.top>=0 && g.right<=innerWidth && g.width>=44 && g.height>=44`), 'phone run: star total and the settings cog are reachable (cog 44px or more)');
    ok(await evalJs(`const h=document.querySelector('.home'); return h.scrollHeight<=h.clientHeight+1`), 'phone run: home needs no scrolling at 390x660');

    // Strict mode really is strict: a covered or out-of-sight target is refused with a clear message
    await click('[aria-label="Settings"]');
    ok(await evalJs(`!!document.querySelector('.settings-card')`), 'phone run: settings opens with a real touch tap');
    ok(await evalJs(`const r=document.querySelector('.settings-card').getBoundingClientRect(); return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight && document.querySelector('[data-act="close"]').getBoundingClientRect().height>=44`), 'phone run: the settings card fits the screen and Done is 44px or more tall');
    let msg = '';
    try { await click('.island-card[data-island="0"]'); } catch (e) { msg = e.message; }
    ok(/elementFromPoint/.test(msg), 'phone run: strict mode refuses to tap something covered by the settings card: ' + msg.slice(0, 120));
    await click('[data-act="close"]');
    ok(await evalJs(`!document.querySelector('.settings-card')`), 'phone run: settings closes with Done');
    msg = '';
    try { await evalJs(`const d=document.createElement('button'); d.id='far'; d.textContent='far'; d.style.cssText='position:fixed;left:10px;top:'+(innerHeight+200)+'px'; document.body.appendChild(d); return 1`); await click('#far'); } catch (e) { msg = e.message; }
    ok(/outside the visible viewport/.test(msg), 'phone run: strict mode refuses an element that is out of sight and not in a .sq-scroll panel: ' + msg.slice(0, 110));
    await evalJs(`document.getElementById('far').remove(); return 1`);

    // Open an island, read the map
    await click('.island-card[data-island="0"]');
    await wait(`!!document.querySelector('.map-screen')`, 'phone map');
    await sleep(500);
    ok(await evalJs(`const w=[...document.querySelectorAll('.stone-wrap')].map(e=>e.getBoundingClientRect()); return w.length===6 && w.every((r,i)=>i===0||r.top>w[i-1].top) && w.every(r=>r.bottom<=innerHeight && r.right<=innerWidth && r.left>=0)`), 'phone run: five stones and the chest run top to bottom in order and all fit on screen');
    ok(await evalJs(`const m=document.querySelector('.map-screen'); return m.scrollHeight<=m.clientHeight+1`), 'phone run: the map needs no scrolling at 390x660');
    ok(await evalJs(`JSON.stringify([...document.querySelectorAll('.stone-wrap:not(.chest-wrap) .stone-label')].map(e=>e.textContent))===JSON.stringify(['Number DetectiveWord problems','Treasure TrailNumber facts','Whoops! RobotChecking','Number TrainOrdering and patterns','Build It!Money, sharing, fractions'])`), 'phone run: every stone label (game name and skill) is there');
    ok(await evalJs(`document.querySelectorAll('.stone.is-next').length===1 && document.querySelectorAll('.stone.is-locked').length===4 && !!document.querySelector('.stone-pip')`), 'phone run: the next stone and the fox marker show, the other four are locked');

    // Into a round and out with the close button: title on one line, no subtitle, 44px close, progress compact
    await click('.stone.is-next');
    await wait(`!!document.querySelector('.round-screen [data-act="placeholder-done"]')`, 'phone placeholder round');
    await sleep(450);   // the screen's 0.3s entrance animation scales it slightly
    ok(await evalJs(`const t=document.querySelector('.round-title'), s=t.querySelector('.rt-sub'); return getComputedStyle(s).display==='none' && t.getBoundingClientRect().height<30 && t.textContent.startsWith('Number Detective:')`), 'phone run: the round title shows only the game name, on one line (subtitle dropped)');
    ok(await evalJs(`const b=document.querySelector('.round-top').getBoundingClientRect(), x=document.querySelector('[data-act="close"]').getBoundingClientRect(); return b.height<=62 && x.width>=44 && x.height>=44`), 'phone run: the top bar is one slim row with a 44px close button');
    ok(await evalJs(`const r=document.querySelector('[data-act="placeholder-done"]').getBoundingClientRect(); return r.height>=44 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth`), 'phone run: the placeholder screen shows its button (44px or more) on screen');
    await click('[data-act="close"]');
    await wait(`!!document.querySelector('.map-screen')`, 'back on the phone map');
    ok(true, 'phone run: the close button leaves the round for the map');
    await nav(BASE);   // from here on the shell mounts the games that are registered (a fake one below)

    // A nudge on a phone: a full-width bubble under the top bar that a tap dismisses
    await evalJs(`SQ.registerGame('train',{mount(root,round,api){window.__api=api; root.textContent='FAKE'; return null}}); SQ.rounds.train[0]={id:'t0',title:'Fake Station'}; SQ.debug.start('train',0); __api.setProgress(1,3,'trains'); __api.nudge('Look at the numbers again. Which one is the smallest? Start there, then count on.'); return 1`);
    await sleep(300);
    ok(await evalJs(`const n=document.querySelector('.nudge').getBoundingClientRect(), b=document.querySelector('.round-top').getBoundingClientRect(), t=document.querySelector('.nudge-bubble'); return Math.abs(n.top-b.bottom)<14 && n.width>=innerWidth-24 && parseFloat(getComputedStyle(t).fontSize)>=16 && t.scrollHeight<=t.clientHeight+1`), 'phone run: the nudge is a full-width bubble straight under the top bar, 16px text, wrapping to fit');
    ok(await evalJs(`document.querySelector('.round-progress').textContent.startsWith('1 of 3') && getComputedStyle(document.querySelector('.pc-l')).display==='none'`), 'phone run: the progress shows the dots and a short count ("1 of 3")');
    await click('.nudge-bubble');
    ok(await evalJs(`!document.querySelector('.nudge')`), 'phone run: tapping the nudge dismisses it');

    // Result overlay: stars and two big buttons, nothing clipped
    await evalJs(`SQ.debug.result(0, 0, 3); return 1`); await sleep(1400);
    ok(await evalJs(`const o=document.querySelector('[data-overlay="result"] .overlay-card').getBoundingClientRect(); const bs=[...document.querySelectorAll('[data-overlay="result"] .btn')].map(b=>b.getBoundingClientRect()); return o.left>=0 && o.right<=innerWidth && o.top>=0 && o.bottom<=innerHeight && bs.length===2 && bs.every(b=>b.height>=44 && b.width>=44)`), 'phone run: the result card fits and both buttons are 44px or more');
    await click('[data-act="back-map"]');
    await wait(`!!document.querySelector('.map-screen')`, 'map after result');

    // The touch blocker: an untouched page never rubber-bands, a draggable never scrolls anything, an over-tall panel scrolls
    const blocked = (sel, y0, y1) => evalJs(`const el=document.querySelector(${JSON.stringify(sel)}); const mk=(t,y)=>new Touch({identifier:1,target:el,clientX:100,clientY:y}); el.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,cancelable:true,touches:[mk('s',${y0})],targetTouches:[mk('s',${y0})]})); const ev=new TouchEvent('touchmove',{bubbles:true,cancelable:true,touches:[mk('m',${y1})],targetTouches:[mk('m',${y1})]}); el.dispatchEvent(ev); return ev.defaultPrevented`);
    await evalJs(`SQ.shell.home(); return 1`); await sleep(200);
    ok(await blocked('.island-row', 300, 340) === true, 'phone run: a swipe on a screen that fits is cancelled (no rubber-band, no pull to refresh)');
    await evalJs(`const d=document.createElement('div'); d.className='bd-item'; d.style.cssText='position:fixed;left:0;top:0;width:60px;height:60px'; d.id='dr'; document.body.appendChild(d); return 1`);
    ok(await blocked('#dr', 300, 260) === true, 'phone run: a swipe that starts on a draggable (.bd-item) is always cancelled');
    await evalJs(`document.getElementById('dr').remove(); return 1`);

    /* ---- touch-swipe scrolling at 320x500 and 320x400: home and map reach their last element and come back ---- */
    const scrollProof = async (screenSel, lastSel, label) => {
      const info = () => evalJs(`const s=document.querySelector(${JSON.stringify(screenSel)}), l=document.querySelector(${JSON.stringify(lastSel)}).getBoundingClientRect(); return {top:s.scrollTop, max:s.scrollHeight-s.clientHeight, lastBottom:l.bottom, lastTop:l.top, vh:innerHeight}`);
      let i0 = await info();
      ok(i0.max > 1, `${label}: needs scrolling (${i0.max}px of extra height)`);
      ok(i0.lastBottom > i0.vh + 1 || i0.max <= 1, `${label}: the last element starts off screen`);
      for (let n = 0; n < 6; n++) { const i = await info(); if (i.lastBottom <= i.vh - 2) break; await swipe({ x: 160, y: i.vh - 60 }, { x: 160, y: Math.max(40, i.vh - 60 - 200) }); }
      const down = await info();
      ok(down.top > 0 && down.lastBottom <= down.vh + 1 && down.lastTop >= 0, `${label}: a real touch swipe scrolled to the last element (scrollTop ${Math.round(down.top)} of ${Math.round(down.max)}, its bottom at ${Math.round(down.lastBottom)} of ${down.vh})`);
      ok(await evalJs(`return window.scrollY === 0 && document.documentElement.scrollTop === 0 && document.body.getBoundingClientRect().top === 0`), `${label}: the page itself did not move`);
      for (let n = 0; n < 6; n++) { const i = await info(); if (i.top <= 1) break; await swipe({ x: 160, y: 70 }, { x: 160, y: Math.min(i.vh - 40, 70 + 220) }); }
      const up = await info();
      ok(up.top <= 1, `${label}: a swipe the other way scrolled back to the top (scrollTop ${Math.round(up.top)})`);
    };
    await size(320, 500); await nav(PH + '&unlock=1');
    ok(h.cur.strict && h.cur.cls === 'phone', 'phone run: 320x500 is the phone class (strict)');
    const homeNeeds = await evalJs(`const h=document.querySelector('.home'); return h.scrollHeight-h.clientHeight`);
    console.log(`(home at 320x500 needs ${homeNeeds}px of scrolling)`);
    await evalJs(`SQ.shell.map(0); return 1`); await sleep(300);
    await scrollProof('.map-screen', '.chest', 'phone run 320x500 map');
    await size(320, 400); await nav(PH + '&unlock=1');
    await scrollProof('.home', '.island-card[data-island="2"]', 'phone run 320x400 home (shorter than the 320x500 emergency size, so it must scroll)');

    /* ---- turning the phone sideways: the card appears, a drag in progress is cancelled, nothing is lost; upright again, all is as it was ---- */
    await size(390, 660); await nav(BASE);
    await evalJs(`window.__ev=[]; window.addEventListener('sq:sizeclass', e => __ev.push(e.detail.to)); SQ.registerGame('train',{mount(root,round,api){ const b=document.createElement('div'); b.id='dragme'; b.textContent='drag'; b.style.cssText='width:80px;height:80px;background:#fc0'; const t=document.createElement('div'); t.id='dropme'; t.style.cssText='width:120px;height:120px;background:#9cf;margin-top:30px'; root.appendChild(b); root.appendChild(t); window.__drops=0; SQ.drag.attach(b,{targets:()=>[t],onDrop:()=>{window.__drops++}}); return null}}); SQ.rounds.train[0]={id:'t0',title:'Drag'}; SQ.debug.start('train',0); return 1`);
    await sleep(300);
    const a = await h.need('#dragme'), b = await h.need('#dropme');
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
    for (let k = 1; k <= 5; k++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + (b.x - a.x) * k / 6, y: a.y + (b.y - a.y) * k / 6 }] }); await sleep(20); }
    ok(await evalJs(`document.getElementById('dragme').classList.contains('is-dragging')`), 'phone run: a drag is in progress (finger still down)');
    const before = await evalJs(`document.querySelector('.round-screen') && true`);
    await size(844, 340); await sleep(350);
    ok(await evalJs(`SQ.ui.sizeClass()==='rotate' && getComputedStyle(document.getElementById('rotate-card')).display==='flex' && getComputedStyle(document.getElementById('app')).visibility==='hidden'`), 'phone run: 844x340 shows the rotate card and hides the app');
    ok(await evalJs(`parseFloat(getComputedStyle(document.querySelector('.rc-text')).fontSize)>=18 && document.querySelector('.rc-text').textContent==='Turn your phone upright to play!'`), 'phone run: the rotate card says "Turn your phone upright to play!" at 18px or more');
    ok(await evalJs(`!document.getElementById('dragme').classList.contains('is-dragging') && document.getElementById('dragme').style.transform==='' || document.getElementById('dragme').style.transition!==''`), 'phone run: the drag was cancelled cleanly (item let go, gliding home)');
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(500);
    ok(await evalJs(`window.__drops===0 && !document.getElementById('dragme').classList.contains('is-dragging') && document.getElementById('dragme').style.transform===''`), 'phone run: nothing was dropped, and the item is back where it started');
    await size(390, 660); await sleep(350);
    ok(await evalJs(`SQ.ui.sizeClass()==='phone' && !!document.getElementById('dragme') && __ev.join()==='rotate,phone' && getComputedStyle(document.getElementById('rotate-card')).display==='none'`), 'phone run: upright again, the round is still there and sq:sizeclass fired rotate then phone');

    ok(h.problems.length === 0, 'phone run: zero console errors and failed requests' + (h.problems.length ? ': ' + h.problems.join(' | ') : ''));
  } finally { h.cleanup(); }
}

main().then(phoneRun).catch((e) => { console.log('ERROR ' + (e && e.stack || e)); failures++; }).finally(() => { console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); cleanup(); process.exit(failures ? 1 : 0); });
