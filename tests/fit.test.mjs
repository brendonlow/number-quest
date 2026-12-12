// Number Quest fit test. Run: node tests/fit.test.mjs
//   SQ_FIT_ONLY=390x660,1024x650   any WxH list (each size is classified by the same rule the app uses)
//   SQ_FIT_SCREENS=shell,train     a subset: shell (home, maps, settings, result, chest, rotate card) and/or detective,pages,whoops,train,build
//   SQ_FIT_CLASS=phone             only the sizes of one class (regular | phone | short | emergency | rotate)
//   SQ_FIT_STATE=train             only states whose id contains this text
// Every screen and every distinct game state at every size, in size classes with their own minimums and rules (the class is the one the app
// puts on <html>: is-phone, is-short, is-rotate or none = regular):
//   regular    the iPad sizes (and 800x1130, 1280x720, 600x900), each with and without ?widefont=1: text 18px, questions/number sentences/options
//              22px, tap targets 56px tall and 44 wide; nothing clipped, overlapping or off screen; the page never scrolls.
//   phone      360x600, 375x550, 390x660, 412x760, 430x740 (widefont too at 360x600 and 390x660): text 16px, questions/options 18px, taps 44x44; same
//              no-scroll rule (the island map may scroll at 375x550); the top bar is one 56px row with the game name on one line.
//   short      960x540, 1024x600, 900x500 (widefont at 960x540): the same minimums as phone, no scrolling.
//   emergency  700x500 and 320x500: may scroll, but nothing may be clipped or unreachable and the minimums of their class still hold.
//   rotate     844x340, 667x320, 932x380: the "turn your phone upright" card covers the screen and is readable; and a round in progress is untouched
//              by going 390x660 -> 844x340 -> 390x660.
// In the page the states are set up with tap helpers and a time-compressed clock; the worst-case rounds (longest text, fullest trays) are found by
// scanning seeds 1..300 first. Ports: SQ_FIT_PORT / SQ_FIT_CDP (default 8360 / 9470). Starts its own server and Chrome and kills only those.
// Screenshots of failures: SQ_FIT_SHOT_FAILS=1, saved in SQ_FIT_SHOTS (default .shots/fit).
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { startHarness, sleep, classify } from './lib/harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const shotDir = process.env.SQ_FIT_SHOTS ? path.resolve(process.env.SQ_FIT_SHOTS) : path.resolve(here, '../.shots/fit');

// Per-class minimums: text a child reads, questions/number sentences/options (big), story sentences (mid), tap target height and width.
const MINS = {
  regular: { text: 18, big: 22, mid: 20, tapH: 56, tapW: 44 },
  phone: { text: 16, big: 18, mid: 18, tapH: 44, tapW: 44 },
  short: { text: 16, big: 18, mid: 18, tapH: 44, tapW: 44 },
  rotate: { text: 18, big: 18, mid: 18, tapH: 44, tapW: 44 }
};
// [w, h, widefont variants, flags]; the class of each size is whatever the app says it is.
const SIZE_LIST = [
  ...[[1024, 650], [1133, 640], [1080, 700], [1180, 710], [1366, 900], [1194, 720], [744, 1010], [768, 900], [820, 1060], [834, 1070], [1024, 1250], [800, 1130], [1280, 720], [600, 900]].map(([w, h]) => ({ w, h, wide: [false, true] })),
  ...[[360, 600, 1], [375, 550, 0, 'mapScroll'], [390, 660, 1], [412, 760], [430, 740]].map(([w, h, ww, f]) => ({ w, h, wide: ww ? [false, true] : [false], mapScroll: f === 'mapScroll' })),
  ...[[960, 540, 1], [1024, 600], [900, 500]].map(([w, h, ww]) => ({ w, h, wide: ww ? [false, true] : [false] })),
  { w: 700, h: 500, wide: [false, true], emergency: true },
  { w: 320, h: 500, wide: [false], emergency: true, mapScroll: true },
  ...[[844, 340], [667, 320], [932, 380]].map(([w, h]) => ({ w, h, wide: [false] }))
];
const classOf = (sz) => (sz.emergency ? 'emergency' : classify(sz.w, sz.h));
const parseOnly = (list) => list.split(',').map((t) => { const [w, h] = t.trim().split('x').map(Number); const known = SIZE_LIST.find((s) => s.w === w && s.h === h); return known || { w, h, wide: [false, true] }; });
const SIZES = process.env.SQ_FIT_ONLY ? parseOnly(process.env.SQ_FIT_ONLY) : SIZE_LIST;
const CLASS_ONLY = process.env.SQ_FIT_CLASS || '';
const SCREENS = process.env.SQ_FIT_SCREENS ? process.env.SQ_FIT_SCREENS.split(',').map((x) => x.trim()) : null;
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
   spec: { must: [selectors fully on screen], text: [{sel, line}], nudge: bool, inline: bool (the game prints the hint itself: no bubble on a phone), map: bool }
   o: { emergency: bool, cls: 'regular' | 'phone' | 'short', min: { text, big, mid, tapH, tapW } }
   ------------------------------------------------------------------------------------------------ */
