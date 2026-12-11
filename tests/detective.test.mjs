// Number Detective browser test. Run: node tests/detective.test.mjs
// Starts its own static server and headless Chrome (CDP) on reserved ports, and kills only those.
// Plays each island perfectly and with misses, checks layout, fonts and tap sizes at several viewports, saves screenshots.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(here, '..');
const shotDir = path.resolve(here, '../.shots');
const HTTP_PORT = process.env.NQ_DET_PORT || '8341';
const CDP_PORT = process.env.NQ_DET_CDP || '9451';
const BASE = `http://127.0.0.1:${HTTP_PORT}/`;
mkdirSync(shotDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', HTTP_PORT, '--bind', '127.0.0.1'], { cwd: siteDir, stdio: 'ignore' });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, '--no-first-run', '--mute-audio',
  '--user-data-dir=/tmp/chrome-nq-det', '--window-size=1024,768'], { stdio: 'ignore' });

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
    while (Date.now() - t < ms) { if (await evalJs(expr)) return true; await sleep(80); }
    throw new Error('timeout waiting for ' + label);
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(shotDir, name), Buffer.from(r.data, 'base64'));
  };
  const nav = async (url) => { await send('Page.navigate', { url }); await sleep(300); await wait(`document.readyState==='complete' && !!document.querySelector('.screen')`, 'load ' + url); await sleep(450); };
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
  const mouse = async (rect) => {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
    await sleep(120);
  };
  const click = async (sel) => {
    const rect = await evalJs(`const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; e.scrollIntoView({block:'nearest'}); const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}`);
    if (!rect) throw new Error('click target not found: ' + sel);
    await mouse(rect);
  };

  // Layout, fonts, tap targets. Returns a list of problems (empty = fine).
  const layoutProblems = () => evalJs(`
    const out = [];
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest('[hidden]'); };
    const dt = document.querySelector('.dt'); if (!dt) return ['no .dt'];
    const body = document.querySelector('.round-body');
    if (body.scrollHeight > body.clientHeight + 2 || body.scrollWidth > body.clientWidth + 2 || document.documentElement.scrollWidth > innerWidth) out.push('round body scrolls ' + body.scrollHeight + '/' + body.clientHeight);
    const list = document.querySelector('.dt-list');
    const listScrolls = list.scrollHeight > list.clientHeight + 1;
    const inView = (e, name) => { const r = e.getBoundingClientRect(); if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) out.push('off screen: ' + name + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round)); };
    const blocks = [...dt.querySelectorAll('.dt-story, .dt-bubble, .dt-stephead, .dt-instr, .dt-opt, .dt-hint, .dt-explain, .dt-solved, .dt-actions .btn')].filter(vis);
    blocks.forEach((e) => inView(e, e.className));
    for (let i = 0; i < blocks.length; i++) for (let j = i + 1; j < blocks.length; j++) {
      const a = blocks[i].getBoundingClientRect(), b = blocks[j].getBoundingClientRect();
      if (blocks[i].contains(blocks[j]) || blocks[j].contains(blocks[i])) continue;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 2 && h > 2) out.push('overlap: ' + blocks[i].className + ' / ' + blocks[j].className);
    }
    const lr = list.getBoundingClientRect();
    [...dt.querySelectorAll('.dt-row')].forEach((r) => {
      const b = r.getBoundingClientRect();
      if (b.height < 55.5) out.push('row under 56px: ' + Math.round(b.height));
      if (r.scrollHeight > r.clientHeight + 1 || r.scrollWidth > r.clientWidth + 1) out.push('row text clipped');
      if (!listScrolls && (b.top < lr.top - 1 || b.bottom > lr.bottom + 1)) out.push('row outside its panel');
    });
    [...dt.querySelectorAll('.dt-opt, .btn, .dt-explain, .dt-hint, .dt-bubble, .dt-solved, .dt-stephead')].filter(vis).forEach((e) => {
      if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) out.push('clipped: ' + e.className + ' ' + e.scrollWidth + 'x' + e.scrollHeight + ' in ' + e.clientWidth + 'x' + e.clientHeight);
    });
    [...dt.querySelectorAll('.dt-opt, .btn')].filter(vis).forEach((e) => { if (e.getBoundingClientRect().height < 55.5) out.push('tap target under 56px: ' + e.className); });
    // fonts: everything with its own text is at least 18px; questions, sentences, options, explanation at least 20 / 22
    const minFor = (e) => e.classList.contains('dt-q') || e.classList.contains('dt-opt') ? 22 : (e.closest('.dt-row') ? 20 : 18);
    [...dt.querySelectorAll('*')].filter(vis).forEach((e) => {
      const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!own) return;
      const fs = parseFloat(getComputedStyle(e).fontSize);
      if (fs < minFor(e) - 0.01) out.push('font ' + fs + 'px under ' + minFor(e) + ' on ' + e.className);
    });
    const dtr = dt.getBoundingClientRect(); if (dtr.bottom > innerHeight + 1) out.push('game area below the screen');
    return out;`);
  const fits = async (label) => {
    const p = await layoutProblems();
    if (p.length) console.log('  ' + p.slice(0, 6).join(' | '));
    ok(p.length === 0, 'layout, fonts, taps: ' + label);
  };

  const stars = () => evalJs(`document.querySelectorAll('[data-overlay="result"] .big-stars span:not(.is-empty)').length`);
  const waitResult = async (label) => { await wait(`!!document.querySelector('[data-overlay="result"]')`, 'result ' + label, 9000); await sleep(200); };
  const getRound = () => evalJs(`JSON.parse(JSON.stringify(SQ.debug.round))`);
  const url = (i, seed, extra = '') => `${BASE}?play=detective:${i}&unlock=1&seed=${seed}${extra}`;
  const clueCount = () => evalJs(`document.querySelectorAll('.dt-row.is-found').length`);
  const waitOpts = () => wait(`document.querySelectorAll('.dt-opt').length===3`, 'options');

  await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true }); await send('Page.enable'); await send('Log.enable');
  await size(1024, 650);

  /* ---------- play: perfect and with misses, on each island ---------- */
  async function play(i, mode) {
    await nav(url(i, 7));
    const r = await getRound();
    ok(!!r && r.sentences.length >= 5 && r.questions.length === 3, `island ${i} ${mode}: round loaded with ${r && r.sentences.length} sentences`);
    ok(await evalJs(`document.querySelectorAll('.dt-row').length===${r.sentences.length}`), `island ${i} ${mode}: one tappable card per sentence`);
    ok(await evalJs(`document.querySelector('.dt-clues').textContent==='Clues: 0 / ${r.questions[0].need.length}' && document.querySelector('.dt-step').textContent.includes('Find the clues') && document.querySelectorAll('.dt-opt').length===0`), `island ${i} ${mode}: step 1 shows the clue counter and no options yet`);
    for (let qi = 0; qi < 3; qi++) {
      const q = r.questions[qi];
      if (mode === 'misses' && qi === 0) {
        const wrong = r.sentences.map((_, n) => n).find((n) => !q.need.includes(n));
        await click(`.dt-row[data-i="${wrong}"]`);
        ok(await evalJs(`!!document.querySelector('.nudge') && !document.querySelector('.dt-hint').hidden && document.querySelector('.dt-row[data-i="${wrong}"]').classList.contains('is-tried') && document.querySelectorAll('.dt-row.is-found').length===0`), `island ${i}: a wrong sentence nudges, shows a hint and is dimmed, no clue counted`);
        await sleep(500);
        await shot(`detective-${i}-miss.png`);
        await fits(`island ${i} clue miss`);
        await click(`.dt-row[data-i="${wrong}"]`);
        await click('.dt-row.is-tried');
      }
      // find the clues
      for (let k = 0; k < q.need.length; k++) {
        await click(`.dt-row[data-i="${q.need[k]}"]`);
        ok(await evalJs(`document.querySelectorAll('.dt-row.is-found').length===${k + 1} && document.querySelector('.dt-clues').textContent.startsWith('Clues: ${k + 1} / ${q.need.length}')`), `island ${i} q${qi}: clue ${k + 1} of ${q.need.length} found and counted`);
        if (qi === 0 && k === 0 && mode === 'perfect' && q.need.length > 1) { await sleep(300); await shot(`detective-${i}-clues.png`); await fits(`island ${i} first clue found`); }
      }
      await waitOpts();
      ok(await evalJs(`document.querySelector('.dt-step').textContent.includes('Which sum solves it?') && document.querySelectorAll('.dt-row.is-found').length===${q.need.length}`), `island ${i} q${qi}: step 2 opens with the clues still marked`);
      if (qi === 0 && mode === 'perfect') { await sleep(500); await shot(`detective-${i}-sum.png`); await fits(`island ${i} step 2`); }
      if (mode === 'misses' && qi === 0) {
        const wrong = [0, 1, 2].filter((n) => n !== q.answer)[0];
        const before = await evalJs(`!!document.querySelector('.nudge')`);
        await click(`.dt-opt[data-o="${wrong}"]`);
        ok(await evalJs(`!!document.querySelector('.nudge') && document.querySelector('.nudge').textContent.includes(${JSON.stringify(q.whyNot[wrong])}) && !document.querySelector('.dt-hint').hidden && document.querySelector('.dt-opt[data-o="${wrong}"]').classList.contains('is-tried')`), `island ${i} q${qi}: a wrong sum nudges with why, shows the hint and dims the option`);
        if (qi === 0) { await sleep(300); await shot(`detective-${i}-sum-miss.png`); await fits(`island ${i} step 2 miss`); }
        await click(`.dt-opt[data-o="${wrong}"]`);
      }
      await click(`.dt-opt[data-o="${q.answer}"]`);
      ok(await evalJs(`document.querySelector('.dt-opt[data-o="${q.answer}"]').classList.contains('is-right') && !document.querySelector('.dt-explain').hidden && document.querySelector('.dt-explain').textContent===${JSON.stringify(q.explain)} && document.querySelectorAll('.dt-row.is-found').length===${q.need.length}`), `island ${i} q${qi}: right sum is green, explanation shown, clues stay highlighted`);
      ok(await evalJs(`document.querySelector('.round-progress').textContent.includes('${qi + 1} of 3 questions')`), `island ${i} q${qi}: progress advances`);
      if (qi === 0 && mode === 'perfect') { await sleep(500); await shot(`detective-${i}-right.png`); await fits(`island ${i} right answer`); }
      if (qi < 2) {
        await click('[data-act="dt-next"]');
        ok(await evalJs(`document.querySelector('.dt-q').textContent===${JSON.stringify(r.questions[qi + 1].q)} && document.querySelectorAll('.dt-opt').length===0 && document.querySelectorAll('.dt-row.is-found').length===0`), `island ${i} q${qi}: Next shows question ${qi + 2} fresh`);
      }
    }
    ok(await evalJs(`document.querySelector('.dt-solved').textContent.includes('Case solved!')`), `island ${i} ${mode}: Case solved! line`);
    await sleep(300);
    if (mode === 'perfect') { await shot(`detective-${i}-solved.png`); await fits(`island ${i} solved`); }
    await waitResult(`island ${i} ${mode}`);
    const s = await stars();
    if (mode === 'perfect') ok(s === 3, `island ${i} perfect: 3 stars (got ${s})`);
    else ok(s === 2, `island ${i} with misses: 2 stars (got ${s})`);
  }
  for (let i = 0; i < 3; i++) { await play(i, 'perfect'); await play(i, 'misses'); }

  /* ---------- different seeds give different numbers ---------- */
  for (let i = 0; i < 3; i++) {
    await nav(url(i, 1)); const a = await getRound();
    await nav(url(i, 2)); const b = await getRound();
    ok(JSON.stringify(a.sentences) !== JSON.stringify(b.sentences) && JSON.stringify(a.questions.map((q) => q.options)) !== JSON.stringify(b.questions.map((q) => q.options)), `island ${i}: seeds 1 and 2 give different stories and numbers`);
    await nav(url(i, 1)); const c = await getRound();
    ok(JSON.stringify(a) === JSON.stringify(c), `island ${i}: the same seed gives the same round`);
  }

  /* ---------- layout at every viewport, with and without ?widefont=1, on the longest stories ---------- */
  await nav(BASE + '?unlock=1');
  const worst = await evalJs(`const out = []; for (let i = 0; i < 3; i++) { const d = SQ.rounds.detective[i]; let best = -1, bestSeed = 1; for (let s = 1; s <= 300; s++) { const r = d.make(SQ.maths.rngFor(s, d.id)); const score = r.sentences.join(' ').length + Math.max.apply(null, r.questions.map((q) => q.q.length)) * 2 + Math.max.apply(null, r.questions.map((q) => q.explain.length + q.whyNot.join(' ').length / 3)); if (score > best) { best = score; bestSeed = s; } } out.push(bestSeed); } return out`);
  console.log('  longest-story seeds per island: ' + worst.join(', '));
  const VIEWS = [[1024, 650], [1133, 640], [1366, 900], [768, 900], [744, 1010]];
  for (const [w, h] of VIEWS) {
    await size(w, h);
    for (const wide of [false, true]) {
      for (let i = 0; i < 3; i++) {
        const tag = `${w}x${h}${wide ? ' widefont' : ''} island ${i}`;
        await nav(url(i, worst[i], wide ? '&widefont=1' : ''));
        const r = await getRound();
        let bad = [];
        const collect = async (label) => { const p = await layoutProblems(); if (p.length) bad.push(label + ': ' + p.slice(0, 3).join(' / ')); };
        for (let qi = 0; qi < 3; qi++) {
          const q = r.questions[qi];
          const wrongRow = r.sentences.map((_, n) => n).filter((n) => !q.need.includes(n))[0];
          await click(`.dt-row[data-i="${wrongRow}"]`); await sleep(550); await collect(`q${qi} clue miss`);
          for (const n of q.need) await click(`.dt-row[data-i="${n}"]`);
          await waitOpts(); await sleep(250); await collect(`q${qi} step 2`);
          const wrong = [0, 1, 2].filter((n) => n !== q.answer);
          await click(`.dt-opt[data-o="${wrong[0]}"]`); await click(`.dt-opt[data-o="${wrong[1]}"]`); await sleep(550); await collect(`q${qi} two sum misses`);
          await click(`.dt-opt[data-o="${q.answer}"]`); await sleep(400); await collect(`q${qi} right`);
          if (qi === 0 && w === 1024 && h === 650 && wide) await shot(`detective-${i}-1024x650-widefont-right.png`);
          if (qi === 2 && wide && w === 768) await shot(`detective-${i}-768x900-widefont-solved.png`);
          if (qi < 2) await click('[data-act="dt-next"]');
        }
        if (bad.length) bad.forEach((b) => console.log('  ' + b));
        ok(bad.length === 0, `layout, fonts, taps over a whole round: ${tag}`);
        if (!wide && i === 0 && w === 768) await shot(`detective-${i}-768x900-solved.png`);
      }
    }
  }
  // portrait screenshots of the middle state, for eyeballing
  for (const [w, h, name] of [[768, 900, '768x900'], [744, 1010, '744x1010'], [1366, 900, '1366x900']]) {
    await size(w, h);
    for (let i = 0; i < 3; i++) {
      await nav(url(i, 7)); const r = await getRound(); const q = r.questions[0];
      await click(`.dt-row[data-i="${q.need[0]}"]`);
      await click(`.dt-row[data-i="${r.sentences.map((_, n) => n).find((n) => !q.need.includes(n))}"]`);
      await sleep(300); await shot(`detective-${i}-${name}-clues.png`);
      for (const n of q.need) await click(`.dt-row[data-i="${n}"]`);
      await waitOpts(); await click(`.dt-opt[data-o="${[0, 1, 2].find((n) => n !== q.answer)}"]`); await sleep(400);
      await shot(`detective-${i}-${name}-sum.png`);
    }
  }

  ok(problems.length === 0, 'zero console errors and failed requests' + (problems.length ? ': ' + problems.join(' | ') : ''));
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  ws.close();
}

main().catch((e) => { console.log('ERROR ' + e.message); failures++; }).finally(() => { cleanup(); process.exit(failures ? 1 : 0); });
