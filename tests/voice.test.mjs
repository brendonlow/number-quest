// Number Quest voice test. Run: node tests/voice.test.mjs
// Unit-tests SQ.speech.rank, then drives the real UI with a stubbed speechSynthesis. Starts its own server + headless Chrome, kills only those.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(here, '..');
const HTTP_PORT = process.env.SQ_VOICE_PORT || '8331';
const CDP_PORT = process.env.SQ_VOICE_CDP || '9441';
const SHOT_DIR = process.env.SQ_VOICE_SHOTS || new URL('../.shots', import.meta.url).pathname;
const BASE = `http://127.0.0.1:${HTTP_PORT}/`;
mkdirSync(SHOT_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', HTTP_PORT, '--bind', '127.0.0.1'], { cwd: siteDir, stdio: 'ignore' });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, '--no-first-run', '--mute-audio',
  '--user-data-dir=/tmp/chrome-nq-voice', '--window-size=1024,768'], { stdio: 'ignore' });

let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };
const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} };

// Installed before every page load. sessionStorage.sqstub = 'none' removes speech entirely.
const STUB = `(() => {
  if (sessionStorage.getItem('sqstub') === 'none') { try { delete window.speechSynthesis; } catch (e) {} return; }
  const V = (name, lang, uri) => ({ name, lang, voiceURI: uri || name, localService: true, default: false });
  window.__voices = [
    V('Catherine', 'en-AU', 'com.apple.voice.compact.en-AU.Catherine'), V('Gordon', 'en-AU', 'com.apple.voice.compact.en-AU.Gordon'),
    V('Karen', 'en-AU', 'com.apple.voice.compact.en-AU.Karen'), V('Lee', 'en-AU', 'com.apple.voice.compact.en-AU.Lee'),
    V('Daniel', 'en-GB', 'com.apple.voice.compact.en-GB.Daniel'), V('Samantha', 'en-US', 'com.apple.voice.compact.en-US.Samantha'),
    V('Moira', 'en-IE', 'com.apple.voice.compact.en-IE.Moira'), V('Rishi', 'en-IN', 'com.apple.voice.compact.en-IN.Rishi'),
    V('Tessa', 'en-ZA', 'com.apple.voice.compact.en-ZA.Tessa'), V('Fred', 'en-US'), V('Zarvox', 'en-US'), V('Thomas', 'fr-FR')
  ];
  window.__q = []; window.__spoken = []; window.__cancels = 0;
  const ss = {
    getVoices: () => window.__voices, get speaking() { return window.__q.length > 0; }, pending: false,
    speak(u) { window.__q.push(u); window.__spoken.push(u); },
    cancel() { window.__cancels++; window.__q = []; },
    addEventListener(t, f) { window.__vc = f; }
  };
  Object.defineProperty(window, 'speechSynthesis', { value: ss, configurable: true });
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  window.__endHead = () => { const u = window.__q.shift(); if (u && u.onend) u.onend({}); };
})();`;

