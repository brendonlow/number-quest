// Number Quest fit test. Run: node tests/fit.test.mjs        (single size: SQ_FIT_ONLY=1024x650 node tests/fit.test.mjs)
// Every screen and every distinct game state at every iPad-Safari-ish visible size (landscape, portrait, one emergency size), each with
// and without ?widefont=1. In code it asserts: nothing clipped, overlapping or off screen; the page itself never scrolls (except at the
// emergency size, where every control must still be reachable by scrolling); no text a child must read under 18px; questions, number
// sentences and options at least 22px; tap targets at least 56px tall; long nudge/hint text fits its bubble.
// States are set up in the page (tap helpers + a time-compressed clock) at each size; the worst-case rounds (longest text, fullest
// trays) are found by scanning seeds 1..300 first. Ports: SQ_FIT_PORT / SQ_FIT_CDP (default 8360 / 9470). Starts its own server and
// Chrome and kills only those. Screenshots: SQ_FIT_SHOTS (default .shots/fit).
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { startHarness, sleep } from './lib/harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const shotDir = process.env.SQ_FIT_SHOTS ? path.resolve(process.env.SQ_FIT_SHOTS) : path.resolve(here, '../.shots/fit');
const LANDSCAPE = [[1024, 650], [1133, 640], [1080, 700], [1180, 710], [1366, 900], [1194, 720]];
const PORTRAIT = [[744, 1010], [768, 900], [820, 1060], [834, 1070], [1024, 1250]];
const EMERGENCY = [700, 500];
const ONLY = process.env.SQ_FIT_ONLY ? process.env.SQ_FIT_ONLY.split(',') : null;
const STATE_ONLY = process.env.SQ_FIT_STATE || '';   // debug: only states whose id contains this text

let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };

// Runs before every page: eight fake English voices (Settings gets a realistic list), animations off, and a compressed clock: timers under
// 3 s run 8x faster so game steps (checks, hops, next train) happen quickly; longer ones (the 3.6 s nudge fade) are left alone.
const INIT = `(() => {
  const mk = (name, lang) => ({ name, lang, voiceURI: name, localService: true, default: false });
  const v = [mk('Karen', 'en-AU'), mk('Samantha (Enhanced)', 'en-US'), mk('Daniel (Premium)', 'en-GB'), mk('Moira', 'en-IE'), mk('Tessa', 'en-ZA'), mk('Fiona', 'en-GB'), mk('Alex', 'en-US'), mk('Rishi', 'en-IN')];
  const ss = { getVoices: () => v, speaking: false, pending: false, speak() {}, cancel() {}, addEventListener() {} };
  Object.defineProperty(window, 'speechSynthesis', { value: ss, configurable: true });
  const st = window.setTimeout;
  window.setTimeout = function (fn, ms) { const a = [].slice.call(arguments); if (ms < 3000) a[1] = ms / 8; return st.apply(window, a); };
  document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}'; document.head.appendChild(s); });
  window.T = {
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    $: (s) => document.querySelector(s), $$: (s) => [...document.querySelectorAll(s)],
    // a finger tap: pointerdown + pointerup in the same place (SQ.drag turns it into onTap)
    tap(el) { if (!el) throw new Error('tap: no element'); const r = el.getBoundingClientRect(); const o = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, button: 0 }; el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new PointerEvent('pointerup', o)); },
    start(type, i, seed) { SQ.debug.setSeed(seed); SQ.debug.start(type, i); return T.sleep(150); }
  };
})();`;

/* ------------------------------------------------------------------------------------------------
   The checker. Runs inside the page (stringified), returns a list of [element, problem].
   spec: { must: [selectors fully on screen], text: [{sel, line}], nudge: bool, map: bool }
   ------------------------------------------------------------------------------------------------ */
