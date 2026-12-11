/* Number Quest maths helper: SQ.maths. Seeded random numbers, money formatting, speech-friendly text, answer options.
   Plain classic script, no DOM needed (the test loads it in a bare vm context with a stub window). */
(function () {
  'use strict';
  var SQ = window.SQ = window.SQ || {};

  /* ---------- seeded random ---------- */
  // mulberry32: small, fast, good enough for games. Same seed, same sequence, always.
  function rng(seed) {
    var a = (Number(seed) || 0) >>> 0;
    function next() {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    var r = {
      next: next,
      int: function (min, max) { min = Math.ceil(min); max = Math.floor(max); return min + Math.floor(next() * (max - min + 1)); },
      pick: function (arr) { return arr[Math.floor(next() * arr.length)]; },
      shuffle: function (arr) {
        var out = arr.slice();
        for (var i = out.length - 1; i > 0; i--) {
          var j = Math.floor(next() * (i + 1));
          var t = out[i]; out[i] = out[j]; out[j] = t;
        }
        return out;
      },
      chance: function (p) { return next() < p; }
    };
    return r;
  }

  // FNV-1a string hash (unsigned 32-bit). Used by the shell to mix a round id into the seed.
  function hash(str) {
    var h = 0x811C9DC5;
    str = String(str);
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  // The rng a round gets: same seed + same round id always gives the same sequence.
  function rngFor(seed, id) { return rng(((Number(seed) || 0) >>> 0) ^ hash(id)); }

  /* ---------- money ---------- */
  // 85 -> "85c", 375 -> "$3.75", 200 -> "$2"
  function money(cents) {
    cents = Math.round(Number(cents) || 0);
    if (cents < 100) return cents + 'c';
    var d = Math.floor(cents / 100), c = cents % 100;
    return '$' + d + (c ? '.' + (c < 10 ? '0' : '') + c : '');
  }

  /* ---------- speech-friendly text ---------- */
  var NUM_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  var DENOMS = { 2: ['half', 'halves'], 3: ['third', 'thirds'], 4: ['quarter', 'quarters'], 5: ['fifth', 'fifths'], 6: ['sixth', 'sixths'], 8: ['eighth', 'eighths'], 10: ['tenth', 'tenths'] };
  var BLANK = ''; // private marker for "a missing number" while the signs are rewritten
  var OPS = '+−–\\-×÷=<>';
  var re = {
    dollars: /\$(\d+)(?:\.(\d{1,2}))?/g,
    cents: /\b(\d+)c\b/g,
    mixed: /(\d+)\s+(\d+)\/(\d+)/g,
    frac: /(\d+)\/(\d+)/g,
    blankOp: new RegExp('([' + OPS + '])\\s*\\?', 'g'),
    opBlank: new RegExp('\\?(\\s*[' + OPS + '])', 'g'),
    startBlank: /^(\s*)\?(?=\s)/,
    minus: new RegExp('([\\d' + BLANK + '])\\s*[−–\\-]\\s*(?=[\\d' + BLANK + '])', 'g')
  };
  function numWord(n) { return n >= 0 && n <= 10 ? NUM_WORDS[n] : String(n); }
  function fracWords(n, d) {
    var w = DENOMS[d];
    if (!w) return null;
    return numWord(n) + ' ' + w[n === 1 ? 0 : 1];
  }
  function say(text) {
    var s = String(text === undefined || text === null ? '' : text);
    s = s.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' '); // emoji are art, not words
    // money
    s = s.replace(re.dollars, function (m, d, c) {
      var out = d + (d === '1' ? ' dollar' : ' dollars');
      if (c !== undefined) { var n = c.length === 1 ? parseInt(c, 10) * 10 : parseInt(c, 10); if (n) out += ' ' + n; }
      return out;
    });
    s = s.replace(re.cents, function (m, n) { return n + (n === '1' ? ' cent' : ' cents'); });
    s = s.replace(/\b(\d+)\s*mins?\b/g, function (m, n) { return n + (n === '1' ? ' minute' : ' minutes'); });
    // fractions (mixed numbers first: "1 1/2" -> "1 and one half")
    s = s.replace(re.mixed, function (m, w, n, d) { var f = fracWords(parseInt(n, 10), parseInt(d, 10)); return f ? w + ' and ' + f : m; });
    s = s.replace(re.frac, function (m, n, d) { var f = fracWords(parseInt(n, 10), parseInt(d, 10)); return f || m; });
    // a missing number: the box, or a "?" next to a sign (a "?" ending a question stays a "?")
    s = s.replace(/□/g, BLANK);
    s = s.replace(re.blankOp, '$1 ' + BLANK).replace(re.opBlank, BLANK + '$1').replace(re.startBlank, '$1' + BLANK);
    // signs
    s = s.replace(re.minus, '$1 take away ');
    s = s.replace(/[−–]\s*(?=[\d])/g, ' minus ').replace(/(^|\s)-(?=\d)/g, '$1 minus ');   // a sign on its own number: "hop −5"
    s = s.replace(/\+/g, ' plus ').replace(/×/g, ' times ').replace(/÷/g, ' divided by ').replace(/=/g, ' equals ')
      .replace(/</g, ' is less than ').replace(/>/g, ' is greater than ');
    s = s.replace(new RegExp(BLANK, 'g'), ' what number ');
    return s.replace(/[ \t]{2,}/g, ' ').replace(/ +([.,!?;:])/g, '$1').replace(/^\s+|\s+$/g, '');
  }

  /* ---------- answer options ---------- */
  // n distinct, non-negative values that include the answer, shuffled. Candidates first, then answer +-1, +-2, +-10 (and further out if needed).
  function options(answer, candidates, r, n) {
    n = n || 3;
    var seen = {}, out = [answer];
    seen[answer] = true;
    function ok(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && !seen[v]; }
    function take(list) { for (var i = 0; i < list.length && out.length < n; i++) if (ok(list[i])) { seen[list[i]] = true; out.push(list[i]); } }
    var pool = [];
    (candidates || []).forEach(function (v) { if (ok(v) && pool.indexOf(v) < 0) pool.push(v); });
    take(r.shuffle(pool));
    take([answer + 1, answer - 1, answer + 2, answer - 2, answer + 10, answer - 10]);
    for (var d = 3; out.length < n && d < 1000; d++) take([answer + d, answer - d]);
    return r.shuffle(out);
  }

  SQ.maths = { rng: rng, hash: hash, rngFor: rngFor, money: money, say: say, options: options };
})();