async function main() {
  let ver;
  for (let i = 0; i < 60; i++) { try { ver = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).json(); break; } catch { await sleep(500); } }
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
  const wait = async (expr, label, ms = 8000) => {
    const t = Date.now();
    while (Date.now() - t < ms) { if (await evalJs(expr)) return true; await sleep(100); }
    throw new Error('timeout waiting for ' + label);
  };
  const nav = async (url) => { await send('Page.navigate', { url }); await sleep(300); await wait(`document.readyState==='complete' && !!document.querySelector('.screen')`, 'load'); await sleep(400); };
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
  const click = async (sel, text) => {
    const rect = await evalJs(`const els=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(e=>!${JSON.stringify(text || '')}||e.textContent.includes(${JSON.stringify(text || '')})); const e=els[0]; if(!e) return null; e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}`);
    if (!rect) throw new Error('click target not found: ' + sel + ' ' + (text || ''));
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
    await sleep(150);
  };
  const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(path.join(SHOT_DIR, name), Buffer.from(r.data, 'base64')); };
  const openSettings = async () => { await click('.home-top .round-btn'); await wait(`!!document.querySelector('.settings-card')`, 'settings'); await sleep(350); };

  await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true }); await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: STUB });
  await size(1024, 768);
  await nav(BASE);
  await evalJs(`localStorage.clear(); sessionStorage.clear(); return 1`);
  await nav(BASE);

  // ---- rank() unit tests ----
  const rank = (voicesJs) => evalJs(`const V=(name,lang,uri,local)=>({name,lang,voiceURI:uri||name,localService:local!==false});
    const stock=[V('Catherine','en-AU','com.apple.voice.compact.en-AU.Catherine'),V('Gordon','en-AU','com.apple.voice.compact.en-AU.Gordon'),V('Karen','en-AU','com.apple.voice.compact.en-AU.Karen'),V('Lee','en-AU','com.apple.voice.compact.en-AU.Lee'),
      V('Daniel','en-GB','com.apple.voice.compact.en-GB.Daniel'),V('Samantha','en-US','com.apple.voice.compact.en-US.Samantha'),V('Moira','en-IE','com.apple.voice.compact.en-IE.Moira'),V('Rishi','en-IN','com.apple.voice.compact.en-IN.Rishi'),V('Tessa','en-ZA','com.apple.voice.compact.en-ZA.Tessa'),
      V('Thomas','fr-FR')];
    'Albert,Bad News,Bahh,Bells,Boing,Bubbles,Cellos,Good News,Jester,Organ,Pipe Organ,Superstar,Trinoids,Whisper,Wobble,Zarvox,Deranged,Hysterical,Princess,Fred,Junior,Kathy,Ralph,Bruce,Agnes,Vicki,Victoria,Eddy (English (US)),Flo (English (UK)),Grandma,Grandpa,Reed,Rocko,Sandy,Shelley'.split(',').forEach((n,i)=>stock.push(V(n,i%2?'en-GB':'en-US')));
    const extra=${voicesJs}; return SQ.speech.rank(stock.concat(extra)).map(v=>v.name)`);
  let r = await rank('[]');
  ok(r[0] === 'Karen', 'stock iPad list picks Karen (got ' + r[0] + ')');
  ok(!r.some((n) => /^(Fred|Zarvox|Albert|Eddy|Flo|Thomas)/.test(n)) && !r.includes('Thomas'), 'novelty, robotic, Eloquence and non-English voices are excluded');
  r = await rank(`[V('Serena (Premium)','en-GB')]`);
  ok(r[0] === 'Serena (Premium)', 'Serena (Premium) wins when installed');
  r = await rank(`[V('Karen (Enhanced)','en-AU'),V('Serena (Premium)','en-GB')]`);
  ok(r[0] === 'Serena (Premium)', 'Premium beats Enhanced');
  r = await rank(`[V('Karen (Enhanced)','en-AU')]`);
  ok(r[0] === 'Karen (Enhanced)', 'Karen (Enhanced) beats compact Karen');
  r = await evalJs(`SQ.speech.rank(['Albert','Zarvox','Bells','Fred'].map(n=>({name:n,lang:'en-US',voiceURI:n,localService:true}))).length`);
  ok(r >= 1, 'only novelty voices still returns one');
  r = await evalJs(`SQ.speech.rank([{name:'Thomas',lang:'fr-FR',voiceURI:'t'},{name:'Yuna',lang:'ko-KR',voiceURI:'y'}]).length`);
  ok(r === 0, 'no English voices gives an empty list');

  // ---- speaking with the stub ----
  r = await evalJs(`SQ.speech.current().name`);
  ok(r === 'Karen', 'no saved choice uses the top-ranked voice (Karen)');
  await openSettings();
  ok(await evalJs(`document.querySelectorAll('.voice-row').length===6`), 'Settings lists at most 6 voices (6 here)');
  ok(await evalJs(`document.querySelectorAll('.voice-pick.is-on').length===1 && document.querySelector('.voice-pick.is-on').textContent.includes('Karen · Australian')`), 'current voice is ticked, friendly label shown');
  ok(await evalJs(`document.querySelector('.settings-help').textContent.includes('Spoken Content')`), 'adult help line is present');
  await click('.voice-pick', 'Samantha');
  ok(await evalJs(`JSON.parse(localStorage.getItem('numberquest.v1')).voice.name==='Samantha' && document.querySelector('.voice-pick.is-on').textContent.includes('Samantha · American')`), 'tapping a row saves and ticks it');
  await nav(BASE);
  ok(await evalJs(`SQ.speech.current().name==='Samantha'`), 'saved voice survives a reload');

  await evalJs(`SQ.speech.speak('The fox ran home. Did it rain? Yes, it did!'); return 1`);
  ok(await evalJs(`__spoken.length===3 && __spoken.map(u=>u.text).join('|')==='The fox ran home.|Did it rain?|Yes, it did!'`), '3-sentence text queues 3 utterances');
  ok(await evalJs(`__spoken.every(u=>u.voice.name==='Samantha' && u.lang==='en-US' && u.rate===0.92 && u.pitch===1)`), 'utterances use the chosen voice, lang, rate 0.92');
  ok(await evalJs(`SQ.speech.speaking===true`), 'speaking while the queue plays');
  await evalJs(`__endHead(); __endHead(); return 1`);
  ok(await evalJs(`SQ.speech.speaking===true`), 'still speaking until the last sentence ends');
  await evalJs(`__endHead(); return 1`);
  ok(await evalJs(`SQ.speech.speaking===false`), 'finished after the last sentence');

  await openSettings();
  await click('[data-speed="slow"]');
  ok(await evalJs(`JSON.parse(localStorage.getItem('numberquest.v1')).speed==='slow' && document.querySelector('[data-speed="slow"]').classList.contains('is-on')`), 'Slower is saved and ticked');
  await evalJs(`__spoken.length=0; SQ.speech.speak('One. Two.'); return 1`);
  ok(await evalJs(`__spoken.length===2 && __spoken.every(u=>u.rate===0.78)`), 'Slower changes the rate to 0.78');
  await evalJs(`__spoken.length=0; SQ.speech.speak('Is 8 - 3 = □ or $3.75 + 85c?'); return 1`);
  ok(await evalJs(`__spoken.map(u=>u.text).join(' ')==='Is 8 take away 3 equals what number or 3 dollars 75 plus 85 cents?'`), 'speak() sends text through SQ.maths.say');
  await evalJs(`SQ.speech.speak('One. Two.'); SQ.speech.stop(); return 1`);
  ok(await evalJs(`__q.length===0 && SQ.speech.speaking===false && __cancels>0`), 'stop cancels the whole queue');
  await evalJs(`__spoken.length=0; SQ.speech.speak('One. Two. Three.'); __endHead(); SQ.speech.stop(); return 1`);
  ok(await evalJs(`__q.length===0 && SQ.speech.speaking===false`), 'stop mid-story clears the rest');
  await click('[data-speed="normal"]');
  ok(await evalJs(`SQ.speech.rate()===0.92`), 'Normal restores rate 0.92');

  // Try it: row 3 (Lee) speaks in its own voice without changing the saved choice
  await evalJs(`__spoken.length=0; return 1`);
  const rowName = await evalJs(`document.querySelectorAll('.voice-row')[2].querySelector('.voice-name').textContent`);
  await click('.voice-try[data-try="2"]');
  ok(await evalJs(`__spoken.map(u=>u.text).join(' ')==="Hi! I'm your reading helper. Shall we do some maths?"`), 'Try it speaks the preview line');
  ok(await evalJs(`__spoken.every(u=>u.voice.name===${JSON.stringify(rowName.split(' · ')[0])})`), 'Try it uses that row\'s voice (' + rowName + ')');
  ok(await evalJs(`SQ.speech.current().name==='Samantha'`), 'Try it does not change the chosen voice');

  // voiceschanged re-ranks
  await evalJs(`__voices.push({name:'Serena (Premium)',lang:'en-GB',voiceURI:'com.apple.voice.premium.en-GB.Serena',localService:true}); __vc(); return 1`);
  ok(await evalJs(`document.querySelector('.voice-name').textContent.startsWith('Serena') && !!document.querySelector('.voice-tag') && document.querySelector('.voice-tag').textContent==='Premium'`), 'voiceschanged re-ranks the open list (Serena, Premium tag)');
  ok(await evalJs(`document.querySelector('.voice-pick.is-on').textContent.includes('Samantha')`), 'the saved choice stays ticked after re-rank');

  // ---- layout + screenshots ----
  const fits = () => evalJs(`const c=document.querySelector('.settings-card').getBoundingClientRect(), d=document.querySelector('[data-act="close"]').getBoundingClientRect(), s=document.querySelector('.settings-scroll');
    return c.top>=0 && c.bottom<=innerHeight && c.left>=0 && c.right<=innerWidth && d.bottom<=innerHeight && d.top>=c.top && document.documentElement.scrollWidth<=innerWidth && s.scrollWidth<=s.clientWidth+1`);
  for (const [w, h, name] of [[1024, 640, 'voice-settings-land.png'], [744, 900, 'voice-settings-port.png']]) {
    await size(w, h); await nav(BASE); await openSettings();
    ok(await fits(), `Settings dialog fits at ${w}x${h} with Done visible`);
    ok(await evalJs(`const s=document.querySelector('.settings-scroll'); return s.scrollHeight<=s.clientHeight || getComputedStyle(s).overflowY==='auto'`), `dialog scrolls inside if needed at ${w}x${h}`);
    await shot(name);
  }
  // scrolled to the bottom: Done still on screen and the reset button reachable
  await size(1024, 640); await nav(BASE); await openSettings();
  await click('[data-act="reset"]');
  ok(await evalJs(`!!document.querySelector('[data-gate]')`), 'Start again is reachable inside the scrolling dialog');
  await click('.btn-ghost', 'Keep my stars');
  await sleep(200);

  // ---- no speech at all ----
  await evalJs(`sessionStorage.setItem('sqstub','none'); return 1`);
  await nav(BASE);
  ok(await evalJs(`!('speechSynthesis' in window)`), 'speechSynthesis removed for the fallback check');
  await openSettings();
  ok(await evalJs(`document.querySelector('.voice-none').textContent==="This device can't read aloud" && !document.querySelector('.voice-row')`), 'fallback line shown instead of the list');
  ok(await evalJs(`SQ.speech.speak('Hello there.'); SQ.speech.stop(); return SQ.speech.speaking===false`), 'speak/stop do not throw without speech');
  await click('[data-act="close"]');

  ok(problems.length === 0, 'zero console errors and failed requests' + (problems.length ? ': ' + problems.join(' | ') : ''));
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  ws.close();
}

main().catch((e) => { console.log('ERROR ' + e.message); failures++; }).finally(() => { cleanup(); process.exit(failures ? 1 : 0); });
