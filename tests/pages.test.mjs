// Number Quest Treasure Trail (pages) browser test. Run: node tests/pages.test.mjs
// Starts its own static server and headless Chrome (CDP) on reserved ports, and kills only those.
// Env: SQ_PAGES_PORT (default 8342), SQ_PAGES_CDP (default 9452).
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(here, '..');
const shotDir = path.resolve(here, '../.shots');
const HTTP_PORT = process.env.SQ_PAGES_PORT || '8342';
const CDP_PORT = process.env.SQ_PAGES_CDP || '9452';
const BASE = `http://127.0.0.1:${HTTP_PORT}/`;
mkdirSync(shotDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', HTTP_PORT, '--bind', '127.0.0.1'], { cwd: siteDir, stdio: 'ignore' });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, '--no-first-run', '--mute-audio',
  '--user-data-dir=/tmp/chrome-nq-pages', '--window-size=1024,768'], { stdio: 'ignore' });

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
    if (d.method === 'Runtime.exceptionThrown') problems.push('exception: ' + JSON.stringify(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text) + ' at ' + (d.params.exceptionDetails.url || '') + ':' + d.params.exceptionDetails.lineNumber);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'log' && d.params.args[0]?.value === 'OUT') console.log('  ' + d.params.args.map((a) => a.value).join(' '));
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
  const mouse = async (rect) => {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
    await sleep(140);
  };
  const click = async (sel) => {
    const rect = await evalJs(`const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}`);
    if (!rect) throw new Error('click target not found: ' + sel);
    await mouse(rect);
  };
  const stars = () => evalJs(`document.querySelectorAll('[data-overlay="result"] .big-stars span:not(.is-empty)').length`);
  const waitResult = async (label) => { await wait(`!!document.querySelector('[data-overlay="result"]')`, 'result ' + label, 9000); await sleep(200); };
  const round = () => evalJs(`JSON.parse(JSON.stringify(SQ.debug.round))`);
  const url = (isl, seed, extra = '') => `${BASE}?play=pages:${isl}&seed=${seed}&unlock=1${extra}`;

  /* ---------- layout report: everything the brief says must hold, checked in code ---------- */
  const layoutReport = () => evalJs(`
    const out = [];
    const body = document.querySelector('.round-body'); if (!body) return ['no round body'];
    const vw = innerWidth, vh = innerHeight;
    const R = (e) => e.getBoundingClientRect();
    const cls = (e) => (e.getAttribute('class') || e.tagName);
    const visible = (e) => { const r = R(e); return r.width > 0 && r.height > 0; };
    [...body.querySelectorAll('*')].forEach((e) => {
      if (e.closest('.nudge') || !visible(e)) return;
      const r = R(e);
      if (r.left < -1 || r.right > vw + 1 || r.top < -1 || r.bottom > vh + 1) out.push('off screen: ' + cls(e) + ' ' + Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.right) + ',' + Math.round(r.bottom));
    });
    if (body.scrollHeight > body.clientHeight + 2 || body.scrollWidth > body.clientWidth + 2) out.push('body scrolls ' + body.scrollHeight + '/' + body.clientHeight);
    if (document.documentElement.scrollWidth > vw) out.push('page wider than the screen');
    // blocks stacked with no overlap
    const stack = ['.pg-card', '.pg-model', '.pg-qrow', '.pg-opts', '.pg-foot'].map((s) => [s, document.querySelector(s)]);
    for (let i = 0; i + 1 < stack.length; i++) { const a = R(stack[i][1]), b = R(stack[i + 1][1]); if (b.top < a.bottom - 1) out.push('overlap: ' + stack[i][0] + ' and ' + stack[i + 1][0]); }
    const tr = R(document.querySelector('.pg-trail')), mn = R(document.querySelector('.pg-main'));
    if (!(tr.right <= mn.left + 1 || tr.bottom <= mn.top + 1)) out.push('overlap: trail and page');
    const ob = [...document.querySelectorAll('.pg-opt')].map(R);
    for (let i = 0; i + 1 < ob.length; i++) if (ob[i + 1].left < ob[i].right - 1) out.push('overlap: answer buttons');
    const qr = [...document.querySelectorAll('.pg-qrow > *')].map(R);
    for (let i = 0; i + 1 < qr.length; i++) if (qr[i + 1].left < qr[i].right - 1 && qr[i + 1].top < qr[i].bottom - 1) out.push('overlap: question and read button');
    // text is not clipped and does not need to scroll
    const tb = document.querySelector('.pg-textbox'); if (tb.scrollHeight > tb.clientHeight + 1) out.push('story text needs scrolling');
    ['.pg-badge', '.pg-text', '.pg-q', '.pg-opt', '.pg-explain', '.pg-next', '.read-btn'].forEach((s) => document.querySelectorAll(s).forEach((e) => {
      if (!visible(e)) return;
      if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) out.push('text clipped: ' + s + ' ' + e.scrollWidth + 'x' + e.scrollHeight + ' in ' + e.clientWidth + 'x' + e.clientHeight);
    }));
    // the model: every part sits inside the model box, and inside its own svg
    const box = R(document.querySelector('.pg-model'));
    document.querySelectorAll('.pg-model-in *').forEach((e) => { if (!visible(e)) return; const r = R(e); if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) out.push('model part outside its box: ' + cls(e)); });
    const sv = document.querySelector('.pg-model svg');
    if (sv) { const s = R(sv); sv.querySelectorAll('*').forEach((e) => { if (!visible(e)) return; const r = R(e); if (r.left < s.left - 1 || r.right > s.right + 1 || r.top < s.top - 1 || r.bottom > s.bottom + 1) out.push('svg part outside the picture: ' + cls(e) + ' ' + (e.textContent || '').slice(0, 6)); }); }
    // type size: nothing under 18px; question and answers 22px or more
    [...document.querySelectorAll('.pg *')].forEach((e) => {
      if (e.closest('svg') || !visible(e)) return;
      const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!own) return;
      const fs = parseFloat(getComputedStyle(e).fontSize);
      if (fs < 17.99) out.push('font under 18px: ' + cls(e) + ' ' + fs);
    });
    ['.pg-q', '.pg-opt'].forEach((s) => document.querySelectorAll(s).forEach((e) => { const fs = parseFloat(getComputedStyle(e).fontSize); if (fs < 21.99) out.push('font under 22px: ' + s + ' ' + fs); }));
    document.querySelectorAll('.pg svg text.pg-svgtext').forEach((t) => { const m = t.getScreenCTM(); const fs = parseFloat(getComputedStyle(t).fontSize) * m.a; if (fs < 17.99) out.push('picture label under 18px: ' + t.textContent + ' ' + fs.toFixed(1)); });
    // tap targets
    ['.pg-opt', '.read-btn', '.pg-next'].forEach((s) => document.querySelectorAll(s).forEach((e) => { if (visible(e) && R(e).height < 55.5) out.push('tap target under 56px: ' + s + ' ' + R(e).height.toFixed(1)); }));
    return out;`);
  const layoutOk = async (label) => {
    const rep = await layoutReport();
    ok(rep.length === 0, 'layout: ' + label + (rep.length ? '  -> ' + [...new Set(rep)].slice(0, 4).join(' | ') : ''));
  };
  const SIZES = process.env.SQ_PAGES_SIZES ? process.env.SQ_PAGES_SIZES.split(',').map((x) => x.split('x').map(Number)) : [[1024, 650], [1133, 640], [1366, 900], [768, 900], [744, 1010]]; // env: debug only
  const sweep = async (label) => {
    for (const wide of [false, true]) {
      await evalJs(`document.documentElement.classList.toggle('widefont', ${wide}); return 1`);
      for (const [w, h] of SIZES) { await size(w, h); await sleep(130); await layoutOk(`${label} ${w}x${h}${wide ? ' widefont' : ''}`); }
    }
    await evalJs(`document.documentElement.classList.remove('widefont'); return 1`);
  };

  await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true }); await send('Page.enable'); await send('Log.enable');
  await size(1024, 650);
  await nav(BASE + '?unlock=1');

  /* ---------- registered, 3 islands ---------- */
  ok(await evalJs(`SQ.rounds.pages.length===3 && !!SQ.games.pages && SQ.rounds.pages.every((r,i)=>r.id==='pages-'+i && typeof r.make==='function')`), 'pages: three generated rounds and a registered game');

  /* ---------- find seeds that show each model flavour as page 1 ---------- */
  const found = await evalJs(`
    const best = {}, seedsFor = {coinsBoth: null, clocks: [[], [], []]};
    for (let isl = 0; isl < 3; isl++) for (let seed = 1; seed <= 300; seed++) {
      const r = SQ.rounds.pages[isl].make(SQ.maths.rngFor(seed, SQ.rounds.pages[isl].id));
      r.pages.forEach((p, i) => {
        const c = p.check; let v = c.op;
        if (c.op === 'missing') v += ':' + (c.form.indexOf('×') >= 0 ? 'times' : (c.form.indexOf('+') >= 0 ? 'plus' : (c.form.charAt(0) === '□' ? 'minus-start' : 'minus-take')));
        if (c.op === 'pattern') v += ':' + c.rule.type + c.rule.step;
        const key = isl + '|' + p.kind + '|' + p.model.type + '|' + v;
        if (!best[key] || (best[key].i !== 0 && i === 0)) best[key] = { key, isl, seed, i, kind: p.kind, type: p.model.type, v };
        if (p.model.type === 'clock' && i === 0 && seedsFor.clocks[isl].length < 7 && !seedsFor.clocks[isl].some((s) => s.h === c.h && s.m === c.m)) seedsFor.clocks[isl].push({ seed, h: c.h, m: c.m });
        if (c.op === 'coins' && !seedsFor.coinsBoth && c.coins.indexOf(100) >= 0 && c.coins.indexOf(200) >= 0 && c.coins.indexOf(50) >= 0) seedsFor.coinsBoth = { isl, seed, i };
      });
    }
    return { cases: Object.values(best), extra: seedsFor };`);
  const types = new Set(found.cases.map((c) => c.type));
  ok(['numberline', 'array', 'groups', 'clock', 'coins', 'pattern'].every((t) => types.has(t)), 'pages: every model type is generated: ' + [...types].join(', '));
  console.log(`  ${found.cases.length} page flavours to check`);

  /* ---------- model checks in the DOM ---------- */
  const domModel = (pg) => {
    const t = pg.model.type;
    return evalJs(`
      const m = document.querySelector('.pg-model');
      const t = ${JSON.stringify(t)};
      if (t === 'clock') {
        const ang = (s) => { const x = /rotate\\(([-\\d.]+)/.exec(document.querySelector(s).getAttribute('transform')); return x ? parseFloat(x[1]) : NaN; };
        return { hour: ang('.pg-hand-hour'), min: ang('.pg-hand-min'), nums: [...m.querySelectorAll('.pg-clock-num')].map((e) => e.textContent) };
      }
      if (t === 'coins') {
        const coins = [...m.querySelectorAll('.pg-coin')].map((e) => ({ label: e.textContent.trim(), w: e.getBoundingClientRect().width, clip: getComputedStyle(e).clipPath }));
        return { coins };
      }
      if (t === 'array') return { items: m.querySelectorAll('.pg-item').length };
      if (t === 'groups') return { pods: m.querySelectorAll('.pg-pod').length, items: m.querySelectorAll('.pg-item').length };
      if (t === 'pattern') return { tiles: [...m.querySelectorAll('.pg-tile')].map((e) => e.textContent.trim()) };
      return { labels: [...m.querySelectorAll('.pg-nl-label')].map((e) => e.textContent), hops: [...m.querySelectorAll('.pg-nl-hoplabel')].map((e) => e.textContent) };`);
  };
  const cents = (s) => (/^\$(\d+)$/.test(s) ? Number(s.slice(1)) * 100 : /^(\d+)c$/.test(s) ? Number(s.slice(0, -1)) : NaN);
  async function checkModelDom(pg, label) {
    const d = await domModel(pg), c = pg.check, t = pg.model.type;
    if (t === 'clock') {
      const wantMin = c.m * 6, wantHour = (c.h % 12) * 30 + c.m * 0.5;
      const diff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
      ok(diff(d.min, wantMin) <= 1 && diff(d.hour, wantHour) <= 1, `${label}: clock hands ${c.h}:${String(c.m).padStart(2, '0')} -> minute ${d.min}° (want ${wantMin}°), hour ${d.hour}° (want ${wantHour}°)`);
      ok(d.nums.join(',') === '1,2,3,4,5,6,7,8,9,10,11,12', `${label}: clock face has the numbers 1 to 12`);
    } else if (t === 'coins') {
      const total = d.coins.reduce((s, x) => s + cents(x.label), 0), want = c.coins.reduce((s, x) => s + x, 0);
      ok(d.coins.length === c.coins.length && total === want && d.coins.every((x) => [5, 10, 20, 50, 100, 200].indexOf(cents(x.label)) >= 0), `${label}: drawn coins sum to ${want} (${d.coins.map((x) => x.label).join(' ')})`);
      const w = (v) => d.coins.find((x) => cents(x.label) === v)?.w;
      if (w(100) && w(200)) ok(w(200) < w(100), `${label}: the $2 coin (${w(200)}px) is smaller than the $1 coin (${w(100)}px)`);
      const fifty = d.coins.find((x) => x.label === '50c');
      if (fifty) ok((fifty.clip.match(/%/g) || []).length === 24, `${label}: the 50c coin has twelve sides`);
    } else if (t === 'array') ok(d.items === c.a * c.b, `${label}: array has ${c.a} x ${c.b} = ${c.a * c.b} items (got ${d.items})`);
    else if (t === 'groups') {
      const g = c.op === 'share' ? [c.groups, c.total / c.groups] : [pg.model.groups, pg.model.per];
      ok(d.pods === g[0] && d.items === g[0] * g[1], `${label}: ${g[0]} groups of ${g[1]} drawn (got ${d.pods} groups, ${d.items} items)`);
    } else if (t === 'pattern') ok(d.tiles.length === 6 && d.tiles.filter((x) => x === '?').length === 1 && d.tiles.every((x, i) => (c.tiles[i] === null ? x === '?' : x === String(c.tiles[i]))), `${label}: pattern tiles match, one blank`);
    else ok(d.labels.length === pg.model.points.length && d.hops.length === pg.model.hops.length && d.labels.indexOf(String(pg.options[pg.answer])) < 0, `${label}: number line labels drawn, the answer is not printed on it`);
  }

  /* ---------- each flavour of page: model, layout at every size, screenshots, both states ---------- */
  async function gotoPage(isl, seed, idx) {
    await size(1024, 650);
    await nav(url(isl, seed));
    for (let k = 0; k < idx; k++) {
      const pg = (await round()).pages[k];
      await click(`.pg-opt[data-i="${pg.answer}"]`); await click('[data-act="pg-next"]');
    }
  }
  const slug = (c) => `${c.kind}-${c.type === 'numberline' || c.type === 'groups' ? c.type + '-' : ''}${c.v}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+$/, '');
  const ONLY = process.env.SQ_PAGES_ONLY || ''; // debug: only flavours whose label contains this text, and nothing after them
  for (const c of found.cases) {
    const label = `island ${c.isl} ${c.kind} (${c.type}, ${c.v}, seed ${c.seed})`;
    if (ONLY && label.indexOf(ONLY) < 0) continue;
    await gotoPage(c.isl, c.seed, c.i);
    const pg = (await round()).pages[c.i];
    await checkModelDom(pg, label);
    await sleep(450);
    await shot(`pages-${c.isl}-${slug(c)}-question.png`);
    await sweep(label + ' question');
    await size(1024, 650); await sleep(250);
    await click(`.pg-opt[data-i="${pg.answer}"]`); await sleep(750);
    const st = await evalJs(`return {eh: document.querySelector('.pg-explain').hidden, nh: document.querySelector('.pg-next').hidden, t: document.querySelector('.pg-explain').textContent, opt: document.querySelector('.pg-opt[data-i="${pg.answer}"]').className}`);
    ok(!st.eh && !st.nh && st.t === pg.explain, label + ': right answer shows its explanation and Next' + (st.t === pg.explain && !st.eh && !st.nh ? '' : ' ' + JSON.stringify(st) + ' want ' + pg.explain));
    await size(768, 900); await sleep(150);
    await shot(`pages-${c.isl}-${slug(c)}-right-portrait.png`);
    await sweep(label + ' right answer');
  }

  if (ONLY) { console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED (partial run)'); ws.close(); return; }

  /* ---------- clock hands: many different times ---------- */
  for (let isl = 0; isl < 2; isl++) for (const s of found.extra.clocks[isl]) {
    await size(1024, 650); await nav(url(isl, s.seed));
    await checkModelDom((await round()).pages[0], `clock island ${isl} seed ${s.seed}`);
  }
  // coins: a set with 50c, $1 and $2 together
  if (found.extra.coinsBoth) {
    const s = found.extra.coinsBoth;
    await gotoPage(s.isl, s.seed, s.i);
    const pg = (await round()).pages[s.i];
    await checkModelDom(pg, `coins with 50c, $1 and $2 (seed ${s.seed})`);
    await sleep(450);
    await shot(`pages-${s.isl}-coins-all-types.png`);
  } else ok(false, 'found a coin set with 50c, $1 and $2');

  /* ---------- full plays, per island ---------- */
  async function play(isl, seed, mode) {
    await size(1024, 650);
    await nav(url(isl, seed));
    const r = await round();
    ok(await evalJs(`document.querySelectorAll('.pg-stone').length===4 && !!document.querySelector('.pg-chest') && !!document.querySelector('.pg-pip')`), `island ${isl} ${mode}: trail has 4 stones, chest, Pip`);
    let missCount = 0;
    for (let pi = 0; pi < 4; pi++) {
      const p = r.pages[pi];
      ok(await evalJs(`document.querySelector('.pg-badge').textContent===${JSON.stringify(p.kind)} && document.querySelectorAll('.pg-opt').length===3 && [...document.querySelectorAll('.pg-opt')].map(b=>b.textContent).join('|')===${JSON.stringify(p.options.join('|'))} && document.querySelector('.pg-q').textContent===${JSON.stringify(p.q)}`), `island ${isl} ${mode} p${pi}: badge ${p.kind}, question and 3 options shown`);
      if (mode === 'perfect' && pi === 1) { await click('.read-btn'); await click('.read-btn'); }
      const wantMiss = mode === 'misses' && pi < (mode === 'misses' ? 3 : 0);
      if (wantMiss) {
        const wrong = [0, 1, 2].find((i) => i !== p.answer);
        await click(`.pg-opt[data-i="${wrong}"]`);
        missCount++;
        ok(await evalJs(`!!document.querySelector('.nudge') && document.querySelector('.nudge-bubble').textContent===${JSON.stringify(p.hint)}`), `island ${isl} p${pi}: a wrong answer nudges with the hint "${p.hint}"`);
        if (pi === 0) await shot(`pages-${isl}-miss-nudge.png`);
        await sleep(600);
        ok(await evalJs(`const b=document.querySelector('.pg-opt[data-i="${wrong}"]'); return b.disabled && b.classList.contains('pg-dim') && document.querySelector('.pg-explain').hidden && !document.querySelector('.pg-opt[data-i="${p.answer}"]').disabled`), `island ${isl} p${pi}: the wrong answer dims, play continues`);
      }
      await click(`.pg-opt[data-i="${p.answer}"]`);
      ok(await evalJs(`document.querySelector('.pg-opt[data-i="${p.answer}"]').classList.contains('is-right') && !document.querySelector('.pg-explain').hidden && !document.querySelector('.pg-next').hidden && document.querySelector('.round-progress').textContent.includes('${pi + 1} of 4 pages')`), `island ${isl} ${mode} p${pi}: right answer, explanation, Next, progress`);
      await sleep(750);
      if (mode === 'perfect' && pi === 1) await shot(`pages-${isl}-play-right.png`);
      if (pi < 3) {
        ok(await evalJs(`!!document.querySelectorAll('.pg-stone')[${pi + 1}].querySelector('.pg-pip')`), `island ${isl} p${pi}: Pip hopped to the next stone`);
        await click('[data-act="pg-next"]');
      } else {
        ok(await evalJs(`!!document.querySelector('.pg-chest .pg-pip')`), `island ${isl}: Pip reaches the treasure`);
        if (mode === 'perfect') await click('[data-act="pg-next"]');
      }
    }
    await waitResult(`island ${isl} ${mode}`);
    const s = await stars();
    if (mode === 'perfect') ok(s === 3, `island ${isl} perfect run: 3 stars (got ${s})`);
    else ok(s === 1, `island ${isl} run with ${missCount} misses: 1 star (got ${s})`);
    return s;
  }
  for (let isl = 0; isl < 3; isl++) {
    await play(isl, 7, 'perfect');
    await play(isl, 11, 'misses');
  }
  // one miss: 2 stars
  {
    await nav(url(0, 5)); const r = await round();
    await click(`.pg-opt[data-i="${[0, 1, 2].find((i) => i !== r.pages[0].answer)}"]`);
    for (let pi = 0; pi < 4; pi++) { await click(`.pg-opt[data-i="${r.pages[pi].answer}"]`); await sleep(200); await click('[data-act="pg-next"]'); }
    await waitResult('one miss');
    const s = await stars(); ok(s === 2, `island 0 with one miss: 2 stars (got ${s})`);
  }

  /* ---------- the longest hint (coins) fits in the top bar, landscape and portrait, also with wide letters ---------- */
  {
    const c = found.cases.find((x) => x.isl === 1 && x.type === 'coins');
    for (const [w, h] of [[1024, 650], [768, 900], [744, 1010]]) {
      await gotoPage(c.isl, c.seed, c.i); await size(w, h); await sleep(250);
      await evalJs(`document.documentElement.classList.add('widefont'); return 1`);
      const pg = (await round()).pages[c.i];
      await click(`.pg-opt[data-i="${[0, 1, 2].find((i) => i !== pg.answer)}"]`); await sleep(900);
      const nb = await evalJs(`const b=document.querySelector('.nudge-bubble'), t=document.querySelector('.round-top'); if(!b) return null; const r=b.getBoundingClientRect(), q=t.getBoundingClientRect(); return {top:r.top-q.top, bottom:q.bottom-r.bottom, left:r.left, right:innerWidth-r.right}`);
      ok(nb && nb.top >= -1 && nb.bottom >= -1 && nb.left >= 0 && nb.right >= 0, `the hint bubble fits in the top bar at ${w}x${h} widefont: ${JSON.stringify(nb)}`);
      if (w === 768) await shot('pages-1-nudge-portrait.png');
    }
    await evalJs(`document.documentElement.classList.remove('widefont'); return 1`);
  }

  /* ---------- different seeds give different numbers ---------- */
  for (let isl = 0; isl < 3; isl++) {
    await nav(url(isl, 1)); const a = JSON.stringify(await round());
    await nav(url(isl, 2)); const b = JSON.stringify(await round());
    await nav(url(isl, 1)); const a2 = JSON.stringify(await round());
    ok(a !== b && a === a2, `island ${isl}: seed 1 and seed 2 differ, seed 1 repeats`);
  }
  // no ?seed= flag: fresh numbers each visit
  {
    await nav(`${BASE}?play=pages:0&unlock=1`); const a = JSON.stringify(await round());
    await nav(`${BASE}?play=pages:0&unlock=1`); const b = JSON.stringify(await round());
    ok(a !== b, 'island 0 without ?seed= gives new numbers every visit');
  }

  ok(problems.length === 0, 'zero console errors and failed requests' + (problems.length ? ': ' + problems.join(' | ') : ''));
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  ws.close();
}

main().catch((e) => { console.log('ERROR ' + e.message); failures++; }).finally(() => { cleanup(); process.exit(failures ? 1 : 0); });
