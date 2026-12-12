// Number Quest: Number Train browser test. Run: node tests/train.test.mjs
// Starts its own static server and headless Chrome (CDP, touch emulation) and kills only those. Ports: SQ_TRAIN_PORT / SQ_TRAIN_CDP (default 8344 / 9454).
// For each island: perfect run with real touch drags (3 stars), a run with deliberate misses (nudge, one mistake per failed check, fewer stars),
// different seeds give different numbers, and layout / font / tap-size checks at 5 sizes with and without ?widefont=1.
// Then phone runs in a second Chrome (390x660, 360x600 and 960x540: touch emulation, the harness's STRICT mode, no programmatic scrolling): a perfect
// round and a round with a deliberate wrong arrangement first on every island, one train played only with tap-to-pick / tap-to-place, a drag that
// follows the finger without the page scrolling, and a layout check of every train (numbered carriages in order, labels, tray, tap sizes).
// Phone ports: SQ_TRAIN_PHONE_PORT / SQ_TRAIN_PHONE_CDP (default 8444 / 9554).
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { startHarness } from './lib/harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(here, '..');
const shotDir = path.resolve(here, '../.shots');
const HTTP_PORT = process.env.SQ_TRAIN_PORT || '8344';
const CDP_PORT = process.env.SQ_TRAIN_CDP || '9454';
const BASE = `http://127.0.0.1:${HTTP_PORT}/`;
mkdirSync(shotDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', HTTP_PORT, '--bind', '127.0.0.1'], { cwd: siteDir, stdio: 'ignore' });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, '--no-first-run', '--mute-audio',
  '--user-data-dir=/tmp/chrome-nq-train', '--window-size=1024,768'], { stdio: 'ignore' });

