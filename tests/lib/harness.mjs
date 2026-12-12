// Shared browser harness for Number Quest's whole-game tests (full.test.mjs, fit.test.mjs): a static server, headless Chrome over CDP,
// and the usual helpers (evalJs, wait, shot, touch drag, mouse click). Plain Node, no packages. It starts its own server and Chrome
// and kills only those.
//
// No suite can hang: every CDP call has a 25 s reply timeout, and every helper (nav, click, drag, wait, ...) is a "step" with a 30 s limit
// (SQ_STEP_TIMEOUT_MS to change it; a wait() that asks for longer, e.g. wait(expr, label, 60000), gets that plus 5 s). A stuck step rejects with a message that names it, e.g. `STEP TIMEOUT after 30s: click(".wr-opt", "35")`
// or `CDP Page.captureScreenshot got no reply in 25s`, and a closed CDP socket fails every call still waiting.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
export const siteDir = path.resolve(here, '../..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The size class the app puts on <html> for a visible size: 'regular' | 'phone' | 'short' | 'rotate' (the same rule as classify() in js/core.js).
export function classify(w, h) {
  if (w > h) return h < 480 ? 'rotate' : (h < 640 ? 'short' : 'regular');
  return w < 600 ? 'phone' : 'regular';
}

// opts: { httpPort, cdpPort, userData, shotDir, initScript }
//
// Phone runs: size(w, h) emulates a phone for any viewport that is not 'regular' (mobile metrics, touch, device scale factor 2), and turns STRICT mode
// on for 'phone' and 'short' viewports (h.setStrict(false) to opt out). In strict mode click() / tap() / dragSel() act with real touches and, before
// acting, assert that the element's centre is inside the visible viewport and that document.elementFromPoint there is the element or a descendant;
// otherwise they throw a clear message. They never call scrollIntoView or set scrollTop: if an element is out of view inside a .sq-scroll panel that
// is itself on screen, they bring it in with a real touch swipe inside that panel; anywhere else it is a failure.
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
  const tab = await (await fetch(`http://127.0.0.1:${opts.cdpPort}/json/new?about:blank`, { method: 'PUT', signal: AbortSignal.timeout(15000) })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('CDP websocket would not open')); setTimeout(() => j(new Error('CDP websocket did not open in 15s')), 15000); });
  let id = 0; const pending = new Map(); const problems = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(JSON.stringify(d.error))) : res(d.result); return; }
    if (d.method === 'Runtime.exceptionThrown') problems.push('exception: ' + JSON.stringify(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
    if (d.method === 'Runtime.consoleAPICalled' && (d.params.type === 'error' || d.params.type === 'warning')) problems.push('console.' + d.params.type + ': ' + d.params.args.map((a) => a.value || a.description).join(' '));
    if (d.method === 'Network.loadingFailed') problems.push('request failed: ' + d.params.errorText + ' ' + d.params.requestId);
    if (d.method === 'Network.responseReceived' && d.params.response.status >= 400) problems.push('HTTP ' + d.params.response.status + ' ' + d.params.response.url);
  };
  const CDP_MS = 25000, STEP_MS = Number(process.env.SQ_STEP_TIMEOUT_MS) || 30000;
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id;
    const t = setTimeout(() => { pending.delete(i); rej(new Error(`CDP ${method} got no reply in ${CDP_MS / 1000}s ${JSON.stringify(params).slice(0, 100)}`)); }, CDP_MS);
    pending.set(i, { res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  ws.onclose = () => { for (const { rej } of pending.values()) rej(new Error('CDP socket closed (Chrome went away) while a call was waiting')); pending.clear(); };
  // a step: runs fn, but rejects with a message naming the step if it takes longer than ms (the work may still run on; the suite fails and exits)
  const step = (name, fn, ms = STEP_MS) => async (...args) => {
    let t;
    const label = `${name}(${args.map((a) => (typeof a === 'string' ? JSON.stringify(a.length > 60 ? a.slice(0, 60) + '...' : a) : typeof a === 'object' ? JSON.stringify(a) : String(a))).join(', ')})`;
    try { return await Promise.race([fn(...args), new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`STEP TIMEOUT after ${ms / 1000}s: ${label}`)), ms); })]); } finally { clearTimeout(t); }
  };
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
  const cur = { w: 0, h: 0, cls: 'regular', strict: false };
  const size = async (w, h, o = {}) => {
    cur.w = w; cur.h = h; cur.cls = classify(w, h);
    cur.strict = o.strict ?? (cur.cls === 'phone' || cur.cls === 'short');
    const dsf = o.dsf ?? (cur.cls === 'regular' ? 1 : 2);   // phones: device scale factor 2
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dsf, mobile: true, screenWidth: w, screenHeight: h });
  };
  const setStrict = (v) => { cur.strict = !!v; };
  const nav = async (url, settle = 500) => { await send('Page.navigate', { url }); await sleep(300); await wait(`document.readyState==='complete' && !!document.querySelector('.screen')`, 'load ' + url); await sleep(settle); };
  const mouse = async (p, ms = 250) => {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await sleep(ms);
  };
  const touchOnly = () => cur.cls !== 'regular';   // phone-ish runs tap with real touches, iPad runs with the mouse as before
  const tapAt = async (p, ms = 250) => {
    if (touchOnly()) { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] }); await sleep(30); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(ms); }
    else await mouse(p, ms);
  };
  // In-page probe used by strict mode: where is the element, is its centre on screen and is it what a finger would hit?
  const probeJs = (sel, exact) => `const els=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(e=>${JSON.stringify(exact ?? null)}===null||e.textContent.trim()===${JSON.stringify(exact ?? null)}||e.dataset.val===${JSON.stringify(exact ?? null)}); const e=els[0]; if(!e) return {found:false};
    const r=e.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2, VW=innerWidth, VH=innerHeight;
    const inView = x>=0 && x<=VW && y>=0 && y<=VH, t=inView?document.elementFromPoint(x,y):null, hit=!!t&&(t===e||e.contains(t));
    const lab=(n)=>n?(n.tagName.toLowerCase()+(typeof n.className==='string'&&n.className?'.'+n.className.split(' ')[0]:'')):'nothing';
    const sc=e.parentElement?e.parentElement.closest('.sq-scroll'):null, sr=sc?sc.getBoundingClientRect():null;
    return {found:true,x,y,VW,VH,inView,hit,blocker:lab(t),el:lab(e),scroller:sr?{l:sr.left,t:sr.top,r:sr.right,b:sr.bottom,on:sr.top>=0&&sr.bottom<=VH&&sr.left>=0&&sr.right<=VW}:null}`;
  // Strict reach: the element must be tappable now; if it is out of sight inside an on-screen .sq-scroll panel, swipe that panel (a real touch swipe) until it is.
  const reach = async (sel, exact) => {
    let p;
    for (let n = 0; n < 8; n++) {
      p = await evalJs(probeJs(sel, exact));
      if (!p.found) throw new Error(`strict: target not found: ${sel} ${exact ?? ''}`);
      if (p.inView && p.hit) return { x: p.x, y: p.y };
      const sc = p.scroller;
      if (!sc || !sc.on) break;
      const below = p.y > sc.b - 4 || p.y > p.VH, above = p.y < sc.t + 4 || p.y < 0;
      if (!below && !above) break;
      const mid = (sc.l + sc.r) / 2, span = sc.b - sc.t, d = Math.min(Math.max(Math.abs(below ? p.y - sc.b : sc.t - p.y) + 30, 70), span * 0.7);
      const a = { x: mid, y: below ? sc.b - 14 : sc.t + 14 }, b = { x: mid, y: below ? sc.b - 14 - d : sc.t + 14 + d };
      await drag(a, b, 250);
    }
    throw new Error(`strict: ${p.el} (${sel}${exact ? ' "' + exact + '"' : ''}) is not tappable at (${Math.round(p.x)},${Math.round(p.y)}) in ${p.VW}x${p.VH}: ` + (!p.inView ? 'its centre is outside the visible viewport' : `document.elementFromPoint there is ${p.blocker}, not the element or a descendant`));
  };
  const centreJs = (sel, exact) => `const els=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(e=>${JSON.stringify(exact ?? null)}===null||e.textContent.trim()===${JSON.stringify(exact ?? null)}||e.dataset.val===${JSON.stringify(exact ?? null)}); const e=els[0]; if(!e) return null; e.scrollIntoView({block:'nearest'}); const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}`;
  // Real mouse tap on the first element matching selector (whose text or data-val equals `exact`, if given).
  const click = async (sel, exact, ms) => {
    if (cur.strict) { await tapAt(await reach(sel, exact), ms); return; }
    const p = await evalJs(centreJs(sel, exact));
    if (!p) throw new Error('click target not found: ' + sel + ' ' + (exact ?? ''));
    await tapAt(p, ms);
  };
  const tap = click;
  const need = async (sel) => {
    if (cur.strict) return reach(sel);
    const p = await evalJs(`const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}`); if (!p) throw new Error('not found: ' + sel); return p;
  };
  // Real finger drag with several intermediate moves.
  const drag = async (a, b, after = 380) => {
    const steps = 9, at = (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
    for (let s = 1; s <= steps; s++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(s / steps)] }); await sleep(16); }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(after);
  };
  // Strict: both ends must be tappable at the same time (the thing dragged and the place to drop it), checked again after any panel swipe.
  const dragSel = async (from, to) => {
    const a = await need(from), b = await need(to);
    if (cur.strict) { const a2 = await need(from); if (Math.abs(a2.x - a.x) > 1 || Math.abs(a2.y - a.y) > 1) throw new Error(`strict: ${from} moved while bringing ${to} into view: they are not on screen together`); }
    return drag(a, b);
  };
  // A real finger swipe from a to b (for scrolling); the helper for tests that prove a screen can be scrolled by touch.
  const swipe = (a, b, after = 300) => drag(a, b, after);

  await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true }); await send('Page.enable'); await send('Log.enable');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  if (opts.initScript) await send('Page.addScriptToEvaluateOnNewDocument', { source: opts.initScript });
  // Every helper a test calls is a guarded step. Internal calls above (click -> reach -> drag ...) use the raw functions, so one slow step is judged once.
  const S = { wait: (expr, label, ms = 9000) => step('wait', wait, Math.max(STEP_MS, ms + 5000))(expr, label, ms), shot: step('shot', shot), size: step('size', size), nav: step('nav', nav), mouse: step('mouse', mouse), click: step('click', click),
    need: step('need', need), drag: step('drag', drag), dragSel: step('dragSel', dragSel), swipe: step('swipe', swipe), evalJs: step('evalJs', evalJs) };
  return { BASE, send, evalJs: S.evalJs, wait: S.wait, shot: S.shot, size: S.size, nav: S.nav, mouse: S.mouse, click: S.click, tap: S.click, need: S.need, drag: S.drag, dragSel: S.dragSel, swipe: S.swipe, setStrict, cur, problems, cleanup };
}