function checker(spec, o) {
  var emergency = o.emergency, MIN = o.min, CLS = o.cls, SMALL = CLS === 'phone' || CLS === 'short';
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


  /* contrast of a piece of text against the first solid background behind it (null when it cannot be told: gradients, pictures, see-through chains) */
  function parseRgb(c) { var m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; var p = m[1].split(',').map(parseFloat); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; }
  function lum(c) { function f(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); } return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); }
  function contrastOf(e, cs) {
    if (e.closest('[disabled], .is-locked, svg, .bd-cv, .pg-coin-val')) return null;   // coin values sit on a face drawn by a pseudo-element, which cannot be measured here
    var fg = parseRgb(cs.color), bg = null, op = 1;
    if (!fg) return null;
    for (var a = e; a && a.nodeType === 1; a = a.parentElement) {
      var c = getComputedStyle(a); op *= parseFloat(c.opacity);
      if (!bg) { if (c.backgroundImage !== 'none') return null; var b = parseRgb(c.backgroundColor); if (b && b.a > 0) { if (b.a < 0.95) return null; bg = b; } }
    }
    if (!bg) return null;
    if (fg.a < 1 || op < 1) { var k = fg.a * op; fg = { r: fg.r * k + bg.r * (1 - k), g: fg.g * k + bg.g * (1 - k), b: fg.b * k + bg.b * (1 - k) }; }
    var l1 = lum(fg), l2 = lum(bg), hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }

  /* map: stones, their labels and the header must not overlap each other (skipVp: the map may be scrolled, so only overlaps are judged) */
  function mapChecks(skipVp) {
    var items = Array.prototype.slice.call(document.querySelectorAll('.stone, .stone-label, .chest, .stone-stars, .map-head > *')).filter(visible);
    items.forEach(function (e) { if (!skipVp && !inside(rect(e), VP, TOL)) add(e, 'map item outside the viewport'); });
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
    if (!decs.length && CLS !== 'phone') add('.decor', 'map: no decorations found');
    decs.forEach(function (dd) {
      var dr = rect(dd);
      if (!skipVp && !inside(dr, VP, TOL)) add(dd, 'map: decoration is off screen');
      solid.forEach(function (sd) {
        var sr2 = rect(sd), w2 = Math.min(dr.r, sr2.r) - Math.max(dr.l, sr2.l), h2 = Math.min(dr.b, sr2.b) - Math.max(dr.t, sr2.t);
        if (w2 > 1 && h2 > 1) add(dd, 'map: decoration overlaps ' + label(sd));
      });
    });
      /* phone: the five stones and then the chest run from top to bottom in order, each with its label beside it and clear of the screen edge */
    if (CLS === 'phone') {
      var seq = Array.prototype.slice.call(document.querySelectorAll('.stone-wrap')).filter(visible), prevY = -1e9;
      if (seq.length !== 6) add('.stone-wrap', 'phone map: expected 5 stones and a chest, found ' + seq.length);
      seq.forEach(function (w, i) { var y = rect(w).t; if (y <= prevY) add(w, 'phone map: stone ' + (i + 1) + ' is not below the one before it'); prevY = y;
        var lb = w.querySelector('.stone-label'), st = w.querySelector('.stone, .chest');
        if (lb && st) { var lr = rect(lb), sr = rect(st); if (lr.t > sr.b || lr.b < sr.t) add(lb, 'phone map: label is not beside its stone'); if (Math.abs(lr.l - sr.r) > 40 && Math.abs(sr.l - lr.r) > 40) add(lb, 'phone map: label is not next to its stone'); } });
    }
  }

  /* phone and short: the round top bar is one slim row; on a phone the game name is on ONE line and the subtitle is gone */
  function topBarChecks() {
    var bar = document.querySelector('.round-top');
    if (!bar || !visible(bar)) return;
    var br = rect(bar), ti = bar.querySelector('.round-title');
    if (CLS === 'phone') {
      if (br.h > 64) add(bar, 'phone top bar is ' + Math.round(br.h) + 'px tall, expected about 56');
      var sub = bar.querySelector('.rt-sub'); if (sub && visible(sub)) add(sub, 'phone top bar still shows the round subtitle');
      if (ti) { var lh = parseFloat(getComputedStyle(ti).lineHeight) || parseFloat(getComputedStyle(ti).fontSize) * 1.25; if (rect(ti).h > lh * 1.5) add(ti, 'phone top bar title wraps onto more than one line'); }
    } else if (br.h > 62) add(bar, 'short top bar is ' + Math.round(br.h) + 'px tall, expected about 56');
  }

  /* scroll reachability, every class: inside every scrollable panel (overflow auto or scroll) nothing starts above or left of the panel's scroll origin
     (upward and leftward overflow can never be scrolled to: centred or reversed content in a panel that is too small does exactly that), and every
     control in a panel can be brought fully into the panel's visible box by scrolling it (the scroll positions are put back afterwards) */
  (function scrollReach() {
    var panels = Array.prototype.filter.call(document.querySelectorAll('body *'), function (a) {
      if (!visible(a) || (top && !top.contains(a) && !a.contains(top))) return false;
      var c = getComputedStyle(a); return /(auto|scroll)/.test(c.overflowY) || /(auto|scroll)/.test(c.overflowX);
    });
    var saved = panels.map(function (a) { return [a, a.scrollTop, a.scrollLeft]; });
    panels.forEach(function (a) {
      var ar = a.getBoundingClientRect(), ox = ar.left + a.clientLeft - a.scrollLeft, oy = ar.top + a.clientTop - a.scrollTop;   // where the scroll origin is on screen now
      Array.prototype.forEach.call(a.querySelectorAll('*'), function (d) {
        if (!visible(d) || getComputedStyle(d).position === 'fixed' || ariaHidden(d)) return;
        if (d.parentElement !== a && !d.matches(INTERACTIVE + ', ' + DROP)) return;
        for (var m = d.parentElement; m && m !== a; m = m.parentElement) if (panels.indexOf(m) >= 0) return;   // inside a nested panel: that panel is the one that judges it
        var r = rect(d);
        if (r.t - oy < -1 || r.l - ox < -1) add(d, 'starts ' + Math.round(Math.max(oy - r.t, ox - r.l)) + 'px above/left of the scroll origin of ' + label(a) + ', so scrolling can never reach it');
      });
    });
    els.forEach(function (e) {
      var chain = [];
      for (var a = e.parentElement; a && a !== document.documentElement; a = a.parentElement) if (panels.indexOf(a) >= 0) chain.push(a);
      chain.forEach(function (a) {
        var er = rect(e), ar = clipRect(a);
        if (er.h > ar.b - ar.t + TOL || er.w > ar.r - ar.l + TOL) { add(e, 'is bigger than the scroll panel ' + label(a) + ' that holds it'); return; }
        a.scrollTop += er.t - ar.t; a.scrollLeft += er.l - ar.l;
        var q = rect(e);
        if (!inside(q, ar, TOL)) add(e, 'cannot be scrolled fully into the scroll panel ' + label(a) + ' (' + [q.l, q.t, q.r, q.b].map(Math.round) + ' in ' + [ar.l, ar.t, ar.r, ar.b].map(Math.round) + ')');
      });
    });
    saved.forEach(function (s) { s[0].scrollTop = s[1]; s[0].scrollLeft = s[2]; });
  })();

  /* Build It! items (phone and short): the EFFECTIVE touch area of an item is the smaller of its ::after box (44px) and the centre-to-centre distance to the
     nearest other item (touch areas of items closer than 44px overlap, so each one really only gets that much). The rule is the solver's own: an item's
     place (a group or the tray) must space its n items as far apart as its box allows, up to 44px: columns = floor((width + p - s) / p), rows needed =
     ceil(n / columns), and rows * p - (p - s) <= height; so where 44 fits (roomy) the effective area must be 44px, and in a crowded place it must be the
     largest pitch p that does fit. The floor is s + 2 (28px drawn items, the smallest the solver draws, are 30px apart): below that no layout exists. */
  if (SMALL) {
    var toks = Array.prototype.filter.call(document.querySelectorAll('.bd-token'), visible);
    toks.forEach(function (e) {
      var r = rect(e), cx = r.l + r.w / 2, cy = r.t + r.h / 2, af = getComputedStyle(e, '::after'), near = Infinity;
      var box = Math.min(parseFloat(af.width) || r.w, parseFloat(af.height) || r.h);
      toks.forEach(function (o) { if (o !== e) { var q = rect(o); near = Math.min(near, Math.max(Math.abs(cx - (q.l + q.w / 2)), Math.abs(cy - (q.t + q.h / 2)))); } });
      var eff = Math.min(box, near), par = e.parentElement, pc = getComputedStyle(par), s = parseFloat(getComputedStyle(e).width) || r.w;
      var iw = par.clientWidth - parseFloat(pc.paddingLeft) - parseFloat(pc.paddingRight), ih = par.clientHeight - parseFloat(pc.paddingTop) - parseFloat(pc.paddingBottom);
      var n = par.querySelectorAll('.bd-token').length, p = 44, cols;
      for (; p > s + 2; p--) { cols = Math.max(1, Math.floor((iw + p - s) / p)); if (Math.ceil(n / cols) * p - (p - s) <= ih + 0.5) break; }
      if (eff < p - 0.2) add(e, 'effective touch area is ' + eff.toFixed(1) + 'px (::after ' + box + ', nearest item ' + near.toFixed(1) + ' away), but its place has room for ' + n + ' items at ' + p + 'px');
    });
  }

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
    if (spec.map) mapChecks(true);
    if (SMALL) topBarChecks();
    return out;
  }

  /* (a) no page-level scroll; the app is as tall as the visible area; the containers do not scroll */
  var de = document.documentElement;
  if (de.scrollHeight > VH + 1 || de.scrollWidth > VW + 1) add('page', 'page scrolls ' + de.scrollWidth + 'x' + de.scrollHeight + ' in ' + VW + 'x' + VH);
  if (Math.abs(document.body.offsetHeight - VH) > 1) add('body', 'body height ' + document.body.offsetHeight + ' is not the visible height ' + VH);
  Array.prototype.forEach.call(document.querySelectorAll('.screen, .overlay, .round-body, #app'), function (c) {
    if (!visible(c) || c.classList.contains('sq-scroll')) return;
    if (top && c !== top && c.id !== 'app') return;   // an overlay is open: what is behind it is not being judged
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
    if (e.classList.contains('bd-token')) { var af = getComputedStyle(e, '::after'); tall = parseFloat(af.height) || r.h; wide = parseFloat(af.width) || r.w; var tokMin = SMALL ? 27.5 : 35.5; if (r.h < tokMin || r.w < tokMin) add(e, 'token ' + Math.round(r.w) + 'x' + Math.round(r.h) + ' is under ' + Math.ceil(tokMin) + 'px'); }   /* a drawn token: 36px regular, 28px on a phone or short screen (44px touch area) */
    if (tall < MIN.tapH - 0.5 || wide < MIN.tapW - 0.5) add(e, 'tap target ' + Math.round(wide) + 'x' + Math.round(tall) + ' is under ' + MIN.tapW + 'x' + MIN.tapH);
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
    if (top && !top.contains(e)) return;   // an overlay is open: only its own text is judged
    var own = Array.prototype.some.call(e.childNodes, function (n) { return n.nodeType === 3 && /[A-Za-z0-9]/.test(n.textContent); });
    if (!own) return;
    var cs = getComputedStyle(e), fs = parseFloat(cs.fontSize), sc = scrollerOf(e), r = rect(e);
    var ct = contrastOf(e, cs); if (ct !== null && ct < (fs >= 24 || (fs >= 18.66 && parseInt(cs.fontWeight, 10) >= 700) ? 3 : 4.5) - 0.01) add(e, 'text contrast ' + ct.toFixed(2) + ':1 is too low (needs 4.5, or 3 for large text)');
    if (fs < MIN.text - 0.01) add(e, 'text is ' + fs + 'px, under ' + MIN.text + 'px');
    else if (e.matches(BIG) && fs < MIN.big - 0.01) add(e, 'question/number sentence/option is ' + fs + 'px, under ' + MIN.big + 'px');
    else if (e.matches(MID) && fs < MIN.mid - 0.01) add(e, 'story sentence is ' + fs + 'px, under ' + MIN.mid + 'px');
    if (!sc && !inside(r, VP, TOL)) add(e, 'text outside the viewport (' + [r.l, r.t, r.r, r.b].map(Math.round).join(',') + ')');
    if (!sc && !(e instanceof SVGElement) && cs.display !== 'inline' && !(e.matches('.round-title') && cs.textOverflow === 'ellipsis') && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 2) && !e.closest('.sq-scroll') && !e.matches('.bd-pile, .bd-pile *')) add(e, 'text spills out of its box (' + e.scrollWidth + 'x' + e.scrollHeight + ' in ' + e.clientWidth + 'x' + e.clientHeight + ')');
    for (var p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      if (p.classList.contains('sq-scroll')) break;
      if (overflowClips(p) && !inside(r, clipRect(p), TOL)) { add(e, 'text clipped by overflow ancestor ' + label(p)); break; }
    }
  });
  Array.prototype.forEach.call(document.querySelectorAll('svg text'), function (t) {
    if (!visible(t) || ariaHidden(t)) return;
    var m = t.getScreenCTM(), fs = parseFloat(getComputedStyle(t).fontSize) * (m ? m.a : 1);
    if (fs < MIN.text - 0.01) add(t, 'picture label "' + t.textContent + '" is ' + fs.toFixed(1) + 'px, under ' + MIN.text + 'px');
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
    if (spec.inline && CLS === 'phone') {   // the game prints this same hint itself: on a phone the bubble must NOT be there (it would only cover the question)
      if (nb) add(nb, 'phone: the game shows this hint inline, so Pip\'s bubble should not appear');
    } else if (!nb) add('.nudge-bubble', 'a nudge was expected on screen');
    else {
      /* never hidden behind anything: with pointer events switched on for the probe, the points across the bubble and Pip all land on the nudge itself */
      var nd = nb.closest('.nudge'), pe = nd.style.pointerEvents; nd.style.pointerEvents = 'auto';
      [[.5, .5], [.1, .5], [.9, .5], [.5, .15], [.5, .85]].forEach(function (f) {
        var q = rect(nb), px = q.l + q.w * f[0], py = q.t + q.h * f[1], t = document.elementFromPoint(px, py);
        if (!t || !nd.contains(t)) add(nb, 'nudge is covered at ' + Math.round(px) + ',' + Math.round(py) + ' by ' + (t ? label(t) : 'nothing'));
      });
      nd.style.pointerEvents = pe;
      var nr = rect(nb);
      if (nb.scrollHeight > nb.clientHeight + 1 || nb.scrollWidth > nb.clientWidth + 1) add(nb, 'nudge text does not fit its bubble (' + nb.scrollWidth + 'x' + nb.scrollHeight + ' in ' + nb.clientWidth + 'x' + nb.clientHeight + ')');
      if (!inside(nr, VP, TOL)) add(nb, 'nudge bubble is off screen');
      var bar = document.querySelector('.round-top');
      if (CLS === 'phone' && bar) {   // phone: a full-width strip straight under the top bar
        var br = rect(bar);
        if (nr.t < br.b - 1) add(nb, 'phone nudge starts above the bottom of the top bar');
        if (nr.t > br.b + 14) add(nb, 'phone nudge is not directly under the top bar (' + Math.round(nr.t - br.b) + 'px below)');
        if (rect(nb.closest('.nudge')).w < VW - 24) add(nb, 'phone nudge is not full width (' + Math.round(rect(nb.closest('.nudge')).w) + ' of ' + VW + ')');
      }
      ['[data-act="close"]', '.round-progress'].forEach(function (s) {
        var o = document.querySelector('.round-top ' + s);
        if (o && visible(o)) { var or = rect(o); if (Math.min(nr.r, or.r) - Math.max(nr.l, or.l) > 2 && Math.min(nr.b, or.b) - Math.max(nr.t, or.t) > 2) add(nb, 'nudge covers ' + s); }
      });
    }
  }

  if (spec.map) mapChecks(false);
  if (SMALL) topBarChecks();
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
  const add = (id, setup, spec) => S.push({ id, setup, spec, group: (/^(detective|pages|whoops|train|build)/.exec(id) || ['shell'])[0] });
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
  add('placeholder', js(`const g = SQ.games.detective; delete SQ.games.detective; SQ.shell.round(0, 0); SQ.games.detective = g`), { must: ['[data-act="placeholder-done"]', '[data-act="close"]'] });
  add('rotate', js(`SQ.debug.start('detective', 0)`), { rotate: true });
  for (let i = 0; i < 3; i++) {
    /* detective: clues, sum, after a miss, solved */
    const ds = W.detective[i];
    add(`detective${i}-clues`, js(START('detective', i, ds)), DET);
    add(`detective${i}-clue1`, js(START('detective', i, ds) + `const q = SQ.debug.round.questions[0]; T.$('.dt-row[data-i="' + q.need[0] + '"]').click()`), DET);
    add(`detective${i}-clue-miss`, js(START('detective', i, ds) + `const R = SQ.debug.round, q = R.questions[0]; const bad = R.sentences.map((_, k) => k).filter((k) => q.need.indexOf(k) < 0); T.$('.dt-row[data-i="' + bad[0] + '"]').click(); T.$('.dt-row[data-i="' + bad[1] + '"]').click()`), { ...DET, nudge: true, inline: true, must: [...DET.must, '.dt-hint'] });
    const toSum = `const R = SQ.debug.round; async function clues(q) { q.need.forEach((n) => T.$('.dt-row[data-i="' + n + '"]').click()); await T.sleep(900); }`;
    add(`detective${i}-sum`, js(START('detective', i, ds) + toSum + `await clues(R.questions[0])`), { ...DET, must: [...DET.must, '.dt-opt'] });
    add(`detective${i}-sum-miss`, js(START('detective', i, ds) + toSum + `await clues(R.questions[0]); const q = R.questions[0]; const bad = [0, 1, 2].filter((o) => o !== q.answer); T.$('.dt-opt[data-o="' + bad[0] + '"]').click(); T.$('.dt-opt[data-o="' + bad[1] + '"]').click()`), { ...DET, nudge: true, inline: true, must: [...DET.must, '.dt-opt', '.dt-hint'] });
    add(`detective${i}-right`, js(START('detective', i, ds) + toSum + `await clues(R.questions[0]); T.$('.dt-opt[data-o="' + R.questions[0].answer + '"]').click()`), { ...DET, must: [...DET.must, '.dt-explain', '[data-act="dt-next"]'] });
    add(`detective${i}-solved`, js(START('detective', i, ds) + toSum + `for (let n = 0; n < 3; n++) { await clues(R.questions[n]); T.$('.dt-opt[data-o="' + R.questions[n].answer + '"]').click(); if (n < 2) { T.$('[data-act="dt-next"]').click(); await T.sleep(100); } } await T.sleep(100)`), { must: ['.dt-solved'] });
    /* pages: every picture-model type, question and answered */
    W.pages[i].forEach((c) => {
      const go = START('pages', i, c.seed) + `const R = SQ.debug.round; for (let k = 0; k < ${c.k}; k++) { T.$('.pg-opt[data-i="' + R.pages[k].answer + '"]').click(); await T.sleep(200); T.$('[data-act="pg-next"]').click(); await T.sleep(200); }`;
      add(`pages${i}-${c.type}-${c.kind.toLowerCase().replace(/ /g, '')}-q`, js(go), PG);
      add(`pages${i}-${c.type}-${c.kind.toLowerCase().replace(/ /g, '')}-miss`, js(go + `const p = R.pages[${c.k}]; T.$('.pg-opt[data-i="' + [0, 1, 2].find((o) => o !== p.answer) + '"]').click(); await T.sleep(100)`), { ...PG, nudge: true });
      add(`pages${i}-${c.type}-${c.kind.toLowerCase().replace(/ /g, '')}-right`, js(go + `T.$('.pg-opt[data-i="' + R.pages[${c.k}].answer + '"]').click(); await T.sleep(900)`), { ...PG, must: [...PG.must, '.pg-explain', '[data-act="pg-next"]'], text: [{ sel: '.pg-textbox, .pg-explain', line: '.pg-text' }] });   // on phone and short the explanation takes the story's place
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
      add(`${nm}-wrong`, js(pre + [`await tapC(5); await check()`, `await toPlate(0, 1); await check()`, `await fill(J[2].need === 1 ? 2 : 1); await check()`][j]), { ...BD, nudge: true, inline: true, must: [...BD.must, '.bd-note'] });
      add(`${nm}-solved`, js(pre + `await solve(${j}); await check()`), { ...BD, must: ['.bd-instr', '.read-btn', '.bd-note', '[data-act="next"]'] });
    }
  }
  return S;
}

/* ------------------------------------------------------------------------------------------------
   The rotate card checker (in the page): under is-rotate the card covers the whole screen, its text is readable and inside the screen, and
   the app underneath cannot be seen or touched (every probe point lands inside the card).
   ------------------------------------------------------------------------------------------------ */
function rotateChecker(minText) {
  var out = [], VW = window.innerWidth, VH = window.innerHeight;
  var card = document.getElementById('rotate-card');
  if (!document.documentElement.classList.contains('is-rotate')) out.push(['html', 'is-rotate class missing']);
  if (!card) return out.concat([['#rotate-card', 'missing']]);
  var cs = getComputedStyle(card), r = card.getBoundingClientRect();
  if (cs.display === 'none' || cs.visibility === 'hidden') return out.concat([['#rotate-card', 'is not shown']]);
  if (r.left > 1 || r.top > 1 || r.right < VW - 1 || r.bottom < VH - 1) out.push(['#rotate-card', 'does not cover the screen (' + [r.left, r.top, r.right, r.bottom].map(Math.round) + ' in ' + VW + 'x' + VH + ')']);
  [[.5, .5], [.05, .05], [.95, .05], [.05, .95], [.95, .95], [.5, .1], [.5, .9]].forEach(function (p) {
    var t = document.elementFromPoint(VW * p[0], VH * p[1]);
    if (!t || !card.contains(t)) out.push(['#rotate-card', 'the app shows through at ' + Math.round(VW * p[0]) + ',' + Math.round(VH * p[1])]);
  });
  var tx = card.querySelector('.rc-text'), tr = tx.getBoundingClientRect(), fs = parseFloat(getComputedStyle(tx).fontSize);
  if (!/upright/i.test(tx.textContent)) out.push(['.rc-text', 'text does not ask for the phone to be turned upright']);
  if (fs < minText - 0.01) out.push(['.rc-text', 'text is ' + fs + 'px, under ' + minText + 'px']);
  if (getComputedStyle(tx).textAlign !== 'center') out.push(['.rc-text', 'text is not centred']);
  if (tr.left < 0 || tr.right > VW + 1 || tr.top < 0 || tr.bottom > VH + 1) out.push(['.rc-text', 'text is outside the screen']);
  if (tx.scrollWidth > tx.clientWidth + 1 || tx.scrollHeight > tx.clientHeight + 1) out.push(['.rc-text', 'text spills out of its box']);
  ['.rc-pip', '.rc-phone'].forEach(function (sel) { var n = card.querySelector(sel); if (!n) { out.push([sel, 'missing']); return; } var q = n.getBoundingClientRect(); if (q.left < 0 || q.right > VW + 1 || q.top < 0 || q.bottom > VH + 1) out.push([sel, 'is outside the screen']); });
  if (document.documentElement.scrollHeight > VH + 1) out.push(['page', 'page scrolls']);
  return out;
}

/* ------------------------------------------------------------------------------------------------ main */
const h = await startHarness({ httpPort: process.env.SQ_FIT_PORT || '8360', cdpPort: process.env.SQ_FIT_CDP || '9470', userData: '/tmp/chrome-nq-fit-' + (process.env.SQ_FIT_CDP || '9470'), shotDir, initScript: INIT });
const { BASE, evalJs, size, nav, shot, problems } = h;

// A round in progress survives being turned sideways and back: 390x660 -> 844x340 -> 390x660 leaves the same DOM node, the same markup and the same round.
async function rotateRoundTrip(checkerSrc) {
  await size(390, 660); await nav(BASE + '?unlock=1&seed=5', 200); await evalJs(checkerSrc);
  await evalJs(js(`window.__ev = []; window.addEventListener('sq:sizeclass', (e) => __ev.push(e.detail.from + '>' + e.detail.to)); await T.start('detective', 0, 5); const R = SQ.debug.round, q = R.questions[0]; const bad = R.sentences.map((_, k) => k).filter((k) => q.need.indexOf(k) < 0); T.$('.dt-row[data-i="' + bad[0] + '"]').click()`));
  await sleep(4000);   // the nudge goes away on its own after 3.6 s
  await evalJs(js(`const q = SQ.debug.round.questions[0]; T.$('.dt-row[data-i="' + q.need[0] + '"]').click(); await T.sleep(100); const rs = document.querySelector('.round-screen'); window.__snap = { node: rs, html: rs.outerHTML, round: JSON.stringify(SQ.debug.round) }`));
  ok(await evalJs(`SQ.ui.sizeClass() === 'phone' && document.documentElement.classList.contains('is-phone')`), 'rotate: 390x660 is the phone class');
  await size(844, 340); await sleep(300);
  ok(await evalJs(`SQ.ui.sizeClass() === 'rotate' && document.documentElement.className.split(' ').filter((c) => /^is-/.test(c)).join() === 'is-rotate'`), 'rotate: 844x340 is the rotate class, and only that one');
  const mid = await evalJs(`return window.__chk_rotate()`);
  ok(mid.length === 0, 'rotate: the card covers the round at 844x340' + (mid.length ? ' ' + JSON.stringify(mid) : ''));
  ok(await evalJs(`document.querySelector('.round-screen') === __snap.node && !!document.querySelector('.round-screen').isConnected`), 'rotate: the round is still mounted (same DOM node) while turned sideways');
  await size(390, 660); await sleep(300);
  ok(await evalJs(`SQ.ui.sizeClass() === 'phone' && !document.documentElement.classList.contains('is-rotate')`), 'rotate: back at 390x660 the phone class is back and the card is gone');
  const same = await evalJs(`const rs = document.querySelector('.round-screen'); return { node: rs === __snap.node, html: rs.outerHTML === __snap.html, round: JSON.stringify(SQ.debug.round) === __snap.round, ev: __ev.join(',') }`);
  ok(same.node && same.html && same.round, `rotate: the round is identical after 390x660 -> 844x340 -> 390x660 (same node ${same.node}, same markup ${same.html}, same round data ${same.round})`);
  ok(same.ev === 'phone>rotate,rotate>phone', `rotate: sq:sizeclass fired once each way (${same.ev})`);
  ok(await evalJs(`return !document.querySelector('.nudge') && !document.querySelector('.is-dragging')`), 'rotate: nothing is left over (no nudge, no drag in progress)');
}

async function main() {
  const checkerSrc = `window.__chk = ${checker.toString()}; window.__chk_rotate = () => (${rotateChecker.toString()})(18); 1`;
  await size(1024, 650);
  await nav(BASE + '?unlock=1');
  const W = await evalJs(FIND_WORST);
  console.log('worst-case seeds: ' + JSON.stringify({ detective: W.detective, whoops: W.whoops, train: W.train, build: W.build, pages: W.pages.map((p) => p.map((c) => `${c.type}@${c.seed}/${c.k}`)) }));
  const types = new Set(W.pages.flat().map((c) => c.type));
  ok(['numberline', 'array', 'groups', 'clock', 'coins', 'pattern'].every((t) => types.has(t)), 'pages: every picture-model type is covered: ' + [...types].join(', '));

  const sizes = SIZES.filter((s) => !CLASS_ONLY || classOf(s) === CLASS_ONLY);
  const all = buildStates(W).filter((s) => !STATE_ONLY || s.id.includes(STATE_ONLY));
  const wanted = all.filter((s) => !SCREENS || SCREENS.includes(s.group));
  const fails = [], perGame = {}, checked = {}, failedStates = {};
  let checks = 0;
  const t0 = Date.now();
  for (const sz of sizes) for (const wide of sz.wide) {
    const { w, h: hh } = sz, cls = classify(w, hh), label = classOf(sz), tag = `${w}x${hh}${wide ? '+wide' : ''}`;
    await size(w, hh);
    await nav(BASE + '?unlock=1' + (wide ? '&widefont=1' : ''), 200);
    await evalJs(checkerSrc);
    ok(await evalJs(`document.documentElement.classList.contains('widefont')===${wide}`), `${tag} (${label}): widefont flag ${wide ? 'on' : 'off'}`);
    ok(await evalJs(`Math.abs(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-h')) - innerHeight) < 1`), `${tag}: --app-h follows the visible height`);
    ok(await evalJs(`SQ.ui.sizeClass() === ${JSON.stringify(cls)} && ['phone','short','rotate'].every((c) => document.documentElement.classList.contains('is-' + c) === (c === ${JSON.stringify(cls)}))`), `${tag}: size class is ${cls}`);
    // rotate sizes: only the card is judged (games are not laid out for them); other sizes never run the rotate state
    const states = cls === 'rotate' ? wanted.filter((s) => s.spec.rotate) : wanted.filter((s) => !s.spec.rotate);
    let bad = 0;
    for (const st of states) {
      let res;
      try {
        await evalJs(st.setup);
        await sleep(120);
        if (st.spec.rotate) res = await evalJs(`return window.__chk_rotate()`);
        else res = await evalJs(`return window.__chk(${JSON.stringify(st.spec)}, ${JSON.stringify({ emergency: !!sz.emergency || !!(sz.mapScroll && st.spec.map), cls: cls === 'regular' ? 'regular' : cls, min: MINS[cls] })})`);
        if (res.length && process.env.SQ_FIT_SHOT_FAILS) await shot(`fail-${st.id}-${tag}.png`);
      } catch (e) { res = [['(state)', 'could not run: ' + e.message.slice(0, 160)]]; }
      checks++;
      { const k = `${st.group} @ ${label}`; checked[k] = (checked[k] || 0) + 1; if (res.length) (failedStates[k] = failedStates[k] || new Set()).add(st.id + ' ' + tag); }
      for (const [el, problem] of res) { fails.push({ state: st.id, group: st.group, size: tag, cls: label, el, problem }); bad++; }
    }
    ok(bad === 0, `${tag} (${label}): ${states.length} states, ${bad} problems`);
  }
  if (!SCREENS || SCREENS.includes('shell')) if (!CLASS_ONLY || CLASS_ONLY === 'rotate') await rotateRoundTrip(checkerSrc);
  console.log(`\n${checks} state x size checks in ${Math.round((Date.now() - t0) / 1000)}s`);
  if (fails.length) {
    // per game and class, how many distinct problems (starting points for the people laying out the games)
    for (const f of fails) { const k = `${f.group} @ ${f.cls}`; (perGame[k] = perGame[k] || new Set()).add(`${f.state} ${f.size} ${f.el} ${f.problem.replace(/\d+/g, '#')}`); }
    console.log('\nFAILING CHECKS BY SCREEN GROUP AND SIZE CLASS (state x size x element x problem)');
    for (const k of Object.keys(perGame).sort()) console.log(`  ${k}: ${failedStates[k].size} of ${checked[k]} state x size checks fail, ${perGame[k].size} distinct problems`);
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
