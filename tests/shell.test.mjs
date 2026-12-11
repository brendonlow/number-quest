// Number Quest shell test. Run: node tests/shell.test.mjs
// Starts its own static server and headless Chrome (CDP), and kills only those.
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
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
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
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  ws.close();
}

main().catch((e) => { console.log('ERROR ' + e.message); failures++; }).finally(() => { cleanup(); process.exit(failures ? 1 : 0); });
