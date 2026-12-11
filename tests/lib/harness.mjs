// Shared browser harness for Number Quest's whole-game tests (full.test.mjs, fit.test.mjs): a static server, headless Chrome over CDP,
// and the usual helpers (evalJs, wait, shot, touch drag, mouse click). Plain Node, no packages. It starts its own server and Chrome
// and kills only those.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
export const siteDir = path.resolve(here, '../..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// opts: { httpPort, cdpPort, userData, shotDir, initScript }
export async function startHarness(opts) {
  const BASE = `http://127.0.0.1:${opts.httpPort}/`;
  if (opts.shotDir) mkdirSync(opts.shotDir, { recursive: true });
  const server = spawn('python3', ['-m', 'http.server', String(opts.httpPort), '--bind', '127.0.0.1'], { cwd: siteDir, stdio: 'ignore' });
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', `--remote-debugging-port=${opts.cdpPort}`, '--no-first-run', '--mute-audio',
    `--user-data-dir=${opts.userData}`, '--window-size=1024,768'], { stdio: 'ignore' });
  const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} };

  let ver;
  for (let i = 0; i < 60; i++) {
    try { ver = await (await fetch(`http://127.0.0.1:${opts.cdpPort}/json/version`)).json(); break; } catch { await sleep(500); }
  }
  if (!ver) { cleanup(); throw new Error('Chrome did not start'); }
  const tab = await (await fetch(`http://127.0.0.1:${opts.cdpPort}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const problems = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(JSON.stringify(d.error))) : res(d.result); return; }
    if (d.method === 'Runtime.exceptionThrown') problems.push('exception: ' + JSON.stringify(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
    if (d.method === 'Runtime.consoleAPICalled' && (d.params.type === 'error' || d.params.type === 'warning')) problems.push('console.' + d.params.type + ': ' + d.params.args.map((a) => a.value || a.description).join(' '));
    if (d.method === 'Network.loadingFailed') problems.push('request failed: ' + d.params.errorText + ' ' + d.params.requestId);
    if (d.method === 'Network.responseReceived' && d.params.response.status >= 400) problems.push('HTTP ' + d.params.response.status + ' ' + d.params.response.url);
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: `(() => { ${/\breturn\b/.test(expr) ? expr : 'return (' + expr + ')'} })()`, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };
  const wait = async (expr, label, ms = 9000) => {
    const t = Date.now();
    while (Date.now() - t < ms) { if (await evalJs(expr)) return true; await sleep(100); }
    throw new Error('timeout waiting for ' + label);
  };
  const shot = async (name, dir) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    const d = dir || opts.shotDir; mkdirSync(d, { recursive: true });
    writeFileSync(path.join(d, name), Buffer.from(r.data, 'base64'));
  };
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
  const nav = async (url, settle = 500) => { await send('Page.navigate', { url }); await sleep(300); await wait(`document.readyState==='complete' && !!document.querySelector('.screen')`, 'load ' + url); await sleep(settle); };
  const mouse = async (p, ms = 250) => {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await sleep(ms);
  };
  const centreJs = (sel, exact) => `const els=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(e=>${JSON.stringify(exact ?? null)}===null||e.textContent.trim()===${JSON.stringify(exact ?? null)}||e.dataset.val===${JSON.stringify(exact ?? null)}); const e=els[0]; if(!e) return null; e.scrollIntoView({block:'nearest'}); const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}`;
  // Real mouse tap on the first element matching selector (whose text or data-val equals `exact`, if given).
  const click = async (sel, exact, ms) => {
    const p = await evalJs(centreJs(sel, exact));
    if (!p) throw new Error('click target not found: ' + sel + ' ' + (exact ?? ''));
    await mouse(p, ms);
  };
  const need = async (sel) => { const p = await evalJs(`const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}`); if (!p) throw new Error('not found: ' + sel); return p; };
  // Real finger drag with several intermediate moves.
  const drag = async (a, b, after = 380) => {
    const steps = 9, at = (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
    for (let s = 1; s <= steps; s++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(s / steps)] }); await sleep(16); }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(after);
  };
  const dragSel = async (from, to) => drag(await need(from), await need(to));

  await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true }); await send('Page.enable'); await send('Log.enable');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  if (opts.initScript) await send('Page.addScriptToEvaluateOnNewDocument', { source: opts.initScript });
  return { BASE, send, evalJs, wait, shot, size, nav, mouse, click, need, drag, dragSel, problems, cleanup };
}
