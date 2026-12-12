/* Number Quest shell: home, island maps, round chrome, result overlay. */
(function () {
  'use strict';
  var SQ = window.SQ, el = SQ.ui.el, store = SQ.store;
  var root = document.getElementById('app');

  var GAMES = {
    detective: { name: 'Number Detective', emoji: '🔍', skill: 'Word problems' },
    pages: { name: 'Treasure Trail', emoji: '🗺️', skill: 'Number facts' },
    whoops: { name: 'Whoops! Robot', emoji: '🤖', skill: 'Checking' },
    train: { name: 'Number Train', emoji: '🚂', skill: 'Ordering and patterns' },
    build: { name: 'Build It!', emoji: '🧱', skill: 'Money, sharing, fractions' }
  };

  var ISLANDS = [
    {
      name: 'Tally Bay', emoji: '🏡', theme: 'bay', sticker: '🌻', stickerName: 'Sunflower',
      order: ['detective', 'pages', 'whoops', 'train', 'build'],
      decor: [['☁️', 16, 9, 64, 1], ['☁️', 62, 6, 52, 1], ['🌳', 7, 20, 84], ['🌻', 45, 49, 40], ['🐝', 36, 20, 36, 1], ['🦋', 78, 47, 36, 1], ['🌷', 30, 91, 40], ['🌳', 93, 64, 84], ['🌼', 70, 92, 36]]
    },
    {
      name: 'Coin Cove', emoji: '🏴‍☠️', theme: 'cove', sticker: '🦜', stickerName: 'Parrot',
      order: ['detective', 'pages', 'whoops', 'train', 'build'],
      decor: [['☀️', 88, 8, 70], ['⛵', 20, 15, 60, 1], ['🌊', 8, 51, 44, 1], ['🐚', 30, 92, 40], ['🦀', 60, 90, 40, 1], ['🌴', 93, 64, 84], ['🐠', 55, 59, 36, 1], ['🌊', 78, 92, 44, 1]]
    },
    {
      name: 'Countdown Rock', emoji: '🚀', theme: 'rock', sticker: '🛸', stickerName: 'Flying saucer',
      order: ['detective', 'pages', 'whoops', 'train', 'build'],
      decor: [['✨', 12, 14, 36, 1], ['🪐', 24, 14, 70, 1], ['⭐', 52, 8, 34, 1], ['✨', 42, 50, 30], ['🌙', 6, 50, 56], ['👽', 94, 80, 54, 1], ['⭐', 68, 91, 32], ['✨', 30, 92, 30]]
    }
  ];
  var TRAIL = [[11, 68], [27, 34], [44, 66], [61, 32], [77, 64]];
  var CHEST = [91, 34];
  // Phone map: a vertical zigzag, six rows (five stones, then the chest) from top to bottom, alternating left and right.
  var PHONE_TRAIL = [[17, 8.33], [83, 25], [17, 41.67], [83, 58.33], [17, 75], [83, 91.67]];

  var SEED = (function () { var v = new URLSearchParams(location.search).get('seed'); var n = v === null || v === '' ? NaN : parseInt(v, 10); return isNaN(n) ? null : n >>> 0; })();
  function randomSeed() { return Math.floor(Math.random() * 4294967296) >>> 0; }
  var active = null; // current round: { cleanup }
  var TOTAL_STONES = 5;

  function tap() { SQ.audio.play('tap'); }
  // "Number Train: Backyard Express", but "Build It! Pirate Market" (a name ending in ! or ? takes a space, not a colon)
  function roundTitle(name, title) { return name + (/[!?]$/.test(name) ? ' ' : ': ') + title; }
  // The top-bar title as spans: the game name, then the separator and the round's subtitle (a phone shows only the game name).
  function fillTitle(h, name, title) {
    h.textContent = '';
    h.appendChild(el('span', { class: 'rt-game', text: name }));
    h.appendChild(el('span', { class: 'rt-sub', text: (/[!?]$/.test(name) ? ' ' : ': ') + title }));
  }

  /* ---------- progress helpers ---------- */
  function stoneType(i, k) { return ISLANDS[i].order[k]; }
  var PLACEHOLDERS = new URLSearchParams(location.search).get('placeholders') === '1'; // debug: ignore registered games
  function stoneRound(i, k) { return PLACEHOLDERS ? undefined : (SQ.rounds[stoneType(i, k)] || [])[i]; }
  function stoneId(i, k) { var r = stoneRound(i, k); return r && r.id ? r.id : 'placeholder-' + stoneType(i, k) + '-' + i; }
  function stoneStars(i, k) { return store.stars(stoneId(i, k)); }
  function islandStars(i) { var n = 0; for (var k = 0; k < TOTAL_STONES; k++) n += stoneStars(i, k); return n; }
  function allDone(i) { for (var k = 0; k < TOTAL_STONES; k++) if (!stoneStars(i, k)) return false; return true; }
  function islandUnlocked(i) { return SQ.unlockAll || i === 0 || store.chestOpen(i - 1); }
  function stoneAvailable(i, k) { if (SQ.unlockAll) return true; for (var j = 0; j < k; j++) if (!stoneStars(i, j)) return false; return true; }
  function totalStars() { var n = 0; for (var i = 0; i < ISLANDS.length; i++) n += islandStars(i); return n; }

  /* ---------- shared bits ---------- */
  function leave() {
    SQ.speech.stop();
    if (active) {
      var a = active; active = null;
      if (typeof a.cleanup === 'function') { try { a.cleanup(); } catch (e) { console.error(e); } }
    }
  }
  function go(screen) {
    leave();
    root.innerHTML = '';
    root.appendChild(screen);
  }
  function clearNudge(host) {
    var old = host.querySelector(':scope > .nudge');
    if (old) old.remove();
    clearTimeout(host._nudgeTimer);
    host.classList.remove('is-nudging');
  }
  function showNudge(host, text) {
    var old = host.querySelector(':scope > .nudge');
    if (old) old.remove();
    var n = el('div', { class: 'nudge', role: 'status' }, [
      el('div', { class: 'nudge-pip', text: '🦊' }),
      el('div', { class: 'nudge-bubble', text: text })
    ]);
    if (host.classList.contains('round-top')) {
      // Fit between the close button and the progress chip so neither is covered.
      var kids = host.children, closeBtn = kids[0], after = kids[2]; // [close, title, story toggle?, progress chip]
      host.style.setProperty('--nl', (closeBtn.offsetLeft + closeBtn.offsetWidth + 12) + 'px');
      host.style.setProperty('--nr', (!after || after.hidden ? 12 : host.clientWidth - after.offsetLeft + 12) + 'px');
    }
    host.appendChild(n);
    // On round screens the title fades out while the bubble sits over it, then back in.
    host.classList.add('is-nudging');
    clearTimeout(host._nudgeTimer);
    function dismiss() { clearTimeout(host._nudgeTimer); if (n.parentNode) n.remove(); host.classList.remove('is-nudging'); }
    host._nudgeTimer = setTimeout(dismiss, 3600);
    // On a phone the bubble is a full-width strip under the top bar and can be tapped away (it is not tappable on other sizes).
    n.addEventListener('click', dismiss);
  }
  function wobble(node) {
    node.classList.remove('anim-shake');
    void node.offsetWidth;
    node.classList.add('anim-shake');
    setTimeout(function () { node.classList.remove('anim-shake'); }, 450);
  }
  var COLOURS = ['#FF6B6B', '#FFD23F', '#2EC4B6', '#3DBE7B', '#FFB86B', '#6C4FC0', '#4DA3FF'];
  function confetti(host, n) {
    var layer = el('div', 'confetti-layer');
    for (var c = 0; c < (n || 48); c++) {
      layer.appendChild(el('span', {
        class: 'confetti',
        style: {
          left: Math.random() * 100 + '%',
          background: COLOURS[c % COLOURS.length],
          animationDuration: (2.2 + Math.random() * 2) + 's',
          animationDelay: (Math.random() * 1.2) + 's',
          '--spin': (360 + Math.random() * 720) + 'deg',
          width: (8 + Math.random() * 8) + 'px'
        }
      }));
    }
    host.appendChild(layer);
  }
  function homeButton(label, fn) {
    return el('button', { class: 'round-btn', type: 'button', 'aria-label': label, text: '🏠', onClick: function () { tap(); fn(); } });
  }

  /* ---------- home ---------- */
  function showHome() {
    var screen = el('div', 'screen home');
    var cards = ISLANDS.map(function (isl, i) {
      var locked = !islandUnlocked(i);
      var st = islandStars(i);
      var card = el('button', {
        class: 'island-card panel theme-' + isl.theme + (locked ? ' is-locked' : ''),
        type: 'button', dataset: { island: i, locked: locked ? '1' : '0' },
        'aria-label': isl.name + (locked ? ' (locked)' : '')
      }, [
        el('div', 'ic-art', [isl.emoji]),
        locked ? el('div', { class: 'ic-lock', text: '🔒' }) : (store.chestOpen(i) ? el('div', { class: 'ic-sticker', text: isl.sticker }) : null),
        el('div', { class: 'ic-name', text: isl.name }),
        el('div', { class: 'ic-stars', text: locked ? 'Open the chest on ' + ISLANDS[i - 1].name + ' first' : '⭐ ' + st + ' / 15' }),
        locked ? null : el('div', 'ic-bar', [el('i', { style: { width: (st / 15 * 100) + '%' } })])
      ]);
      card.addEventListener('click', function () {
        if (locked) {
          SQ.audio.play('wrong'); wobble(card);
          showNudge(root, 'Open the treasure chest on ' + ISLANDS[i - 1].name + ' to unlock this island!');
          return;
        }
        tap(); showMap(i);
      });
      return card;
    });
    screen.appendChild(el('div', 'home-top', [
      el('span', { class: 'chip home-total', text: '⭐ ' + totalStars() + ' / 45' }),
      el('button', { class: 'round-btn', type: 'button', 'aria-label': 'Settings', text: '⚙️', onClick: function () { tap(); showSettings(screen); } })
    ]));
    screen.appendChild(el('div', 'home-title-row', [
      el('div', { class: 'home-pip anim-bounce', text: '🦊' }),
      el('div', null, [el('h1', { class: 'home-title', text: 'Number Quest' }), el('p', { class: 'home-sub', text: 'Pip and you: solve, count and find the treasure!' })])
    ]));
    screen.appendChild(el('div', 'island-row', cards));
    go(screen);
  }

  function showSettings(host) {
    var card = el('div', 'overlay-card panel');
    var overlay = el('div', 'overlay', [card]);
    function close() { overlay.remove(); }
    function main() {
      card.innerHTML = '';
      card.className = 'overlay-card panel settings-card';
      var soundBtn = el('button', { class: 'btn btn-sun', type: 'button', dataset: { act: 'sound' } });
      function paint() { soundBtn.textContent = store.state.sound ? '🔊 Sound: on' : '🔇 Sound: off'; }
      paint();
      soundBtn.addEventListener('click', function () { store.setSound(!store.state.sound); paint(); tap(); });

      /* Reading voice: top 6 ranked voices, the current one ticked, each with a "Try it" button. */
      var voiceBox = el('div', 'voice-list');
      function paintVoices() {
        voiceBox.innerHTML = '';
        if (!SQ.speech.supported()) { voiceBox.appendChild(el('p', { class: 'voice-none', text: "This device can't read aloud" })); return; }
        var list = SQ.speech.voices().slice(0, 6), cur = SQ.speech.current();
        if (!list.length) { voiceBox.appendChild(el('p', { class: 'voice-none', text: 'Looking for voices…' })); return; }
        list.forEach(function (v, i) {
          var tag = SQ.speech.tag(v), on = !!cur && cur.voiceURI === v.voiceURI && cur.name === v.name;
          var pick = el('button', { class: 'voice-pick' + (on ? ' is-on' : ''), type: 'button', 'aria-pressed': on ? 'true' : 'false', dataset: { voice: i } }, [
            el('span', { class: 'voice-tick', text: on ? '✓' : '' }),
            el('span', { class: 'voice-name', text: SQ.speech.label(v) }),
            tag ? el('span', { class: 'voice-tag', text: tag }) : null
          ]);
          pick.addEventListener('click', function () { tap(); SQ.speech.setVoice(v); paintVoices(); });
          var tryBtn = el('button', { class: 'btn btn-ghost voice-try', type: 'button', dataset: { try: i }, text: '▶ Try it' });
          tryBtn.addEventListener('click', function () { SQ.speech.speak("Hi! I'm your reading helper. Shall we do some maths?", tryBtn, { voice: v }); });
          voiceBox.appendChild(el('div', 'voice-row', [pick, tryBtn]));
        });
      }
      paintVoices();
      SQ.speech.voiceSubs.push({ fn: function () { if (voiceBox.isConnected) paintVoices(); }, alive: function () { return voiceBox.isConnected; } });

      var speedBox = el('div', 'speed-row');
      function paintSpeed() {
        speedBox.innerHTML = '';
        [['normal', 'Normal'], ['slow', 'Slower']].forEach(function (o) {
          var on = store.state.speed === o[0];
          var b = el('button', { class: 'btn speed-btn' + (on ? ' is-on' : ''), type: 'button', 'aria-pressed': on ? 'true' : 'false', dataset: { speed: o[0] }, text: (on ? '✓ ' : '') + o[1] });
          b.addEventListener('click', function () { tap(); SQ.speech.setSpeed(o[0]); paintSpeed(); });
          speedBox.appendChild(b);
        });
      }
      paintSpeed();

      card.appendChild(el('h2', { text: 'Settings' }));
      card.appendChild(SQ.ui.scroller(el('div', 'settings-scroll', [
        el('div', 'settings-row', [
          soundBtn,
          el('button', { class: 'btn btn-ghost', type: 'button', dataset: { act: 'reset' }, text: '↺ Start again', onClick: function () { tap(); gate(); } })
        ]),
        el('h3', { class: 'settings-h', text: 'Reading voice' }),
        voiceBox,
        el('h3', { class: 'settings-h', text: 'Reading speed' }),
        speedBox,
        el('p', { class: 'settings-help', text: 'Want a more natural voice? On the iPad go to Settings > Accessibility > Spoken Content > Voices > English, download an Enhanced voice, then choose it here.' })
      ])));
      card.appendChild(el('button', { class: 'btn btn-primary settings-done', type: 'button', dataset: { act: 'close' }, text: 'Done', onClick: function () { tap(); SQ.speech.stop(); close(); } }));
    }
    function gate() {
      var a = 6 + Math.floor(Math.random() * 4), b = 5 + Math.floor(Math.random() * 5), ans = a + b;
      var opts = SQ.ui.shuffle([ans, ans + 1, ans - 1, ans + 10]);
      card.innerHTML = '';
      card.className = 'overlay-card panel';
      card.appendChild(el('h2', { text: 'Grown-ups only' }));
      card.appendChild(el('p', { text: 'Starting again clears every star and sticker. What is ' + a + ' + ' + b + '?', dataset: { gate: '1' } }));
      var grid = el('div', 'gate-options', opts.map(function (o) {
        var btn = el('button', { class: 'btn', type: 'button', text: String(o), dataset: { ok: o === ans ? '1' : '0' } });
        btn.addEventListener('click', function () {
          if (o === ans) {
            store.reset(); SQ.audio.play('right'); close(); showHome();
          } else { SQ.audio.play('wrong'); wobble(btn); }
        });
        return btn;
      }));
      card.appendChild(grid);
      card.appendChild(el('button', { class: 'btn btn-ghost', type: 'button', text: 'Keep my stars', onClick: function () { tap(); main(); } }));
    }
    main();
    (root || host).appendChild(overlay);   // on #app, not the screen: a screen that scrolls must not carry its overlay away
  }

  /* ---------- island map ---------- */
  function trailPath(P) {
    var d = 'M' + P[0][0] + ' ' + P[0][1];
    for (var i = 0; i < P.length - 1; i++) {
      var p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
      d += ' C' + (p1[0] + (p2[0] - p0[0]) / 6) + ' ' + (p1[1] + (p2[1] - p0[1]) / 6) + ' ' +
        (p2[0] - (p3[0] - p1[0]) / 6) + ' ' + (p2[1] - (p3[1] - p1[1]) / 6) + ' ' + p2[0] + ' ' + p2[1];
    }
    return d;
  }
  function chestSvg(open) {
    var s = 'stroke="#1F2A44" stroke-width="5" stroke-linejoin="round"';
    var body = '<rect x="10" y="40" width="80" height="44" rx="8" fill="#B5651D" ' + s + '/>' +
      '<path d="M10 58 H90" stroke="#1F2A44" stroke-width="3" opacity=".35"/>' +
      '<rect x="42" y="40" width="16" height="44" fill="#FFD23F" ' + s + '/>';
    var lock = '<rect x="43" y="52" width="14" height="14" rx="3" fill="#fff" ' + s + '/>';
    if (open) {
      return '<svg viewBox="0 0 100 90" aria-hidden="true"><g transform="rotate(-24 12 40)"><path d="M10 40 Q10 8 50 8 Q90 8 90 40 Z" fill="#D98324" ' + s + '/><rect x="42" y="9" width="16" height="31" fill="#FFD23F" ' + s + '/></g>' +
        '<ellipse cx="50" cy="40" rx="38" ry="8" fill="#FFD23F" ' + s + '/>' + body.replace('y="40"', 'y="42"') + lock + '</svg>';
    }
    return '<svg viewBox="0 0 100 90" aria-hidden="true">' + body +
      '<path d="M10 42 Q10 10 50 10 Q90 10 90 42 Z" fill="#D98324" ' + s + '/><rect x="42" y="10" width="16" height="32" fill="#FFD23F" ' + s + '/>' + lock + '</svg>';
  }

  function showMap(i) {
    var isl = ISLANDS[i];
    var screen = el('div', 'screen map-screen theme-' + isl.theme);
    var stage = el('div', 'map-stage');
    isl.decor.forEach(function (d) {
      stage.appendChild(el('div', { class: 'decor' + (d[4] ? ' float' : ''), style: { left: d[1] + '%', top: d[2] + '%', fontSize: d[3] + 'px', animationDelay: (d[1] % 7) / 3 + 's' }, text: d[0] }));
    });
    var pts = TRAIL.concat([CHEST]);
    function trailSvg(cls, path) { return el('div', { html: '<svg class="trail ' + cls + '" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="trail-under" vector-effect="non-scaling-stroke" d="' + path + '"/><path class="trail-dash" vector-effect="non-scaling-stroke" d="' + path + '"/></svg>' }).firstChild; }
    stage.appendChild(trailSvg('trail-reg', trailPath(pts)));
    stage.appendChild(trailSvg('trail-phone', trailPath(PHONE_TRAIL)));

    var nextK = -1;
    for (var k = 0; k < TOTAL_STONES; k++) if (!stoneStars(i, k)) { nextK = k; break; }

    TRAIL.forEach(function (p, k) {
      var type = stoneType(i, k), g = GAMES[type], st = stoneStars(i, k);
      var avail = stoneAvailable(i, k);
      var state = st ? 'is-done' : (k === nextK && avail ? 'is-next' : (avail ? 'is-open' : 'is-locked'));
      var btn = el('button', {
        class: 'stone ' + state + (state === 'is-next' ? ' anim-bounce' : ''), type: 'button',
        dataset: { stone: k, type: type, state: state.slice(3) },
        'aria-label': g.name + ', ' + g.skill + (st ? ', ' + st + ' stars' : '')
      }, [
        el('span', { class: 'stone-num', text: String(k + 1) }),
        el('span', { class: 'stone-emoji', text: g.emoji }),
        st ? el('span', { class: 'stone-stars', text: '⭐'.repeat(st) }) : null,
        state === 'is-locked' ? el('span', { class: 'stone-lock', text: '🔒' }) : null,
        state === 'is-next' ? el('span', { class: 'stone-pip', text: '🦊' }) : null
      ]);
      var wrap = el('div', { class: 'stone-wrap' + (k === 0 ? ' is-first' : '') + (k % 2 ? ' is-r' : ''), style: { '--x': p[0] + '%', '--y': p[1] + '%', '--px': PHONE_TRAIL[k][0] + '%', '--py': PHONE_TRAIL[k][1] + '%' } }, [btn, el('div', { class: 'stone-label has-skill' }, [el('span', { text: g.name }), el('span', { class: 'stone-skill', text: g.skill })])]);
      btn.addEventListener('click', function () {
        if (state === 'is-locked') {
          SQ.audio.play('wrong'); wobble(wrap);
          showNudge(root, 'Finish the stone before this one first!');
          return;
        }
        tap(); openRound(i, k);
      });
      stage.appendChild(wrap);
    });

    var done = allDone(i), opened = store.chestOpen(i);
    var chest = el('button', {
      class: 'chest ' + (done ? (opened ? 'is-open' : 'is-ready anim-bounce') : 'is-locked'), type: 'button',
      'aria-label': 'Treasure chest', html: chestSvg(done && opened)
    });
    if (opened) chest.appendChild(el('span', { class: 'chest-sticker', text: isl.sticker }));
    chest.addEventListener('click', function () {
      if (!done) {
        SQ.audio.play('wrong'); wobble(chest);
        showNudge(root, 'Finish all five stones to open the treasure chest!');
        return;
      }
      chestCelebrate(i, screen);
    });
    stage.appendChild(el('div', { class: 'stone-wrap chest-wrap is-r', style: { '--x': CHEST[0] + '%', '--y': CHEST[1] + '%', '--px': PHONE_TRAIL[5][0] + '%', '--py': PHONE_TRAIL[5][1] + '%' } }, [chest, el('div', { class: 'stone-label', text: 'Treasure!' })]));

    screen.appendChild(el('div', 'map-head', [
      homeButton('Back to home', showHome),
      el('div', 'map-title', [el('div', 'panel', [el('span', { text: isl.emoji }), el('span', { text: isl.name })])]),
      el('span', { class: 'chip', text: '⭐ ' + islandStars(i) + ' / 15' })
    ]));
    screen.appendChild(stage);
    go(screen);
    placePhoneDecor();
  }

  // Phone, short and 600-wide portrait maps: the stones and labels leave little room, so the scenery goes only where there is some. Each decoration takes the first
  // free spot on a coarse scan of the stage (clear of every stone, label, badge, the fox and the header) or is left out.
  function placePhoneDecor() {
    var stage = root.querySelector('.map-stage'), cls = SQ.ui.sizeClass();
    var narrow = !!window.matchMedia && window.matchMedia('(orientation: portrait) and (max-width: 700px)').matches;   // 600-wide tablets too
    if (!stage || (cls !== 'phone' && cls !== 'short' && !narrow)) return;
    var sr = stage.getBoundingClientRect();
    var solid = Array.prototype.map.call(stage.querySelectorAll('.stone, .stone-num, .stone-stars, .stone-label, .chest, .chest-sticker, .stone-pip'), function (n) { return n.getBoundingClientRect(); });
    var head = root.querySelector('.map-head');
    if (head) solid.push(head.getBoundingClientRect());
    var decs = Array.prototype.slice.call(stage.querySelectorAll('.decor')), taken = [], M = 10, STEP = 20;
    function hit(a, b) { return a.left < b.right + M && a.right > b.left - M && a.top < b.bottom + M && a.bottom > b.top - M; }
    decs.forEach(function (d, n) {
      d.classList.remove('d-off');
      var r0 = d.getBoundingClientRect(), w = r0.width || 40, h = r0.height || 40, found = false;
      var cols = Math.max(1, Math.floor((sr.width - w) / STEP) + 1), rows = Math.max(1, Math.floor((sr.height - h) / STEP) + 1);
      for (var t = 0; t < cols * rows && !found; t++) {
        var idx = (t * 37 + n * 101) % (cols * rows); // a scattered but repeatable scan order
        var cx = sr.left + w / 2 + (idx % cols) * STEP, cy = sr.top + h / 2 + Math.floor(idx / cols) * STEP;
        var box = { left: cx - w / 2, right: cx + w / 2, top: cy - h / 2, bottom: cy + h / 2 };
        if (box.right > sr.right || box.bottom > sr.bottom) continue;
        if (solid.some(function (r) { return hit(box, r); }) || taken.some(function (r) { return hit(box, r); })) continue;
        d.style.setProperty('--dl', (cx - sr.left) + 'px'); d.style.setProperty('--dt', (cy - sr.top) + 'px');
        taken.push(box); found = true;
      }
      d.classList.toggle('d-off', !found);
    });
  }
  window.addEventListener('resize', placePhoneDecor);
  window.addEventListener('sq:sizeclass', placePhoneDecor);

  function chestCelebrate(i, screen) {
    var isl = ISLANDS[i];
    var first = !store.chestOpen(i);
    store.openChest(i);
    SQ.audio.play('win');
    var last = i >= ISLANDS.length - 1;
    var overlay;
    function close() { overlay.remove(); }
    var buttons = [];
    if (!last) buttons.push(el('button', { class: 'btn btn-primary', type: 'button', text: 'Next island ➜', dataset: { act: 'next-island' }, onClick: function () { tap(); showMap(i + 1); } }));
    else buttons.push(el('button', { class: 'btn btn-primary', type: 'button', text: 'Back home', dataset: { act: 'home' }, onClick: function () { tap(); showHome(); } }));
    buttons.push(el('button', { class: 'btn btn-ghost', type: 'button', text: 'Back to map', dataset: { act: 'back' }, onClick: function () { tap(); showMap(i); } }));
    overlay = el('div', { class: 'overlay', dataset: { overlay: 'chest' } }, [
      el('div', 'overlay-card panel anim-pop', [
        el('div', { class: 'big-sticker anim-bounce', text: isl.sticker }),
        el('h2', { text: first ? 'You found the ' + isl.stickerName + ' sticker!' : 'Your ' + isl.stickerName + ' sticker!' }),
        el('p', { text: last ? 'You have explored every island. Amazing maths, explorer!' : (first ? 'A new island is open. Where to next?' : 'What a lovely collection.') }),
        el('div', 'overlay-btns', buttons)
      ])
    ]);
    confetti(overlay, 60);
    root.appendChild(overlay);
  }

  /* ---------- round ---------- */
  var LINES = {
    3: ['Perfect! Not one slip!', 'Brilliant! Three shiny stars!'],
    2: ['Great job, explorer!', 'Nice one! Almost perfect!'],
    1: ['You did it! Every try makes you stronger.', 'Well done for sticking with it!']
  };

  function placeholderGame(mountRoot, api) {
    mountRoot.appendChild(el('div', 'placeholder panel', [
      el('div', { class: 'ph-emoji', text: '🚧' }),
      el('h2', { text: 'This stone is still being built' }),
      el('p', { text: 'Pip is hammering away. Tap to hop across for now!' }),
      el('button', { class: 'btn btn-primary', type: 'button', dataset: { act: 'placeholder-done' }, text: 'Hop across ➜', onClick: function () { api.complete({ mistakes: 0 }); } })
    ]));
  }

  function openRound(i, k) {
    var type = stoneType(i, k), g = GAMES[type];
    var def = stoneRound(i, k); // the registered round: a plain data object, or { id, title, make(rng) } for a generated round
    var round = def;
    var id = stoneId(i, k);
    var game = SQ.games[type];
    var finished = false;

    var title = el('h1', { class: 'round-title', title: g.skill, dataset: { skill: g.skill } });
    fillTitle(title, g.name, def && def.title ? def.title : ISLANDS[i].name);
    var chipText = el('span', { class: 'chip-text' });
    var pips = el('span', 'pips');
    var chip = el('div', { class: 'chip round-progress', hidden: true }, [chipText, pips]);
    var body = el('div', { class: 'round-body', dataset: { type: type } });
    var top;
    var screen = el('div', { class: 'screen round-screen', dataset: { type: type, island: i, stone: k } }, [
      top = el('div', 'round-top', [
        el('button', { class: 'round-btn', type: 'button', 'aria-label': 'Back to map', dataset: { act: 'close' }, text: '✕', onClick: function () { tap(); showMap(i); } }),
        title, chip
      ]),
      body
    ]);

    var api = {
      complete: function (res) {
        if (finished) return;
        finished = true;
        SQ.speech.stop();
        var m = Math.max(0, Math.floor((res && res.mistakes) || 0));
        var stars = m === 0 ? 3 : (m <= 2 ? 2 : 1);
        store.bestStars(id, stars);
        showResult(i, k, stars, screen);
      },
      setProgress: function (done, total, label) {
        chip.hidden = false;
        chipText.textContent = '';
        chipText.appendChild(el('span', { class: 'pc-n', text: done + ' of ' + total }));   // a phone shows only this part
        if (label) chipText.appendChild(el('span', { class: 'pc-l', text: ' ' + label }));
        pips.innerHTML = '';
        for (var n = 0; n < total; n++) pips.appendChild(el('span', 'pip' + (n < done ? ' is-full' : '')));
      },
      speak: function (text) { SQ.speech.speak(text); },
      stopSpeaking: function () { SQ.speech.stop(); },
      sfx: function (name) { SQ.audio.play(name); },
      // opts.inline: the game shows this same text on screen itself; on a phone the bubble would only cover the question, so it is skipped there
      // (the caller still plays its own sound and counts its own mistake). Regular and short layouts always show the bubble.
      nudge: function (text, opts) {
        if (opts && opts.inline && SQ.ui.sizeClass() === 'phone') { clearNudge(top); return; }   // an older bubble would be stale too
        showNudge(top, text);
      },
      // Pins a control (the "📖 Story" toggle) in the round top bar, just before the progress chip. Returns a remover.
      topAction: function (node) { top.insertBefore(node, chip); return function () { if (node.parentNode) node.remove(); }; }
    };

    go(screen);
    active = { cleanup: null };
    var mine = active;
    var usable = !PLACEHOLDERS && game && typeof game.mount === 'function' && def;
    SQ.debug.round = null;
    SQ.debug.seed = SEED !== null ? SEED : randomSeed(); // a fresh seed on every mount unless ?seed= pins it
    try {
      if (usable) {
        round = def;
        if (typeof def.make === 'function') {
          round = def.make(SQ.maths.rngFor(SQ.debug.seed, def.id));
          if (round && round.id === undefined) round.id = def.id;
          if (round && round.title === undefined) round.title = def.title;
          if (round && round.title) fillTitle(title, g.name, round.title);
        }
        SQ.debug.round = round;
      }
      mine.cleanup = usable ? game.mount(body, round, api) : placeholderGame(body, api);
    } catch (e) {
      console.error('Number Quest: game failed to mount', e);
      body.innerHTML = '';
      placeholderGame(body, api);
    }
    if (typeof mine.cleanup !== 'function') mine.cleanup = null;
  }

  function showResult(i, k, stars, screen) {
    SQ.audio.play('win');
    var starRow = el('div', 'big-stars');
    for (var n = 0; n < 3; n++) {
      var s = el('span', { class: n < stars ? 'anim-pop' : 'is-empty', text: '⭐', style: n < stars ? { animationDelay: (0.35 + n * 0.45) + 's' } : {} });
      starRow.appendChild(s);
    }
    var lines = LINES[stars];
    var lastStone = k >= TOTAL_STONES - 1;
    var chestDone = store.chestOpen(i);
    var nextLabel = !lastStone ? 'Next stone ➜' : (chestDone ? 'Back to map' : 'To the treasure! 🎁');
    var overlay = el('div', { class: 'overlay', dataset: { overlay: 'result' } }, [
      el('div', 'overlay-card panel anim-pop', [
        el('h2', { text: lines[Math.floor(Math.random() * lines.length)] }),
        starRow,
        el('p', { text: stars + (stars === 1 ? ' star' : ' stars') + ' earned' }),
        el('div', 'overlay-btns', [
          el('button', { class: 'btn btn-primary', type: 'button', dataset: { act: 'next-stone' }, text: nextLabel, onClick: function () { tap(); if (lastStone) showMap(i); else openRound(i, k + 1); } }),
          el('button', { class: 'btn btn-ghost', type: 'button', dataset: { act: 'back-map' }, text: 'Back to map', onClick: function () { tap(); showMap(i); } })
        ])
      ])
    ]);
    confetti(overlay, 50);
    root.appendChild(overlay);
    for (var j = 0; j < stars; j++) (function (d) { setTimeout(function () { SQ.audio.play('tap'); }, d); })(350 + j * 450);
  }

  /* ---------- debug + boot ---------- */
  SQ.debug.start = function (type, index) {
    index = parseInt(index, 10) || 0;
    var i = ISLANDS[index] ? index : 0;
    var k = ISLANDS[i].order.indexOf(type);
    openRound(i, k < 0 ? 0 : k);
  };
  // debug helpers for the tests: jump straight to the result overlay or the chest celebration
  SQ.debug.result = function (i, k, stars) { openRound(i, k); showResult(i, k, stars || 3, root.querySelector('.round-screen')); };
  SQ.debug.chest = function (i) { showMap(i); chestCelebrate(i, root.querySelector('.screen')); };
  // test hook: change the fixed seed without reloading (null goes back to a fresh random seed per mount)
  SQ.debug.setSeed = function (n) { SEED = n === null || n === undefined ? null : n >>> 0; };
  SQ.shell = { home: showHome, map: showMap, round: openRound };

  var play = new URLSearchParams(location.search).get('play');
  if (play) {
    var bits = play.split(':');
    SQ.debug.start(bits[0], bits[1]);
  } else {
    showHome();
  }
})();