let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };
let hp = null;
const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} try { hp && hp.cleanup(); } catch {} };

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
  const wait = async (expr, label, ms = 9000) => {
    const t = Date.now();
    while (Date.now() - t < ms) { if (await evalJs(expr)) return true; await sleep(100); }
    throw new Error('timeout waiting for ' + label);
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(shotDir, name), Buffer.from(r.data, 'base64'));
  };
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
  const nav = async (url) => { await send('Page.navigate', { url }); await sleep(300); await wait(`document.readyState==='complete' && !!document.querySelector('.screen')`, 'load ' + url); await sleep(300); };
  const centre = (sel) => evalJs(`const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}`);
  const need = async (sel) => { const p = await centre(sel); if (!p) throw new Error('not found: ' + sel); return p; };
  // Real touch drag with several intermediate moves. `hold` runs while the finger is still down (for a mid-drag screenshot).
  const drag = async (a, b, hold) => {
    const steps = 9, at = (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
    for (let s = 1; s <= steps; s++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(s / steps)] }); await sleep(16); }
    if (hold) { await sleep(120); await hold(); }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(420);
  };
  const dragSel = async (from, to, hold) => drag(await need(from), await need(to), hold);
  const result = async () => { await wait(`!!document.querySelector('[data-overlay="result"]')`, 'result overlay', 20000); await sleep(1700); return evalJs(`document.querySelectorAll('.big-stars .anim-pop').length`); };
  const ready = (t) => wait(`document.querySelector('.nt-wrap')?.dataset.ready==='1' && SQ.debug.trainState().train===${t}`, 'train ' + (t + 1) + ' ready', 14000);
  const url = (i, seed, extra = '') => BASE + `?play=train:${i}&unlock=1&seed=${seed}${extra}`;
  const unlockedOf = (tr) => tr.cards.map((_, k) => k).filter((k) => !tr.locked.includes(k));

  // Everything on screen is whole, clear of everything else, and big enough. Returns a list of problems.
  const layoutProblems = (ev = evalJs, small = false) => ev(`
    const SMALL = ${small};
    const out = [], R = (e) => e.getBoundingClientRect(), vw = innerWidth, vh = innerHeight;
    const body = document.querySelector('.round-body'), br = R(body);
    if (body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1) out.push('round-body needs scrolling ' + body.scrollWidth + 'x' + body.scrollHeight + ' in ' + body.clientWidth + 'x' + body.clientHeight);
    if (document.documentElement.scrollWidth > vw || document.documentElement.scrollHeight > vh) out.push('page scrolls');
    const q = (s) => [...document.querySelectorAll(s)];
    const inside = (e, name) => { const r = R(e); if (!(r.left >= -1 && r.right <= vw + 1 && r.top >= br.top - 1 && r.bottom <= vh + 1)) out.push(name + ' off screen ' + [r.left, r.top, r.right, r.bottom].map(Math.round)); };
    ['.nt-rule', '.nt-train', '.nt-tray', '.nt-engine', '.nt-car', '.nt-slot', '.nt-card', '.nt-tag', '.nt-rule .read-btn'].forEach((s) => q(s).forEach((e) => inside(e, s)));
    q('.nt-card').forEach((c) => { if (c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 1) out.push('card clipped: ' + c.textContent); });
    q('.nt-rule-text').forEach((e) => { if (e.scrollWidth > e.clientWidth + 1) out.push('rule text clipped'); });
    const hit = (a, b) => { const A = R(a), B = R(b); return Math.min(A.right, B.right) - Math.max(A.left, B.left) > 2 && Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top) > 2; };
    const pairs = (list, name) => { for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (hit(list[i], list[j])) out.push(name + ' overlap: ' + list[i].className + ' / ' + list[j].className + ' ' + list[i].textContent + ' / ' + list[j].textContent); };
    pairs([document.querySelector('.nt-rule'), document.querySelector('.nt-train'), document.querySelector('.nt-tray')], 'blocks');
    pairs(q('.nt-car'), 'carriages'); pairs(q('.nt-tray .nt-card'), 'tray cards'); pairs(q('.nt-tag'), 'tags');
    q('.nt-tag').forEach((t) => { if (hit(t, document.querySelector('.nt-rule'))) out.push('tag over banner'); q('.nt-engine').forEach((en) => { if (hit(t, en)) out.push('tag over engine'); }); q('.nt-car').forEach((c) => { if (!c.contains(t) && hit(t, c)) out.push('tag over another carriage'); }); });
    q('.nt-row').forEach((r) => q('.nt-card').forEach((c) => { /* cards sit in slots or the tray, never loose */ }));
    q('.nt-card').forEach((c) => { const p = c.parentElement; if (!(p.classList.contains('nt-slot') || p.classList.contains('nt-tray'))) out.push('loose card'); else { const r = R(c), pr = R(p); if (r.left < pr.left - 4 || r.right > pr.right + 4 || r.top < pr.top - 4 || r.bottom > pr.bottom + 4) out.push('card outside its ' + p.className); } });
    const fs = (e) => parseFloat(getComputedStyle(e).fontSize);
    q('.nt-label').forEach((e) => { if (fs(e) < (SMALL ? 18 : 24)) out.push('label font ' + fs(e)); });
    q('.nt-rule-text').forEach((e) => { if (fs(e) < (SMALL ? 18 : 24)) out.push('rule font ' + fs(e)); });
    q('.nt-no, .nt-sub, .nt-tag, .nt-rule .read-btn, .nt-rule .read-btn span').forEach((e) => { if (e.getClientRects().length && fs(e) < (SMALL ? 16 : 18)) out.push(e.className + ' font ' + fs(e)); });
    q('.nt-card, .nt-slot').forEach((e) => { const r = R(e); if (r.width < (SMALL ? 44 : 56) || r.height < (SMALL ? 44 : 56)) out.push('tap target small ' + e.className + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); });
    q('.nt-rule .read-btn').forEach((e) => { if (R(e).height < (SMALL ? 43.5 : 55.5) || (SMALL && R(e).width < 43.5)) out.push('read button short ' + R(e).width + 'x' + R(e).height); });
    if (!q('.nt-card').length) out.push('no cards');
    return out;`);

  await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true }); await send('Page.enable'); await send('Log.enable');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await size(1024, 650);

  const rounds = [];
  const kinds = [['t1', 't2', 't3'], ['t1', 't2', 't3'], ['t1', 't2', 't3']];

  /* ---------------- perfect runs ---------------- */
  for (let island = 0; island < 3; island++) {
    await size(1024, 650);
    await nav(url(island, 7));
    await ready(0);
    const round = await evalJs(`JSON.parse(JSON.stringify(SQ.debug.round))`);
    rounds.push(round);
    ok(round.trains.length === 3, `island ${island}: three trains in SQ.debug.round`);
    ok(await evalJs(`!document.querySelector('[data-act="story-toggle"]')`), `island ${island}: no Story toggle`);

    for (let t = 0; t < 3; t++) {
      if (t > 0) await ready(t);
      const tr = round.trains[t], n = tr.cards.length, unl = unlockedOf(tr);
      const tag = `island ${island} train ${t + 1}`;
      ok(await evalJs(`document.querySelector('.nt-no').textContent==='Train ${t + 1} of 3' && document.querySelector('.nt-rule-text').textContent===${JSON.stringify(tr.rule)}`), `${tag}: banner shows "Train ${t + 1} of 3" and the rule "${tr.rule}"`);
      ok(await evalJs(`!!document.querySelector('.nt-rule .read-btn')`), `${tag}: rule has a Read it to me button`);
      ok(await evalJs(`document.querySelectorAll('.nt-slot').length===${n} && document.querySelectorAll('.nt-engine').length===1`), `${tag}: engine and ${n} carriages`);
      ok(await evalJs(`const c=[...document.querySelectorAll('.nt-car')]; const f=c[0].querySelector('.nt-tag'), l=c[c.length-1].querySelector('.nt-tag'); return (${JSON.stringify(tr.startLabel)}===''? !f : f&&f.textContent===${JSON.stringify(tr.startLabel)}) && (${JSON.stringify(tr.endLabel)}===''? !l : l&&l.textContent===${JSON.stringify(tr.endLabel)})`), `${tag}: first and last carriage labelled "${tr.startLabel}" / "${tr.endLabel}"`);
      ok(await evalJs(`JSON.stringify([...document.querySelectorAll('.nt-tray .nt-card')].map(c=>+c.dataset.card))===${JSON.stringify(JSON.stringify(tr.tray))}`), `${tag}: tray starts in the jumbled order ${tr.tray}`);
      ok(await evalJs(`return ${JSON.stringify(tr.locked)}.every(k=>{const c=document.querySelector('.nt-slot[data-car="'+k+'"] .nt-card'); return c && c.classList.contains('is-locked') && c.dataset.card==String(k)})`), `${tag}: pre-placed carriages are locked (${tr.locked.length})`);
      const lp = await layoutProblems();
      ok(lp.length === 0, `${tag}: 1024x650 layout clean ${lp.slice(0, 3).join(' | ')}`);
      if (tr.kind === 'fraction') {
        const widths = await evalJs(`return [...document.querySelectorAll('.nt-bar')].map(b=>{const i=b.querySelector('i'); return {got:i.getBoundingClientRect().width/b.clientWidth, num:+b.dataset.num, den:+b.dataset.den, label:b.parentElement.querySelector('.nt-label').textContent}})`);
        ok(widths.length === n && widths.every((w) => Math.abs(w.got - w.num / w.den) <= 0.02), `${tag}: fraction bar widths match num/den (${widths.map((w) => w.label + '=' + w.got.toFixed(3)).join(', ')})`);
      }
      await shot(`train-${island}-t${t + 1}-start.png`);

      if (island === 0 && t === 0) {   // moving cards around: tray -> carriage -> another carriage -> tray
        const a = unl[0], b = unl[1], first = tr.tray[0];
        await dragSel(`.nt-card[data-card="${first}"]`, `.nt-slot[data-car="${a}"]`);
        ok(await evalJs(`document.querySelector('.nt-slot[data-car="${a}"] .nt-card')?.dataset.card==='${first}'`), `${tag}: dragging a card onto a carriage places it`);
        await dragSel(`.nt-slot[data-car="${a}"] .nt-card`, `.nt-slot[data-car="${b}"]`);
        ok(await evalJs(`document.querySelector('.nt-slot[data-car="${b}"] .nt-card')?.dataset.card==='${first}' && !document.querySelector('.nt-slot[data-car="${a}"] .nt-card')`), `${tag}: a card can move between carriages`);
        await dragSel(`.nt-slot[data-car="${b}"] .nt-card`, '.nt-tray');
        ok(await evalJs(`document.querySelector('.nt-card[data-card="${first}"]').parentElement.classList.contains('nt-tray')`), `${tag}: a card can go back to the tray`);
      }

      for (let q = 0; q < unl.length; q++) {
        const k = unl[q];
        const hold = q === 2 ? async () => { await shot(`train-${island}-t${t + 1}-middrag.png`); } : undefined;
        await dragSel(`.nt-card[data-card="${k}"]`, `.nt-slot[data-car="${k}"]`, hold);
        if (q === 2 && q < unl.length - 1) { await shot(`train-${island}-t${t + 1}-half.png`); const lp2 = await layoutProblems(); ok(lp2.length === 0, `${tag}: half-filled layout clean ${lp2.slice(0, 3).join(' | ')}`); }
      }
      await wait(`document.querySelectorAll('.nt-slot .nt-card.is-right').length>=${unl.length}`, 'train solved', 4000);
      ok(await evalJs(`SQ.debug.trainState().mistakes===0 && document.querySelectorAll('.nt-card.is-locked .nt-badge').length===${n}`), `${tag}: right cards lock with a tick, no mistakes`);
      if (tr.kind === 'sum') {
        await wait(`document.querySelectorAll('.nt-ans.is-shown').length===${n}`, 'answers revealed', 3000);
        ok(await evalJs(`[...document.querySelectorAll('.nt-card')].every(c=>c.querySelector('.nt-ans').textContent==='= '+${JSON.stringify(tr.cards.map((c) => c.value))}[+c.dataset.card])`), `${tag}: solved sentences reveal "= answer"`);
      }
      await sleep(300);
      await shot(`train-${island}-t${t + 1}-solved.png`);
    }
    ok((await result()) === 3, `island ${island}: perfect drag run earns 3 stars`);
  }

  /* ---------------- runs with deliberate misses ---------------- */
  // island 0: a miss on every train (3 mistakes, 1 star); island 1: one miss (2 stars); island 2: two misses (2 stars)
  const missPlan = [[true, true, true], [true, false, false], [true, true, false]];
  const wantStars = [1, 2, 2];
  for (let island = 0; island < 3; island++) {
    await size(1024, 650);
    await nav(url(island, 8));
    await ready(0);
    const round = await evalJs(`JSON.parse(JSON.stringify(SQ.debug.round))`);
    let expect = 0;
    for (let t = 0; t < 3; t++) {
      if (t > 0) await ready(t);
      const tr = round.trains[t], unl = unlockedOf(tr), tag = `island ${island} train ${t + 1}`;
      if (missPlan[island][t]) {
        const [u0, u1] = unl;
        const arrangement = unl.map((k) => [k === u0 ? u1 : k === u1 ? u0 : k, k]);   // [card, carriage]
        for (const [card, car] of arrangement) await dragSel(`.nt-card[data-card="${card}"]`, `.nt-slot[data-car="${car}"]`);
        await wait(`!!document.querySelector('.nudge')`, 'nudge', 4000);
        expect++;
        // the tray must never claim "All aboard!" while the train is wrong: sample it through the shake and the hop back
        let aboard = false, hopped = false;
        for (let s = 0; s < 14; s++) { if (await evalJs(`!!document.querySelector('.nt-tray.is-empty') && getComputedStyle(document.querySelector('.nt-tray'), '::after').content.includes('All aboard')`)) aboard = true; if (await evalJs(`document.querySelectorAll('.nt-tray .nt-card').length===2`)) hopped = true; await sleep(60); }
        ok(!aboard, `${tag}: tray never says "All aboard!" after a wrong check`);
        ok(hopped, `${tag}: the two wrong cards hop back to the tray`);
        await sleep(150);
        await shot(`train-${island}-t${t + 1}-wrong.png`);
        const nudge = await evalJs(`document.querySelector('.nudge-bubble')?.textContent||''`);
        await sleep(900);
        ok(await evalJs(`document.querySelectorAll('.nudge').length===1`) && nudge.length > 20 && !/undefined|NaN/.test(nudge), `${tag}: exactly one nudge with a specific hint: "${nudge}"`);
        const st = await evalJs(`SQ.debug.trainState()`);
        ok(st.mistakes === expect, `${tag}: one mistake per failed check (${st.mistakes})`);
        ok(await evalJs(`[...document.querySelectorAll('.nt-tray .nt-card')].map(c=>+c.dataset.card).sort().join()===${JSON.stringify([u0, u1].sort().join())} && document.querySelectorAll('.nt-slot .nt-card.is-locked').length===${tr.cards.length - 2}`), `${tag}: wrong cards back in the tray, right cards locked`);
        ok(await evalJs(`[...document.querySelectorAll('.nt-slot .nt-card.is-locked')].every(c=>c.querySelector('.nt-badge').textContent!=='')`), `${tag}: locked cards show a tick`);
        for (const k of [u0, u1]) await dragSel(`.nt-card[data-card="${k}"]`, `.nt-slot[data-car="${k}"]`);
      } else {
        for (const k of unl) await dragSel(`.nt-card[data-card="${k}"]`, `.nt-slot[data-car="${k}"]`);
      }
    }
    const stars = await result();
    ok(stars === wantStars[island], `island ${island}: ${expect} failed check(s) gives ${wantStars[island]} star(s) and play continued to the end (got ${stars})`);
  }

  /* ---------------- different seeds, different numbers ---------------- */
  for (let island = 0; island < 3; island++) {
    const seen = [];
    for (const seed of [1, 2, 3]) { await nav(url(island, seed)); await ready(0); seen.push(await evalJs(`JSON.stringify(SQ.debug.round)`)); }
    ok(new Set(seen).size === 3, `island ${island}: three seeds give three different rounds`);
    await nav(url(island, 1)); await ready(0);
    ok((await evalJs(`JSON.stringify(SQ.debug.round)`)) === seen[0], `island ${island}: the same seed gives the same round`);
  }

  /* ---------------- layout at real iPad sizes ---------------- */
  const sizes = [[1024, 650], [1133, 640], [1366, 900], [768, 900], [744, 1010]];
  for (const [w, h] of sizes) {
    for (const wide of [false, true]) {
      await size(w, h);
      const bad = [];
      for (let island = 0; island < 3; island++) {
        await nav(url(island, 7, wide ? '&widefont=1' : ''));
        await ready(0);
        for (let t = 0; t < 3; t++) {
          if (t > 0) { await evalJs(`SQ.debug.trainGoto(${t})`); await ready(t); }
          const lp = await layoutProblems();
          if (lp.length) bad.push(`island ${island} train ${t + 1}: ${lp.slice(0, 3).join(' | ')}`);
          if (!wide && w === 768 && h === 900) await shot(`train-${island}-t${t + 1}-portrait.png`);
          if (!wide && w === 1366) { if (t === 0) await shot(`train-${island}-t${t + 1}-big.png`); }
          if (wide && w === 1024 && t === 0) await shot(`train-${island}-t${t + 1}-widefont.png`);
        }
      }
      ok(bad.length === 0, `${w}x${h}${wide ? ' widefont' : ''}: all 9 trains fit, no overlap, fonts and tap targets ok ${bad.slice(0, 2).join(' || ')}`);
    }
  }


  /* ---------------- phones and short landscape: real touch, strict ---------------- */
  hp = await startHarness({ httpPort: process.env.SQ_TRAIN_PHONE_PORT || '8444', cdpPort: process.env.SQ_TRAIN_PHONE_CDP || '9554', userData: '/tmp/chrome-nq-train-phone', shotDir });
  const P = hp;
  const pReady = (t) => P.wait(`document.querySelector('.nt-wrap')?.dataset.ready==='1' && SQ.debug.trainState().train===${t}`, 'phone train ' + (t + 1) + ' ready', 14000);
  const pUrl = (i, seed) => P.BASE + `?play=train:${i}&unlock=1&seed=${seed}`;
  const pStars = async () => { await P.wait(`!!document.querySelector('[data-overlay="result"]')`, 'result overlay', 20000); await sleep(1700); return P.evalJs(`document.querySelectorAll('.big-stars .anim-pop').length`); };
  const noScroll = () => P.evalJs(`const b = document.querySelector('.round-body'); return window.scrollY === 0 && document.documentElement.scrollTop === 0 && document.body.scrollTop === 0 && (!b || b.scrollTop === 0)`);
  // The order is unmistakable: carriage numbers 1..n in order, each right of the last on its row or on a lower row, rows top to bottom, engine first.
  const orderProblems = () => P.evalJs(`
    const out = [], R = (e) => e.getBoundingClientRect(), cars = [...document.querySelectorAll('.nt-car')], eng = R(document.querySelector('.nt-engine'));
    if (SQ.ui.sizeClass() === 'phone') cars.forEach((c, k) => { const num = c.querySelector('.nt-num'); if (!num || getComputedStyle(num).display === 'none') { out.push('carriage ' + (k + 1) + ' has no visible number'); return; }
      if (num.textContent !== String(k + 1)) out.push('carriage ' + (k + 1) + ' is numbered ' + num.textContent);
      const nr = R(num), cr = R(c); if (nr.left < cr.left - 8 || nr.right > cr.right + 1 || nr.top < cr.top - 14) out.push('number ' + (k + 1) + ' is not on its carriage'); });
    cars.forEach((c, k) => { if (!k) return; const a = R(cars[k - 1]), b = R(c); const sameRow = Math.abs(a.top - b.top) < 4; if (!(sameRow ? b.left > a.right : b.top > a.bottom)) out.push('carriage ' + (k + 1) + ' does not come after ' + k); });
    if (R(cars[0]).left < eng.right - 1 && Math.abs(R(cars[0]).top - eng.top) < 200) out.push('first carriage is not after the engine');
    const rows = new Set(cars.map((c) => Math.round(R(c).top / 8))).size;
    if (SQ.ui.sizeClass() === 'phone') { if (rows < 2) out.push('phone train is not on two rows'); if (!document.querySelector('.nt-link')) out.push('no link where the track turns the corner'); }
    else if (rows !== 1) out.push('short train is not on one row');
    return out;`);

  const phoneSizes = [[390, 660], [360, 600], [960, 540]].filter(([w, hh]) => !process.env.SQ_TRAIN_PHONE_ONLY || process.env.SQ_TRAIN_PHONE_ONLY.split(',').includes(w + 'x' + hh));   // SQ_TRAIN_PHONE_ONLY=960x540: debug filter
  for (const [w, hh] of phoneSizes) {
    await P.size(w, hh);
    const cls = w < 600 ? 'phone' : 'short', sz = `${w}x${hh}`;
    ok(true, `--- ${sz} (${cls}) ---`);
    // perfect rounds: real touch drags (island 0 train 1: a watched drag, then tap-to-pick / tap-to-place only), layout checked on every train
    for (let island = 0; island < 3; island++) {
      await P.nav(pUrl(island, 7), 300);
      await pReady(0);
      ok(await P.evalJs(`SQ.ui.sizeClass() === '${cls}' && !document.querySelector('.is-rotate')`), `${sz} island ${island}: the app is in the ${cls} class`);
      const round = await P.evalJs(`JSON.parse(JSON.stringify(SQ.debug.round))`);
      for (let t = 0; t < 3; t++) {
        if (t > 0) await pReady(t);
        const tr = round.trains[t], unl = unlockedOf(tr), n = tr.cards.length, tag = `${sz} island ${island} train ${t + 1} (${tr.kind})`;
        const lp = await layoutProblems(P.evalJs, true), op = await orderProblems();
        ok(lp.length === 0 && op.length === 0, `${tag}: fits on screen, fonts and tap sizes ok, carriages numbered in order ${lp.concat(op).slice(0, 3).join(' | ')}`);
        ok(await P.evalJs(`const t = document.querySelector('.nt-tray').getBoundingClientRect(), tr = document.querySelector('.nt-train').getBoundingClientRect(); return t.bottom <= innerHeight && tr.top >= 0 && tr.bottom <= t.top + 1`), `${tag}: the train and the whole tray are on screen together`);
        if (tr.kind === 'fraction') {
          const widths = await P.evalJs(`return [...document.querySelectorAll('.nt-bar')].map(b=>{const i=b.querySelector('i'); return {got:i.getBoundingClientRect().width/b.clientWidth, num:+b.dataset.num, den:+b.dataset.den}})`);
          ok(widths.length === n && widths.every((x) => Math.abs(x.got - x.num / x.den) <= 0.02), `${tag}: fraction bar shading matches num/den`);
        }
        if (island === 0 && t === 0) {
          // a drag follows the finger and never scrolls the page; then the train is solved with taps only
          const k = unl[0], a = await P.need(`.nt-card[data-card="${k}"]`), b = await P.need(`.nt-slot[data-car="${k}"]`);
          await P.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
          let follow = true;
          for (let s = 1; s <= 9; s++) {
            const pt = { x: a.x + (b.x - a.x) * s / 9, y: a.y + (b.y - a.y) * s / 9 };
            await P.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt] }); await sleep(30);
            const c = await P.evalJs(`const e = document.querySelector('.nt-card[data-card="${k}"]'), r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, drag: e.classList.contains('is-dragging') }`);
            if (s >= 3 && (!c.drag || Math.abs(c.x - pt.x) > 12 || Math.abs(c.y - pt.y) > 12)) follow = false;
            if (!(await noScroll())) follow = false;
          }
          ok(follow, `${tag}: the dragged card follows the finger and nothing scrolls`);
          ok(await P.evalJs(`!!document.querySelector('.nt-slot.is-over')`), `${tag}: the carriage under the finger lights up`);
          await P.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(450);
          ok(await P.evalJs(`document.querySelector('.nt-slot[data-car="${k}"] .nt-card')?.dataset.card==='${k}'`), `${tag}: it dropped on the carriage under the finger`);
          for (const k2 of unl.slice(1)) { await P.tap(`.nt-card[data-card="${k2}"]`, undefined, 200); await P.tap(`.nt-car[data-carriage="${k2}"]`, undefined, 350); }
        } else {
          for (const k of unl) await P.dragSel(`.nt-card[data-card="${k}"]`, `.nt-slot[data-car="${k}"]`);
        }
        await P.wait(`document.querySelectorAll('.nt-slot .nt-card.is-right').length>=${unl.length}`, 'train solved', 5000);
        ok(await P.evalJs(`SQ.debug.trainState().mistakes===0 && document.querySelectorAll('.nt-card.is-locked .nt-badge').length===${n}`), `${tag}: right cards lock with a tick, no mistakes`);
        ok(await noScroll(), `${tag}: nothing scrolled`);
        if (tr.kind === 'sum') ok(await P.wait(`document.querySelectorAll('.nt-ans.is-shown').length===${n}`, 'answers', 3000).then(() => true, () => false), `${tag}: solved sentences reveal "= answer"`);
      }
      ok((await pStars()) === 3, `${sz} island ${island}: perfect touch run earns 3 stars`);
    }
    // a deliberate wrong arrangement on train 1 (one nudge, wrong cards back in the tray, right cards locked), then finish: 2 stars
    for (let island = 0; island < 3; island++) {
      await P.nav(pUrl(island, 8), 300);
      await pReady(0);
      const round = await P.evalJs(`JSON.parse(JSON.stringify(SQ.debug.round))`);
      for (let t = 0; t < 3; t++) {
        if (t > 0) await pReady(t);
        const tr = round.trains[t], unl = unlockedOf(tr), tag = `${sz} island ${island} train ${t + 1} (${tr.kind})`;
        if (t === 0) {
          const [u0, u1] = unl;
          for (const k of unl) await P.dragSel(`.nt-card[data-card="${k === u0 ? u1 : k === u1 ? u0 : k}"]`, `.nt-slot[data-car="${k}"]`);
          await P.wait(`!!document.querySelector('.nudge')`, 'nudge', 4000);
          await P.wait(`document.querySelectorAll('.nt-tray .nt-card').length===2`, 'wrong cards hop back', 4000);
          await sleep(900);
          const lpw = await layoutProblems(P.evalJs, true);
          ok(lpw.length === 0, `${tag}: layout clean after a wrong check ${lpw.slice(0, 3).join(' | ')}`);
          ok(await P.evalJs(`document.querySelectorAll('.nudge').length===1`), `${tag}: exactly one nudge`);
          ok((await P.evalJs(`SQ.debug.trainState().mistakes`)) === 1, `${tag}: one mistake`);
          ok(await P.evalJs(`[...document.querySelectorAll('.nt-tray .nt-card')].map(c=>+c.dataset.card).sort().join()===${JSON.stringify([u0, u1].sort().join())} && document.querySelectorAll('.nt-slot .nt-card.is-locked').length===${tr.cards.length - 2} && [...document.querySelectorAll('.nt-slot .nt-card.is-locked')].every(c=>c.querySelector('.nt-badge').textContent!=='')`), `${tag}: wrong cards back in the tray, right cards locked with a tick`);
          ok(await P.evalJs(`!document.querySelector('.nt-tray.is-empty')`), `${tag}: the tray does not say "All aboard!"`);
          for (const k of [u0, u1]) await P.dragSel(`.nt-card[data-card="${k}"]`, `.nt-slot[data-car="${k}"]`);
        } else for (const k of unl) await P.dragSel(`.nt-card[data-card="${k}"]`, `.nt-slot[data-car="${k}"]`);
      }
      ok((await pStars()) === 2, `${sz} island ${island}: one failed check gives 2 stars and play continued to the end`);
    }
  }
  ok(hp.problems.length === 0, 'phone runs: no console errors, exceptions or failed requests' + (hp.problems.length ? ': ' + hp.problems.slice(0, 3).join(' | ') : ''));

  ok(problems.length === 0, 'no console errors, exceptions or failed requests' + (problems.length ? ': ' + problems.slice(0, 3).join(' | ') : ''));
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nALL PASS: Number Train browser test');
}

main().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); failures++; }).finally(() => { cleanup(); process.exit(failures ? 1 : 0); });