function checker(spec, emergency) {
  var out = [];
  var VW = window.innerWidth, VH = window.innerHeight, TOL = 1.5;
  var INTERACTIVE = 'button, [role="button"], a[href], input, select, textarea';
  var DROP = '.nt-slot, .bd-space, .bd-plate, .bd-counter, .bd-pile';           // drop targets and piles: also touch targets
  var BIG = '.dt-q, .dt-opt, .pg-q, .pg-opt, .wr-text, .wr-opt, .wr-fix-line, .nt-rule-text, .nt-label, .bd-instr, .bd-price, .bd-note, .nt-ans'; // questions, number sentences, options: 22px
  var MID = '.dt-row-text, .pg-text';                                              // story sentences: 20px
  function label(e) {
    var c = typeof e.className === 'string' ? e.className.split(' ')[0] : '';
    var t = (e.getAttribute && (e.getAttribute('aria-label') || e.textContent) || '').trim().replace(/\s+/g, ' ').slice(0, 16);
    return e.tagName.toLowerCase() + (c ? '.' + c : '') + (t ? ' "' + t + '"' : '');
  }
  function add(e, p) { out.push([typeof e === 'string' ? e : label(e), p]); }
  function visible(e) {
    var r = e.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    for (var a = e; a && a.nodeType === 1; a = a.parentElement) {
      var c = getComputedStyle(a);
      if (c.display === 'none' || c.visibility === 'hidden' || a.hidden || parseFloat(c.opacity) === 0) return false;
    }
    return true;
  }
  function rect(e) { var r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }
  function inside(r, o, tol) { return r.l >= o.l - tol && r.r <= o.r + tol && r.t >= o.t - tol && r.b <= o.b + tol; }
  var VP = { l: 0, t: 0, r: VW, b: VH };
  function clipRect(a) { var r = a.getBoundingClientRect(); return { l: r.left + a.clientLeft, t: r.top + a.clientTop, r: r.left + a.clientLeft + a.clientWidth, b: r.top + a.clientTop + a.clientHeight }; }
  function scrollerOf(e) { return e.parentElement ? e.parentElement.closest('.sq-scroll') : null; }
  function userScrollable(a) { var c = getComputedStyle(a); return /(auto|scroll)/.test(c.overflowY) && a.scrollHeight > a.clientHeight + 1; }
  function overflowClips(a) { var c = getComputedStyle(a); return c.overflowX !== 'visible' || c.overflowY !== 'visible'; }
  function ariaHidden(e) { return !!(e.closest && e.closest('[aria-hidden="true"], .decor, .confetti-layer')); }
  // a drag in flight or a slide-in animation would make positions meaningless
  var els = Array.prototype.filter.call(document.querySelectorAll(INTERACTIVE + ', ' + DROP), visible);
  var ovs = Array.prototype.filter.call(document.querySelectorAll('.overlay'), visible), top = ovs[ovs.length - 1];
  if (top) els = els.filter(function (e) { return top.contains(e); });

  if (emergency) {
    // Tiny window: anything may scroll, but every control must be reachable by scrolling the containers a finger can scroll, and none clipped.
    els.forEach(function (e) {
      for (var a = e.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        if (!userScrollable(a)) continue;
        var er = rect(e), ar = clipRect(a), d = 0;
        if (er.t < ar.t) d = er.t - ar.t; else if (er.b > ar.b) d = Math.min(er.b - ar.b, er.t - ar.t);
        if (d) a.scrollTop += d;
      }
      var r = rect(e);
      if (!inside(r, VP, TOL)) add(e, 'unreachable even after scrolling (' + [r.l, r.t, r.r, r.b].map(Math.round).join(',') + ')');
      for (var p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) {
        if (overflowClips(p) && !userScrollable(p) && !inside(r, clipRect(p), TOL) && !p.classList.contains('sq-scroll')) { add(e, 'clipped by overflow ancestor ' + label(p)); break; }
      }
    });
    return out;
  }

  /* (a) no page-level scroll; the app is as tall as the visible area; the containers do not scroll */
  var de = document.documentElement;
  if (de.scrollHeight > VH + 1 || de.scrollWidth > VW + 1) add('page', 'page scrolls ' + de.scrollWidth + 'x' + de.scrollHeight + ' in ' + VW + 'x' + VH);
  if (Math.abs(document.body.offsetHeight - VH) > 1) add('body', 'body height ' + document.body.offsetHeight + ' is not the visible height ' + VH);
  Array.prototype.forEach.call(document.querySelectorAll('.screen, .overlay, .round-body, #app'), function (c) {
    if (!visible(c) || c.classList.contains('sq-scroll')) return;
    if (c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1) add(c, 'scrolls (' + c.scrollWidth + 'x' + c.scrollHeight + ' > ' + c.clientWidth + 'x' + c.clientHeight + ')');
  });

  els.forEach(function (e) {
    var r = rect(e), sc = scrollerOf(e);
    /* (b) inside the viewport, or inside an inner scroller that is itself inside the viewport */
    if (sc) {
      var sr = rect(sc);
      if (!inside(sr, VP, TOL)) add(sc, 'scroller outside the viewport (' + [sr.l, sr.t, sr.r, sr.b].map(Math.round).join(',') + ')');
    } else if (!inside(r, VP, TOL)) add(e, 'outside the viewport (' + [r.l, r.t, r.r, r.b].map(Math.round).join(',') + ' in ' + VW + 'x' + VH + ')');
    /* (c) not clipped by an overflow-hidden ancestor (text scrollers are allowed to clip: they scroll) */
    for (var p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      if (p.classList.contains('sq-scroll')) break;
      if (overflowClips(p) && !inside(r, clipRect(p), TOL)) { add(e, 'clipped by overflow ancestor ' + label(p)); break; }
    }
    /* (f) tap size: at least 56px tall (a small token has a 56px hit area drawn by its ::after) */
    var tall = r.h, wide = r.w;
    if (e.classList.contains('bd-token')) { var af = getComputedStyle(e, '::after'); tall = parseFloat(af.height) || r.h; wide = parseFloat(af.width) || r.w; if (r.h < 35.5 || r.w < 35.5) add(e, 'token ' + Math.round(r.w) + 'x' + Math.round(r.h) + ' is under 36px'); }
    if (tall < 55.5 || wide < 43.5) add(e, 'tap target ' + Math.round(wide) + 'x' + Math.round(tall) + ' is under 56px tall');
    /* (h) its own content does not spill out of it (not for: a stone's star badge, which hangs below it; a train slot, whose card covers the slot's border; a token, whose 56px touch area is a ::after) */
    if (!sc && (e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2) && getComputedStyle(e).display !== 'inline' && !e.matches('.bd-pile, .stone, .nt-slot, .bd-token')) add(e, 'content overflows its box (' + e.scrollWidth + 'x' + e.scrollHeight + ' in ' + e.clientWidth + 'x' + e.clientHeight + ')');
  });

  /* (g) no two touch targets overlap (parent/child is fine); things inside a scroller count only where visible */
  var boxes = els.map(function (e) {
    var r = rect(e), sc = scrollerOf(e);
    if (sc) { var s = rect(sc); r = { l: Math.max(r.l, s.l), t: Math.max(r.t, s.t), r: Math.min(r.r, s.r), b: Math.min(r.b, s.b) }; }
    return { e: e, r: r };
  }).filter(function (b) { return b.r.r - b.r.l > 0 && b.r.b - b.r.t > 0; });
  for (var i = 0; i < boxes.length; i++) for (var j = i + 1; j < boxes.length; j++) {
    var A = boxes[i], B = boxes[j];
    if (A.e.contains(B.e) || B.e.contains(A.e)) continue;
    var w = Math.min(A.r.r, B.r.r) - Math.max(A.r.l, B.r.l), h = Math.min(A.r.b, B.r.b) - Math.max(A.r.t, B.r.t);
    if (w > 2 && h > 2) add(A.e, 'overlaps ' + label(B.e) + ' by ' + Math.round(w) + 'x' + Math.round(h));
  }

  /* text: nothing a child reads is clipped or off screen, and font minimums hold */
  Array.prototype.forEach.call(document.querySelectorAll('body *'), function (e) {
    if (ariaHidden(e) || !visible(e)) return;
    var own = Array.prototype.some.call(e.childNodes, function (n) { return n.nodeType === 3 && /[A-Za-z0-9]/.test(n.textContent); });
    if (!own) return;
    var cs = getComputedStyle(e), fs = parseFloat(cs.fontSize), sc = scrollerOf(e), r = rect(e);
    if (fs < 17.99) add(e, 'text is ' + fs + 'px, under 18px');
    else if (e.matches(BIG) && fs < 21.99) add(e, 'question/number sentence/option is ' + fs + 'px, under 22px');
    else if (e.matches(MID) && fs < 19.99) add(e, 'story sentence is ' + fs + 'px, under 20px');
    if (!sc && !inside(r, VP, TOL)) add(e, 'text outside the viewport (' + [r.l, r.t, r.r, r.b].map(Math.round).join(',') + ')');
    if (!sc && !(e instanceof SVGElement) && cs.display !== 'inline' && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 2) && !e.closest('.sq-scroll') && !e.matches('.bd-pile, .bd-pile *')) add(e, 'text spills out of its box (' + e.scrollWidth + 'x' + e.scrollHeight + ' in ' + e.clientWidth + 'x' + e.clientHeight + ')');
    for (var p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      if (p.classList.contains('sq-scroll')) break;
      if (overflowClips(p) && !inside(r, clipRect(p), TOL)) { add(e, 'text clipped by overflow ancestor ' + label(p)); break; }
    }
  });
  Array.prototype.forEach.call(document.querySelectorAll('svg text'), function (t) {
    if (!visible(t) || ariaHidden(t)) return;
    var m = t.getScreenCTM(), fs = parseFloat(getComputedStyle(t).fontSize) * (m ? m.a : 1);
    if (fs < 17.99) add(t, 'picture label "' + t.textContent + '" is ' + fs.toFixed(1) + 'px, under 18px');
  });

  /* Treasure Trail: the "Treasure!" pill stays inside the trail strip it hangs from */
  var pill = Array.prototype.filter.call(document.querySelectorAll('.pg-chest-label'), visible)[0], strip = document.querySelector('.pg-trail');
  if (pill && strip && !inside(rect(pill), rect(strip), 0.5)) add(pill, 'the Treasure! pill crosses the edge of the trail strip (' + [rect(pill).l, rect(pill).r].map(Math.round) + ' in ' + [rect(strip).l, rect(strip).r].map(Math.round) + ')');

  /* must-have things are fully on screen; the text block shows about 2-3 lines */
  (spec.must || []).forEach(function (sel) {
    var m = Array.prototype.filter.call(document.querySelectorAll(sel), visible);
    if (!m.length) { add(sel, 'expected element not found / not visible'); return; }
    m.forEach(function (e) { if (!inside(rect(e), VP, TOL) && !scrollerOf(e)) add(e, 'is not fully on screen'); });
  });
  (spec.text || []).forEach(function (t) {
    var tb = Array.prototype.filter.call(document.querySelectorAll(t.sel), visible)[0];
    if (!tb) { add(t.sel, 'text block not found / not visible'); return; }
    if (!inside(rect(tb), VP, TOL)) add(tb, 'text block is not on screen');
    var ln = tb.querySelector(t.line) || tb, cs = getComputedStyle(ln);
    var lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.25;
    if (tb.clientHeight < lh * 1.8 && tb.scrollHeight > tb.clientHeight + 1) add(tb, 'text block shows only ' + (tb.clientHeight / lh).toFixed(1) + ' lines');
  });

  /* the nudge bubble: its text fits it, it is on screen and it does not cover the close button or the progress chip */
  if (spec.nudge) {
    var nb = Array.prototype.filter.call(document.querySelectorAll('.nudge-bubble'), visible)[0];
    if (!nb) add('.nudge-bubble', 'a nudge was expected on screen');
    else {
      var nr = rect(nb);
      if (nb.scrollHeight > nb.clientHeight + 1 || nb.scrollWidth > nb.clientWidth + 1) add(nb, 'nudge text does not fit its bubble (' + nb.scrollWidth + 'x' + nb.scrollHeight + ' in ' + nb.clientWidth + 'x' + nb.clientHeight + ')');
      if (!inside(nr, VP, TOL)) add(nb, 'nudge bubble is off screen');
      ['[data-act="close"]', '.round-progress'].forEach(function (s) {
        var o = document.querySelector('.round-top ' + s);
        if (o && visible(o)) { var or = rect(o); if (Math.min(nr.r, or.r) - Math.max(nr.l, or.l) > 2 && Math.min(nr.b, or.b) - Math.max(nr.t, or.t) > 2) add(nb, 'nudge covers ' + s); }
      });
    }
  }

  /* map: stones, their labels and the header must not overlap each other */
  if (spec.map) {
    var items = Array.prototype.slice.call(document.querySelectorAll('.stone, .stone-label, .chest, .stone-stars, .map-head > *')).filter(visible);
    items.forEach(function (e) { if (!inside(rect(e), VP, TOL)) add(e, 'map item outside the viewport'); });
    for (var a = 0; a < items.length; a++) for (var b = a + 1; b < items.length; b++) {
      var X = items[a], Y = items[b];
      if (X.contains(Y) || Y.contains(X)) continue;
      if ((X.classList.contains('stone-stars') && Y.closest('.stone') === X.closest('.stone')) || (Y.classList.contains('stone-stars') && X.closest('.stone') === Y.closest('.stone'))) continue;
      var rx = rect(X), ry = rect(Y);
      var ww = Math.min(rx.r, ry.r) - Math.max(rx.l, ry.l), hh = Math.min(rx.b, ry.b) - Math.max(rx.t, ry.t);
      if (ww > 1 && hh > 1) add(X, 'map: overlaps ' + label(Y));
    }
    /* decorations (emoji scenery) must not touch a stone, its number badge, its stars, its label, the chest or the fox */
    var decs = Array.prototype.slice.call(document.querySelectorAll('.decor')).filter(visible);
    var solid = Array.prototype.slice.call(document.querySelectorAll('.stone, .stone-num, .stone-stars, .stone-label, .chest, .chest-sticker, .stone-pip, .map-head > *')).filter(visible);
    if (!decs.length) add('.decor', 'map: no decorations found');
    decs.forEach(function (dd) {
      var dr = rect(dd);
      if (!inside(dr, VP, TOL)) add(dd, 'map: decoration is off screen');
      solid.forEach(function (sd) {
        var sr2 = rect(sd), w2 = Math.min(dr.r, sr2.r) - Math.max(dr.l, sr2.l), h2 = Math.min(dr.b, sr2.b) - Math.max(dr.t, sr2.t);
        if (w2 > 1 && h2 > 1) add(dd, 'map: decoration overlaps ' + label(sd));
      });
    });
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------ states */
const DET = { must: ['.dt-q', '.read-btn'], text: [{ sel: '.dt-list', line: '.dt-row-text' }] };
const PG = { must: ['.pg-q', '.pg-opt', '.read-btn'], text: [{ sel: '.pg-textbox', line: '.pg-text' }] };
const WR = { must: ['.wr-line', '.read-btn'] };
const TR = { must: ['.nt-rule-text', '.nt-card', '.nt-slot', '.read-btn'] };
const BD = { must: ['.bd-instr', '.read-btn', '[data-act="check"]'] };
const js = (body) => `return (async () => { ${body}; return 1; })()`;
const START = (type, i, seed) => `await T.start('${type}', ${i}, ${seed});`;

// Worst-case seeds, found by scanning 1..300 in the page.
const FIND_WORST = `
  const best = { detective: [], whoops: [], train: [], build: [], pages: [] };
  const sc = {
    detective: (r) => r.sentences.join(' ').length + Math.max.apply(null, r.questions.map((q) => q.q.length)) * 2 + Math.max.apply(null, r.questions.map((q) => q.explain.length + q.whyNot.join(' ').length / 3 + q.hintClue.length)),
    whoops: (r) => r.lines.reduce((n, l) => n + (l.before + l.shown + l.after).length + l.right.length * 3 + Math.max(l.why.length, l.hint.length) / 2, 0) + r.lines.filter((l) => l.wrong).reduce((n, l) => n + l.hint.length, 0),
    train: (r) => r.trains.reduce((n, t) => n + t.cards.length * 20 + Math.max.apply(null, t.cards.map((c) => c.label.length)) * 12 + t.rule.length, 0),
    build: (r) => { const p = r.jobs[0], s = r.jobs[1], f = r.jobs[2]; return p.price / 5 * 2 + (p.item.name || '').length + s.total * 6 + (s.itemNamePlural || '').length + (s.groupNamePlural || '').length + s.groups * 3 + f.spaces * 14; }
  };
  for (let i = 0; i < 3; i++) {
    for (const t of ['detective', 'whoops', 'train', 'build']) {
      let top = -1, seed = 1;
      for (let s = 1; s <= 300; s++) { const d = SQ.rounds[t][i], r = d.make(SQ.maths.rngFor(s, d.id)); const v = sc[t](r); if (v > top) { top = v; seed = s; } }
      best[t].push(seed);
    }
    // pages: one case per picture-model type, the one with the most text
    const d = SQ.rounds.pages[i], cases = {};
    for (let s = 1; s <= 300; s++) { const r = d.make(SQ.maths.rngFor(s, d.id)); r.pages.forEach((p, k) => { const v = p.text.length + p.q.length + p.explain.length + p.hint.length + p.options.join('').length + (p.model.type === 'coins' ? p.model.coins.length * 10 : 0) + (p.model.type === 'array' ? p.model.rows * p.model.cols : 0) + (p.model.type === 'groups' ? p.model.groups * p.model.per : 0) - k; if (!cases[p.model.type] || v > cases[p.model.type].v) cases[p.model.type] = { type: p.model.type, seed: s, k, v, kind: p.kind }; }); }
    best.pages.push(Object.values(cases));
  }
  return best;`;

function buildStates(W) {
  const S = [];
  const add = (id, setup, spec) => S.push({ id, setup, spec });
  /* shell */
  add('home', js(`SQ.shell.home()`), { must: ['.island-card', '[aria-label="Settings"]'] });
  for (let i = 0; i < 3; i++) add(`map${i}`, js(`SQ.shell.map(${i})`), { must: ['.stone', '.chest', '.round-btn'], map: true });
  add('map-progress', js(`SQ.store.bestStars('detective-0', 3); SQ.store.bestStars('pages-0', 2); SQ.shell.map(0)`), { must: ['.stone', '.chest'], map: true });
  add('settings', js(`SQ.shell.home(); T.$('[aria-label="Settings"]').click()`), { must: ['[data-act="close"]', '[data-act="sound"]'] });
  add('settings-gate', js(`SQ.shell.home(); T.$('[aria-label="Settings"]').click(); await T.sleep(50); T.$('[data-act="reset"]').click()`), { must: ['.overlay-card'] });
  add('result', js(`SQ.debug.result(0, 0, 3)`), { must: ['[data-act="next-stone"]', '[data-act="back-map"]'] });
  add('result-1star', js(`SQ.debug.result(1, 4, 1)`), { must: ['[data-act="next-stone"]', '[data-act="back-map"]'] });
  add('chest', js(`SQ.debug.chest(0)`), { must: ['[data-act="next-island"]', '[data-act="back"]'] });
  add('chest-last', js(`SQ.debug.chest(2)`), { must: ['[data-act="home"]', '[data-act="back"]'] });
  for (let i = 0; i < 3; i++) {
    /* detective: clues, sum, after a miss, solved */
    const ds = W.detective[i];
    add(`detective${i}-clues`, js(START('detective', i, ds)), DET);
    add(`detective${i}-clue1`, js(START('detective', i, ds) + `const q = SQ.debug.round.questions[0]; T.$('.dt-row[data-i="' + q.need[0] + '"]').click()`), DET);
    add(`detective${i}-clue-miss`, js(START('detective', i, ds) + `const R = SQ.debug.round, q = R.questions[0]; const bad = R.sentences.map((_, k) => k).filter((k) => q.need.indexOf(k) < 0); T.$('.dt-row[data-i="' + bad[0] + '"]').click(); T.$('.dt-row[data-i="' + bad[1] + '"]').click()`), { ...DET, nudge: true, must: [...DET.must, '.dt-hint'] });
    const toSum = `const R = SQ.debug.round; async function clues(q) { q.need.forEach((n) => T.$('.dt-row[data-i="' + n + '"]').click()); await T.sleep(900); }`;
    add(`detective${i}-sum`, js(START('detective', i, ds) + toSum + `await clues(R.questions[0])`), { ...DET, must: [...DET.must, '.dt-opt'] });
    add(`detective${i}-sum-miss`, js(START('detective', i, ds) + toSum + `await clues(R.questions[0]); const q = R.questions[0]; const bad = [0, 1, 2].filter((o) => o !== q.answer); T.$('.dt-opt[data-o="' + bad[0] + '"]').click(); T.$('.dt-opt[data-o="' + bad[1] + '"]').click()`), { ...DET, nudge: true, must: [...DET.must, '.dt-opt', '.dt-hint'] });
    add(`detective${i}-right`, js(START('detective', i, ds) + toSum + `await clues(R.questions[0]); T.$('.dt-opt[data-o="' + R.questions[0].answer + '"]').click()`), { ...DET, must: [...DET.must, '.dt-explain', '[data-act="dt-next"]'] });
    add(`detective${i}-solved`, js(START('detective', i, ds) + toSum + `for (let n = 0; n < 3; n++) { await clues(R.questions[n]); T.$('.dt-opt[data-o="' + R.questions[n].answer + '"]').click(); if (n < 2) { T.$('[data-act="dt-next"]').click(); await T.sleep(100); } } await T.sleep(100)`), { must: ['.dt-solved'] });
    /* pages: every picture-model type, question and answered */
    W.pages[i].forEach((c) => {
      const go = START('pages', i, c.seed) + `const R = SQ.debug.round; for (let k = 0; k < ${c.k}; k++) { T.$('.pg-opt[data-i="' + R.pages[k].answer + '"]').click(); await T.sleep(200); T.$('[data-act="pg-next"]').click(); await T.sleep(200); }`;
      add(`pages${i}-${c.type}-${c.kind.toLowerCase().replace(/ /g, '')}-q`, js(go), PG);
      add(`pages${i}-${c.type}-${c.kind.toLowerCase().replace(/ /g, '')}-miss`, js(go + `const p = R.pages[${c.k}]; T.$('.pg-opt[data-i="' + [0, 1, 2].find((o) => o !== p.answer) + '"]').click(); await T.sleep(100)`), { ...PG, nudge: true });
      add(`pages${i}-${c.type}-${c.kind.toLowerCase().replace(/ /g, '')}-right`, js(go + `T.$('.pg-opt[data-i="' + R.pages[${c.k}].answer + '"]').click(); await T.sleep(900)`), { ...PG, must: [...PG.must, '.pg-explain', '[data-act="pg-next"]'] });
    });
    /* whoops: fresh, fix picker open, right line tapped, a wrong pick, all fixed */
    const ws = W.whoops[i], wr = `const R = SQ.debug.round; const wrongs = R.lines.map((l, k) => l.wrong ? k : -1).filter((k) => k >= 0), rights = R.lines.map((l, k) => l.wrong ? -1 : k).filter((k) => k >= 0); const line = (k) => T.$('.wr-line[data-i="' + k + '"]'); const opt = (v) => T.$$('.wr-opt').find((b) => b.dataset.val === v);`;
    add(`whoops${i}-fresh`, js(START('whoops', i, ws)), WR);
    add(`whoops${i}-fix`, js(START('whoops', i, ws) + wr + `line(wrongs[0]).click(); await T.sleep(200)`), { ...WR, must: [...WR.must, '.wr-opt', '.wr-fix-line'] });
    add(`whoops${i}-fix-miss`, js(START('whoops', i, ws) + wr + `line(wrongs[0]).click(); await T.sleep(100); opt(R.lines[wrongs[0]].others[0]).click(); await T.sleep(100)`), { ...WR, nudge: true, must: [...WR.must, '.wr-opt'] });
    add(`whoops${i}-right-tapped`, js(START('whoops', i, ws) + wr + `line(rights[0]).click(); await T.sleep(100)`), { ...WR, nudge: true });
    add(`whoops${i}-fixed-one`, js(START('whoops', i, ws) + wr + `line(wrongs[0]).click(); await T.sleep(100); opt(R.lines[wrongs[0]].right).click(); await T.sleep(100)`), WR);
    add(`whoops${i}-all-fixed`, js(START('whoops', i, ws) + wr + `for (const k of wrongs) { line(k).click(); await T.sleep(100); opt(R.lines[k].right).click(); await T.sleep(100); } await T.sleep(100)`), WR);
    /* train: each of the 3 trains fresh, half filled, after a wrong check, solved */
    const ts = W.train[i];
    for (let t = 0; t < 3; t++) {
      const tg = START('train', i, ts) + (t ? `SQ.debug.trainGoto(${t}); await T.sleep(1200);` : 'await T.sleep(1200);') +
        `const R = SQ.debug.round, tr = R.trains[${t}], unl = tr.cards.map((_, k) => k).filter((k) => tr.locked.indexOf(k) < 0); const put = async (card, car) => { T.tap(T.$('.nt-card[data-card="' + card + '"]')); await T.sleep(60); T.$('.nt-car[data-carriage="' + car + '"]').click(); await T.sleep(60); };`;
      add(`train${i}-${t + 1}-fresh`, js(tg), TR);
      add(`train${i}-${t + 1}-half`, js(tg + `for (const k of unl.slice(0, Math.ceil(unl.length / 2))) await put(k, k)`), TR);
      add(`train${i}-${t + 1}-wrong`, js(tg + `for (const k of unl) await put(k === unl[0] ? unl[1] : k === unl[1] ? unl[0] : k, k); await T.sleep(1600)`), { ...TR, nudge: true });
      add(`train${i}-${t + 1}-solved`, js(tg + `for (const k of unl) await put(k, k); await T.sleep(900)`), TR);
    }
    /* build: each of the 3 jobs fresh, part built, crowded, after a wrong check, solved */
    const bs = W.build[i];
    const bd = `const R = SQ.debug.round, J = R.jobs; const coin = (c) => T.$('.bd-stack .bd-coin[data-cents="' + c + '"]');
      function plan(price, coins) { const best = [0], pick = [0]; for (let p = 1; p <= price; p++) { best[p] = Infinity; for (const c of coins) if (c <= p && best[p - c] + 1 < best[p]) { best[p] = best[p - c] + 1; pick[p] = c; } } const o = []; for (let p = price; p > 0; p -= pick[p]) o.push(pick[p]); return o; }
      const tapC = async (c) => { T.tap(coin(c)); await T.sleep(60); };
      const toPlate = async (g, n) => { for (let k = 0; k < n; k++) { T.tap(T.$('.bd-items-tray .bd-token')); await T.sleep(40); T.$('.bd-plate[data-zone="' + g + '"] .bd-plate-name').click(); await T.sleep(40); } };
      const fill = async (n) => { for (let k = 0; k < n; k++) { T.tap(T.$('.bd-pile')); await T.sleep(50); } };
      const solve = async (j) => { const job = J[j]; if (job.kind === 'pay') { for (const c of plan(job.price, job.coins)) await tapC(c); } else if (job.kind === 'share') { for (let g = 0; g < job.groups; g++) await toPlate(g, job.perGroup); } else await fill(job.need); };
      const check = async () => { T.$('[data-act="check"]').click(); await T.sleep(500); };
      const nextJob = async () => { T.$('[data-act="next"]').click(); await T.sleep(300); };
      const reach = async (j) => { for (let k = 0; k < j; k++) { await solve(k); await check(); await nextJob(); } };`;
    const names = ['pay', 'share', 'fraction'];
    for (let j = 0; j < 3; j++) {
      const pre = START('build', i, bs) + bd + `await reach(${j});`;
      const nm = `build${i}-${names[j]}`;
      add(`${nm}-fresh`, js(pre), BD);
      add(`${nm}-part`, js(pre + [`await tapC(plan(J[0].price, J[0].coins)[0])`, `await toPlate(0, 1)`, `await fill(1)`][j]), BD);
      add(`${nm}-crowded`, js(pre + [`for (let k = 0; k < 12; k++) await tapC(J[0].coins.indexOf(5) >= 0 ? 5 : J[0].coins[0])`, `await toPlate(0, J[1].total)`, `await fill(J[2].spaces)`][j]), BD);
      add(`${nm}-wrong`, js(pre + [`await tapC(5); await check()`, `await toPlate(0, 1); await check()`, `await fill(J[2].need === 1 ? 2 : 1); await check()`][j]), { ...BD, nudge: true, must: [...BD.must, '.bd-note'] });
      add(`${nm}-solved`, js(pre + `await solve(${j}); await check()`), { ...BD, must: ['.bd-instr', '.read-btn', '.bd-note', '[data-act="next"]'] });
    }
  }
  return S;
}

/* ------------------------------------------------------------------------------------------------ main */
const h = await startHarness({ httpPort: process.env.SQ_FIT_PORT || '8360', cdpPort: process.env.SQ_FIT_CDP || '9470', userData: '/tmp/chrome-nq-fit', shotDir, initScript: INIT });
const { BASE, evalJs, size, nav, shot, problems } = h;

async function main() {
  const checkerSrc = `window.__chk = ${checker.toString()}; 1`;
  await size(1024, 650);
  await nav(BASE + '?unlock=1');
  const W = await evalJs(FIND_WORST);
  console.log('worst-case seeds: ' + JSON.stringify({ detective: W.detective, whoops: W.whoops, train: W.train, build: W.build, pages: W.pages.map((p) => p.map((c) => `${c.type}@${c.seed}/${c.k}`)) }));
  const types = new Set(W.pages.flat().map((c) => c.type));
  ok(['numberline', 'array', 'groups', 'clock', 'coins', 'pattern'].every((t) => types.has(t)), 'pages: every picture-model type is covered: ' + [...types].join(', '));

  const sizes = [...LANDSCAPE.map((s) => [...s, 'landscape']), ...PORTRAIT.map((s) => [...s, 'portrait']), [...EMERGENCY, 'emergency']].filter((s) => !ONLY || ONLY.includes(`${s[0]}x${s[1]}`));
  const states = buildStates(W).filter((s) => !STATE_ONLY || s.id.includes(STATE_ONLY));
  const fails = [];
  let checks = 0;
  const t0 = Date.now();
  for (const [w, hh, kind] of sizes) for (const wide of [false, true]) {
    await size(w, hh);
    await nav(BASE + '?unlock=1' + (wide ? '&widefont=1' : ''), 200);
    await evalJs(checkerSrc);
    const tag = `${w}x${hh}${wide ? '+wide' : ''}`;
    ok(await evalJs(`document.documentElement.classList.contains('widefont')===${wide}`), `${tag}: widefont flag ${wide ? 'on' : 'off'}`);
    ok(await evalJs(`Math.abs(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-h')) - innerHeight) < 1`), `${tag}: --app-h follows the visible height`);
    let bad = 0;
    for (const st of states) {
      let res;
      try {
        await evalJs(st.setup);
        await sleep(120);
        res = await evalJs(`return window.__chk(${JSON.stringify(st.spec)}, ${kind === 'emergency'})`);
        if (res.length && process.env.SQ_FIT_SHOT_FAILS) await shot(`fail-${st.id}-${tag}.png`);
      } catch (e) { res = [['(state)', 'could not run: ' + e.message.slice(0, 160)]]; }
      checks++;
      for (const [el, problem] of res) { fails.push({ state: st.id, size: tag, el, problem }); bad++; }
    }
    ok(bad === 0, `${tag}: ${states.length} states, ${bad} problems`);
  }
  console.log(`\n${checks} state x size checks (${states.length} states x ${sizes.length * 2} size/font runs) in ${Math.round((Date.now() - t0) / 1000)}s`);
  if (fails.length) {
    // compact table: collapse identical (state, element, problem) rows across sizes
    const rows = new Map();
    for (const f of fails) {
      const key = `${f.state} | ${f.el} | ${f.problem.replace(/\d+/g, '#')}`;
      const r = rows.get(key) || { f, sizes: [] }; r.sizes.push(f.size); rows.set(key, r);
    }
    console.log(`\nFAILURES (${fails.length}, ${rows.size} distinct)\nstate | size | element | problem`);
    let n = 0;
    for (const r of rows.values()) { if (n++ >= 150) { console.log(`... ${rows.size - 150} more distinct rows`); break; } console.log(`${r.f.state} | ${r.sizes.length > 3 ? r.sizes.slice(0, 3).join(', ') + ` (+${r.sizes.length - 3})` : r.sizes.join(', ')} | ${r.f.el} | ${r.f.problem}`); }
  }
  ok(problems.length === 0, 'no console errors or exceptions' + (problems.length ? ': ' + [...new Set(problems)].slice(0, 4).join(' | ') : ''));
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
}

main().catch((e) => { console.log('ERROR ' + (e && e.stack || e)); failures++; }).finally(() => { h.cleanup(); process.exit(failures ? 1 : 0); });
