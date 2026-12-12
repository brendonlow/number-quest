/* Number Quest core: the shared API every game builds on. Everything hangs off window.SQ (the SQ namespace is kept from the sibling reading game). */
(function () {
  'use strict';
  var SQ = window.SQ = window.SQ || {};

  /* ---------- rounds + game registry ---------- */
  SQ.rounds = { detective: [], pages: [], whoops: [], train: [], build: [] };
  SQ.games = {};
  SQ.registerGame = function (type, def) { SQ.games[type] = def; };
  SQ.debug = SQ.debug || {};

  var params = new URLSearchParams(location.search);
  SQ.unlockAll = params.get('unlock') === '1';

  /* ---------- viewport: size the app to the real visible area ---------- */
  // iPad Safari's tab/address bars make the visible area shorter than 100vh, so the app height comes from
  // visualViewport (innerHeight as fallback) and lands in --app-h. --uh is "1% of the visible height" for clamp().
  var docEl = document.documentElement;
  // Size classes: exactly one of is-phone / is-short / is-rotate on <html> (none = "regular"), from the visible size.
  //   portrait (not wider than tall), width under 600  -> phone      landscape, height under 480  -> rotate
  //   landscape, height 480 to under 640               -> short      everything else             -> regular
  function classify(w, h) {
    if (w > h) return h < 480 ? 'rotate' : (h < 640 ? 'short' : 'regular');
    return w < 600 ? 'phone' : 'regular';
  }
  var sizeClass = 'regular', sizeKnown = false;
  function sizeApp() {
    var vv = window.visualViewport;
    var h = Math.round((vv && vv.height) || window.innerHeight || 0);
    var w = Math.round(window.innerWidth || (vv && vv.width) || 0);
    if (!h) return;
    docEl.style.setProperty('--app-h', h + 'px');
    docEl.style.setProperty('--uh', (h / 100) + 'px');
    var next = classify(w, h);
    if (next === sizeClass && sizeKnown) return;
    var prev = sizeClass;
    sizeClass = next;
    ['phone', 'short', 'rotate'].forEach(function (c) { docEl.classList.toggle('is-' + c, c === next); });
    if (sizeKnown) {
      if (next === 'rotate') { // the rotate card covers everything: stop any reading aloud and let go of any drag in progress
        try { if (SQ.speech) SQ.speech.stop(); } catch (e) { /* ignore */ }
        try { if (SQ.drag && SQ.drag.cancelAll) SQ.drag.cancelAll(); } catch (e) { /* ignore */ }
      }
      var ev;
      try { ev = new CustomEvent('sq:sizeclass', { detail: { from: prev, to: next } }); } catch (e) { ev = document.createEvent('CustomEvent'); ev.initCustomEvent('sq:sizeclass', false, false, { from: prev, to: next }); }
      window.dispatchEvent(ev);
    }
    sizeKnown = true;
  }
  sizeApp();
  window.addEventListener('resize', sizeApp);
  window.addEventListener('orientationchange', function () { sizeApp(); setTimeout(sizeApp, 250); });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', sizeApp);
  // Debug: ?widefont=1 widens every glyph a little, to stand in for the wider SF Rounded on a real iPad.
  if (params.get('widefont') === '1') docEl.classList.add('widefont');

  /* ---------- tiny DOM helper ---------- */
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (typeof attrs === 'string') {
      n.className = attrs;
    } else if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k === 'html') n.innerHTML = v;
        else if (k === 'dataset') Object.keys(v).forEach(function (d) { n.dataset[d] = v[d]; });
        else if (k === 'style' && typeof v === 'object') Object.keys(v).forEach(function (s) {
          if (s.indexOf('--') === 0) n.style.setProperty(s, v[s]); else n.style[s] = v[s];
        });
        else if (k.length > 2 && k.indexOf('on') === 0 && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
        else n.setAttribute(k, v === true ? '' : v);
      });
    }
    if (children !== undefined && children !== null) {
      (Array.isArray(children) ? children : [children]).forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
      });
    }
    return n;
  }

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* ---------- progress store ---------- */
  var KEY = 'numberquest.v1';
  function fresh() { return { stars: {}, chests: {}, sound: true, voice: null, speed: 'normal' }; }
  var state = fresh();
  try {
    var raw = localStorage.getItem(KEY);
    if (raw) {
      var parsed = JSON.parse(raw);
      state = {
        stars: (parsed && parsed.stars) || {},
        chests: (parsed && parsed.chests) || {},
        sound: !(parsed && parsed.sound === false),
        voice: (parsed && parsed.voice && typeof parsed.voice === 'object' && (parsed.voice.uri || parsed.voice.name)) ? { uri: String(parsed.voice.uri || ''), name: String(parsed.voice.name || '') } : null,
        speed: (parsed && parsed.speed === 'slow') ? 'slow' : 'normal'
      };
    }
  } catch (e) { state = fresh(); }

  SQ.store = {
    state: state,
    save: function () {
      if (SQ.unlockAll) return; // ?unlock=1 is never persisted
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private mode etc. */ }
    },
    stars: function (id) { return state.stars[id] || 0; },
    bestStars: function (id, n) {
      if (n > (state.stars[id] || 0)) state.stars[id] = n;
      this.save();
      return state.stars[id];
    },
    chestOpen: function (i) { return !!state.chests[i]; },
    openChest: function (i) { state.chests[i] = true; this.save(); },
    setSound: function (on) { state.sound = !!on; this.save(); },
    setVoice: function (v) { state.voice = v ? { uri: v.voiceURI || '', name: v.name || '' } : null; this.save(); },
    setSpeed: function (s) { state.speed = s === 'slow' ? 'slow' : 'normal'; this.save(); },
    reset: function () {
      state.stars = {}; state.chests = {}; state.sound = true; // the reading voice and speed are grown-up settings, so they stay
      try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
      if (state.voice || state.speed !== 'normal') this.save();
    }
  };

  /* ---------- speech ---------- */
  var speech = SQ.speech = { speaking: false, owner: null, subs: [], queue: [], session: 0, voiceSubs: [], rates: { normal: 0.92, slow: 0.78 } };
  function notify() {
    speech.subs = speech.subs.filter(function (f) { return f.alive(); });
    speech.subs.forEach(function (f) { f.fn(); });
  }

  /* Voice ranking. iPadOS lists dozens of English voices, many robotic or silly, so score them instead of taking the first. */
  var BAD_VOICES = ('albert,bad news,bahh,bells,boing,bubbles,cellos,good news,jester,organ,pipe organ,superstar,trinoids,whisper,wobble,zarvox,deranged,hysterical,princess,' +
    'fred,junior,kathy,ralph,bruce,agnes,vicki,victoria,eddy,flo,grandma,grandpa,reed,rocko,sandy,shelley').split(',');
  var GOOD_VOICES = ('karen,matilda,lee,catherine,serena,kate,stephanie,martha,daniel,arthur,ava,zoe,samantha,allison,susan,evan,nathan,joelle,noelle,tom,moira,tessa').split(',');
  var LOCALE_SCORE = { 'en-au': 12, 'en-gb': 8, 'en-nz': 8, 'en-ie': 5, 'en-us': 4 };
  var LOCALE_NAME = { 'en-au': 'Australian', 'en-gb': 'British', 'en-nz': 'New Zealand', 'en-ie': 'Irish', 'en-us': 'American', 'en-za': 'South African', 'en-in': 'Indian', 'en-ca': 'Canadian', 'en-sg': 'Singapore', 'en-ph': 'Philippine' };
  function baseName(v) { return String((v && v.name) || '').split(/[\(\[]/)[0].replace(/^\s+|\s+$/g, '').toLowerCase(); }
  function langKey(v) { return String((v && v.lang) || '').replace('_', '-').toLowerCase(); }
  function isEnglish(v) { return /^en([-_]|$)/i.test(String((v && v.lang) || '')); }
  function voiceScore(v) {
    var name = String(v.name || ''), hay = (name + ' ' + (v.voiceURI || '')).toLowerCase(), n = baseName(v), sc = 0;
    if (/premium/.test(hay)) sc += 60;
    if (/enhanced/.test(hay)) sc += 45;
    if (/natural|neural|online/.test(name.toLowerCase())) sc += 50;
    if (/siri/.test(hay)) sc += 40;
    if (/google/.test(name.toLowerCase())) sc += 20;
    if (GOOD_VOICES.indexOf(n) >= 0) sc += 25;
    if (n === 'karen' || n === 'samantha') sc += 10;
    sc += LOCALE_SCORE[langKey(v)] || 0;
    if (/compact/.test(hay)) sc -= 10;
    return sc;
  }
  // Pure: English voices, best first. Falls back to every English voice if the filter would leave none.
  speech.rank = function (voices) {
    var all = Array.prototype.slice.call(voices || []).filter(isEnglish);
    var good = all.filter(function (v) { return BAD_VOICES.indexOf(baseName(v)) < 0; });
    var list = (good.length ? good : all).map(function (v) { return { v: v, s: voiceScore(v) }; });
    list.sort(function (a, b) {
      if (b.s !== a.s) return b.s - a.s;
      if (!!b.v.localService !== !!a.v.localService) return b.v.localService ? 1 : -1;
      return String(a.v.name).localeCompare(String(b.v.name));
    });
    return list.map(function (x) { return x.v; });
  };
  speech.label = function (v) {
    var base = String(v.name || '').split(/[\(\[]/)[0].replace(/^\s+|\s+$/g, '') || String(v.name || 'Voice');
    var lang = langKey(v);
    return base + ' · ' + (LOCALE_NAME[lang] || String(v.lang || ''));
  };
  speech.tag = function (v) {
    var h = (String(v.name || '') + ' ' + (v.voiceURI || '')).toLowerCase();
    return /premium/.test(h) ? 'Premium' : /enhanced/.test(h) ? 'Enhanced' : /natural|neural/.test(h) ? 'Natural' : '';
  };
  speech.supported = function () { try { return 'speechSynthesis' in window && !!window.speechSynthesis; } catch (e) { return false; } };

  /* iOS Safari loads voices asynchronously (a 'voiceschanged' event), so cache them as they arrive. */
  var voiceCache = [];
  function loadVoices() {
    try { var vs = window.speechSynthesis.getVoices(); if (vs && vs.length) voiceCache = Array.prototype.slice.call(vs); } catch (e) { /* ignore */ }
  }
  function onVoicesChanged() {
    loadVoices();
    speech.voiceSubs = speech.voiceSubs.filter(function (f) { return f.alive(); });
    speech.voiceSubs.forEach(function (f) { f.fn(); });
  }
  speech.voices = function () { loadVoices(); return speech.rank(voiceCache); };
  // The saved voice if it is still installed (by voiceURI, then by name), otherwise the best-ranked one.
  speech.current = function () {
    var ranked = speech.voices(), saved = SQ.store && SQ.store.state.voice;
    if (saved) {
      var eng = voiceCache.filter(isEnglish), i;
      for (i = 0; i < eng.length; i++) if (saved.uri && eng[i].voiceURI === saved.uri) return eng[i];
      for (i = 0; i < eng.length; i++) if (saved.name && eng[i].name === saved.name) return eng[i];
    }
    return ranked[0] || null;
  };
  speech.setVoice = function (v) { SQ.store.setVoice(v); };
  speech.setSpeed = function (s) { SQ.store.setSpeed(s); };
  speech.rate = function () { return speech.rates[SQ.store.state.speed === 'slow' ? 'slow' : 'normal']; };
  speech.sentences = function (text) {
    var parts = String(text).replace(/\s*\n+\s*/g, '\n').split('\n'), out = [];
    parts.forEach(function (p) {
      (p.match(/[^.!?…]+(?:[.!?…]+["'”’)]*|$)/g) || []).forEach(function (s) { s = s.replace(/^\s+|\s+$/g, ''); if (/[A-Za-z0-9]/.test(s)) out.push(s); });
    });
    return out.length ? out : [String(text)];
  };
  // Must be called straight from a tap/click handler: iOS only lets speech start inside a user gesture.
  // opts.voice speaks in a specific voice (used by the "Try it" buttons).
  speech.speak = function (text, owner, opts) {
    try {
      if (!speech.supported() || !text) return;
      if (SQ.maths && SQ.maths.say) text = SQ.maths.say(text); // numbers, money and signs become speech-friendly words
      var ss = window.speechSynthesis;
      // Only cancel when something is queued: cancel() straight before speak() can swallow the new utterance on iOS.
      if (ss.speaking || ss.pending) ss.cancel();
      var sid = ++speech.session;
      var v = (opts && opts.voice) || speech.current(), rate = speech.rate();
      var sentences = speech.sentences(text);
      var finish = function () { if (speech.session === sid && speech.speaking) { speech.queue = []; speech.speaking = false; speech.owner = null; notify(); } };
      var queue = sentences.map(function (t, i) {
        var u = new SpeechSynthesisUtterance(t);
        if (v) u.voice = v;
        u.lang = (v && v.lang) || 'en-AU';
        u.rate = rate; u.pitch = 1;
        if (i === sentences.length - 1) u.onend = finish;
        u.onerror = finish;
        return u;
      });
      speech.queue = queue; // keep references so Safari does not collect them
      speech.speaking = true; speech.owner = owner || null;
      notify();
      queue.forEach(function (u) { ss.speak(u); });
    } catch (e) { speech.queue = []; speech.speaking = false; }
  };
  speech.stop = function () {
    speech.session++;
    try { if (speech.supported()) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    var was = speech.speaking;
    speech.queue = []; speech.speaking = false; speech.owner = null;
    if (was) notify();
  };
  try {
    if (speech.supported()) {
      loadVoices();
      if (window.speechSynthesis.addEventListener) window.speechSynthesis.addEventListener('voiceschanged', onVoicesChanged);
      else window.speechSynthesis.onvoiceschanged = onVoicesChanged;
    }
  } catch (e) { /* warm up */ }
  document.addEventListener('visibilitychange', function () { if (document.hidden) speech.stop(); });

  /* ---------- sound effects ---------- */
  var ctx = null;
  function getCtx() {
    if (ctx) return ctx;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    } catch (e) { ctx = null; }
    return ctx;
  }
  // iOS only lets an AudioContext start (or come back from 'suspended'/'interrupted') inside a user gesture, so create and
  // resume it on every kind of touch/click/key event, and play one silent sample the first time to unlock output.
  var unlocked = false;
  function wake() {
    var c = getCtx();
    if (!c) return;
    try {
      if (c.state !== 'running' && typeof c.resume === 'function') { var p = c.resume(); if (p && p.catch) p.catch(function () { /* still locked */ }); }
      if (!unlocked) {
        unlocked = true;
        var src = c.createBufferSource();
        src.buffer = c.createBuffer(1, 1, 22050);
        src.connect(c.destination);
        src.start(0);
      }
    } catch (e) { /* ignore */ }
  }
  ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'click', 'keydown'].forEach(function (ev) { document.addEventListener(ev, wake, { passive: true, capture: true }); });

  /* ---------- touch hygiene (iPad and phone Safari) ---------- */
  // The page itself never scrolls or rubber-bands, and a dragged card or coin never scrolls anything. A touch moves a container only
  // if that container (the nearest ancestor that scrolls: a .sq-scroll panel, the home screen, the map, settings, the round body, the
  // result overlay) is genuinely taller than its box and has room to move in the swipe's direction. Otherwise the swipe is cancelled,
  // so a panel that has reached its end does not hand the swipe on to the page.
  var lastY = 0;
  function scrollableFor(t, dy) {
    for (var n = t; n && n.nodeType === 1 && n !== docEl && n !== document.body; n = n.parentElement) {
      var oy = getComputedStyle(n).overflowY;
      if (oy !== 'auto' && oy !== 'scroll') continue;
      var max = n.scrollHeight - n.clientHeight;
      if (max > 1 && ((dy < 0 && n.scrollTop < max - 1) || (dy > 0 && n.scrollTop > 0) || dy === 0)) return n;
    }
    return null;
  }
  document.addEventListener('touchstart', function (e) { if (e.touches[0]) lastY = e.touches[0].clientY; }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!e.cancelable) return;
    var t = e.target, y = e.touches[0] ? e.touches[0].clientY : lastY, dy = y - lastY;
    lastY = y;
    if (e.touches.length > 1 || !t || !t.closest || t.closest('.tr-card, .bd-item, .is-dragging, [data-draggable]')) { e.preventDefault(); return; }
    if (scrollableFor(t, dy)) return; // something under the finger can take this swipe
    e.preventDefault();
  }, { passive: false });
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (ev) { document.addEventListener(ev, function (e) { e.preventDefault(); }); });
  document.addEventListener('selectstart', function (e) { e.preventDefault(); });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  document.addEventListener('touchstart', function () { /* lets iOS apply :active styles */ }, { passive: true });

  // [startFreq, delay, duration, wave, gain, endFreq]
  var BLIPS = {
    tap: [[700, 0, 0.06, 'sine', 0.10]],
    right: [[523, 0, 0.10, 'triangle', 0.14], [659, 0.09, 0.10, 'triangle', 0.14], [784, 0.18, 0.20, 'triangle', 0.14]],
    wrong: [[230, 0, 0.26, 'sine', 0.13, 170]],
    drop: [[360, 0, 0.09, 'triangle', 0.14, 240]],
    win: [[523, 0, 0.12, 'triangle', 0.14], [659, 0.12, 0.12, 'triangle', 0.14], [784, 0.24, 0.12, 'triangle', 0.14], [1047, 0.36, 0.34, 'triangle', 0.15]]
  };
  SQ.audio = {
    play: function (name) {
      if (!state.sound) return;
      var seq = BLIPS[name];
      var c = getCtx();
      if (!seq || !c) return;
      try {
        if (c.state !== 'running') wake();
        var t0 = c.currentTime + 0.01;
        seq.forEach(function (n) {
          var o = c.createOscillator(), g = c.createGain();
          var s = t0 + n[1], e = s + n[2];
          o.type = n[3];
          o.frequency.setValueAtTime(n[0], s);
          if (n[5]) o.frequency.exponentialRampToValueAtTime(n[5], e);
          g.gain.setValueAtTime(0.0001, s);
          g.gain.linearRampToValueAtTime(n[4], s + 0.015);
          g.gain.exponentialRampToValueAtTime(0.0001, e);
          o.connect(g); g.connect(c.destination);
          o.start(s); o.stop(e + 0.02);
        });
      } catch (err) { /* fail silently */ }
    }
  };

  /* ---------- ui helpers ---------- */
  // One shared window resize listener re-syncs every scroller that is still on screen and forgets the ones that were removed
  // (a listener per scroller would be left behind each time a round is closed).
  var scrollers = [];
  window.addEventListener('resize', function () {
    scrollers = scrollers.filter(function (s) { return s.node.isConnected || !s.seen; });
    scrollers.forEach(function (s) { s.sync(); });
  });
  // Marks a node as an inner text scroller: momentum scrolling, and a soft fade (.has-more) while more is below.
  function scroller(node) {
    node.classList.add('sq-scroll');
    var rec = { node: node, seen: false, sync: sync };
    function sync() {
      if (node.isConnected) rec.seen = true;
      node.classList.toggle('has-more', node.scrollHeight - node.clientHeight > 2 && node.scrollTop + node.clientHeight < node.scrollHeight - 2);
    }
    node.addEventListener('scroll', sync, { passive: true });
    if (typeof ResizeObserver === 'function') {
      var ro = new ResizeObserver(sync);
      ro.observe(node);
      Array.prototype.forEach.call(node.children, function (c) { ro.observe(c); });
    }
    scrollers.push(rec);
    setTimeout(sync, 0);
    return node;
  }

  SQ.ui = {
    el: el,
    // 'regular' | 'phone' | 'short' | 'rotate' (the is-* class on <html>); window fires 'sq:sizeclass' (detail { from, to }) when it changes
    sizeClass: function () { return sizeClass; },
    shuffle: shuffle,
    scroller: scroller,
    // "📖 Story" style toggle for the round top bar. open() / close() / isOpen() keep it in step with the game's panel.
    storyToggle: function (label, onChange) {
      var btn = el('button', { class: 'btn btn-sun story-toggle', type: 'button', 'aria-pressed': 'false', dataset: { act: 'story-toggle' } }, [el('span', { class: 'st-ico', text: '📖', 'aria-hidden': 'true' }), el('span', { text: label })]);
      var isOpen = false;
      function set(v) { isOpen = !!v; btn.classList.toggle('is-on', isOpen); btn.setAttribute('aria-pressed', isOpen ? 'true' : 'false'); onChange(isOpen); }
      btn.addEventListener('click', function () { SQ.audio.play('tap'); set(!isOpen); });
      return { btn: btn, set: set, isOpen: function () { return isOpen; } };
    },
    // The story text in a panel that shares the screen: a head (label + read-it-to-me) and a scrolling body.
    storyPanel: function (label, getText, cls) {
      var body = scroller(el('div', 'sp-body', [el('p', { class: 'story-text sp-text', text: getText() })]));
      return el('section', { class: 'story-panel panel panel-soft ' + (cls || ''), 'aria-label': label }, [
        el('div', 'sp-head', [el('span', { class: 'label-muted', text: '📖 ' + label }), SQ.ui.readButton(getText)]),
        body
      ]);
    },
    readButton: function (getText) {
      var label = el('span', { text: 'Read it to me' });
      var btn = el('button', { class: 'btn btn-ghost read-btn', type: 'button' }, [el('span', { text: '🔊' }), label]);
      function sync() {
        var on = speech.speaking && speech.owner === btn;
        label.textContent = on ? 'Stop reading' : 'Read it to me';
        btn.firstChild.textContent = on ? '⏹' : '🔊';
      }
      speech.subs.push({ fn: sync, alive: function () { if (btn.isConnected) btn._seen = true; return btn.isConnected || !btn._seen; } });
      btn.addEventListener('click', function () {
        if (speech.speaking && speech.owner === btn) { speech.stop(); return; }
        var t = typeof getText === 'function' ? getText() : getText;
        speech.speak(t, btn);
      });
      return btn;
    }
  };
})();
