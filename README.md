# Number Quest

A maths game for 8 to 9 year olds (Year 3), made for the iPad. Pip the fox travels across three islands solving number puzzles. It is the maths sibling of [Story Quest](https://github.com/brendonlow/story-quest), a reading game, and shares its shell: home screen, island maps, round chrome, stars, progress and read-aloud settings.

**Play it: https://brendonlow.github.io/number-quest/**

On an iPad, open the link in Safari, then Share > Add to Home Screen to play it full screen. Works best in landscape. Progress is saved on the device.

![Home screen](docs/home.jpg)

## How it plays

Three islands: **Tally Bay** (warm-up), **Coin Cove** (Year 3 core) and **Countdown Rock** (stretch). Each island has five stepping stones and a treasure chest. Every stone is a short round of one mini-game. Opening an island's chest unlocks the next island. There are 15 rounds and 45 stars to collect.

There are no timers and no fails. A miss gets a friendly nudge and a hint. Maths rounds are generated, so every play has fresh numbers.

Stones appear in this order on every island:

| Stone | Mini-game | Skill | What you do |
| --- | --- | --- | --- |
| 1 | `detective` Number Detective 🔍 | Word problems | Read a word problem, tap the sentences with the facts you need, then pick the sum that solves it. |
| 2 | `pages` Treasure Trail 🗺️ | Number facts | One question per step, each with a picture model. |
| 3 | `whoops` Whoops! Robot 🤖 | Checking | Find and fix three mistakes in the robot's working. |
| 4 | `train` Number Train 🚂 | Ordering and patterns | Drag carriages into order. |
| 5 | `build` Build It! 🧱 | Money, sharing, fractions | Drag coins to pay an exact price, share items fairly, and fill a fraction of a tray. |

![Island map](docs/map.jpg)

| | |
| --- | --- |
| ![Number Detective](docs/number-detective.jpg) | ![Treasure Trail](docs/treasure-trail.jpg) |
| ![Whoops! Robot](docs/whoops-robot.jpg) | ![Number Train](docs/number-train.jpg) |
| ![Build It!](docs/build-it.jpg) | |

If a game is missing or fails to mount, its stone falls back to a "still being built" placeholder with a "Hop across" button (also what `?placeholders=1` shows).

## How it is built

Plain HTML, CSS and classic scripts on a global `window.SQ` (the namespace name is kept from the sibling game; do not rename it). No build, no npm, no modules, no CDN, no image files or web fonts: the art is emoji and CSS. Progress is kept in `localStorage` under `numberquest.v1`. Needs iPadOS 14.5 or later, so avoid regex lookbehind and other newer syntax.

## Run it locally

```
python3 -m http.server 8000
```

Then open http://localhost:8000/.

## Where things live

- `js/core.js` shared API: store, speech, sound, `SQ.ui.el`, `SQ.ui.readButton`, `SQ.ui.scroller`
- `js/maths.js` `SQ.maths`: seeded random, money, speech-friendly text, answer options
- `js/app.js` shell: home, island maps, round chrome, result overlay, island order (`ISLANDS`) and game names/skills (`GAMES`)
- `js/drag.js` Pointer Events drag helper (`SQ.drag`)
- `js/games/<type>.js` one file per mini-game (round generators at the top, then the game), `css/<type>.css` its styles
- `tests/` plain Node tests; `tests/lib/` the shared browser harness and per-game play helpers
- `css/base.css` design system and shell

Types: `detective`, `pages`, `whoops`, `train`, `build`. Island index: 0 Tally Bay, 1 Coin Cove, 2 Countdown Rock.

## Generated rounds

Each game has one round per island: `SQ.rounds.<type>[island]`. For maths this is a generator, not fixed data:

```
SQ.rounds.<type>[island] = { id, title, make(rng) }
```

- `id` is unique across the whole game and is the progress key (stars are saved against it). Keep it stable.
- `title` is shown in the round top bar ("Number Train: <title>"; a game name ending in "!" or "?" is joined with a space: "Build It! <title>").
- `make(rng)` returns the round data object for that game. `rng` is an `SQ.maths.rng(...)` (below). All randomness in `make` must come from `rng`, never `Math.random`, so a seed reproduces the round.

When a stone is opened, the shell picks a seed, builds `rng = SQ.maths.rngFor(seed, id)`, calls `make(rng)` and passes the result to the game as the `round` argument of `mount`. If the result has no `id` or `title`, the shell fills them from the definition. A plain object with no `make` still works and is passed as is.

The seed is a fresh random number on every mount, so opening a stone again ("Play again" from the map) gives new numbers. With `?seed=<int>` in the URL the seed is fixed: the same seed and round id always give the same round.

### Registering a game

In `js/games/<type>.js`:

```
SQ.registerGame('<type>', {
  mount: function (root, round, api) {
    // build the UI inside root (a flex column that fills the play area)
    return function cleanup() { /* optional: remove listeners and timers */ };
  }
});
SQ.rounds.<type>[0] = { id: '...', title: '...', make: function (rng) { return { /* round data */ }; } };
SQ.rounds.<type>[1] = ...; SQ.rounds.<type>[2] = ...;
```

`api` given to `mount`:

| Call | Effect |
| --- | --- |
| `api.complete({ mistakes: n })` | Finish the round. 0 mistakes is 3 stars, 1 to 2 is 2 stars, 3 or more is 1 star. Saves the best result and shows the result overlay. Safe to call twice. |
| `api.setProgress(done, total, label)` | Shows the "2 of 4 label" chip and pips in the top bar. |
| `api.nudge(text)` | Friendly hint bubble from Pip in the top bar. |
| `api.sfx(name)` | `'tap'`, `'right'`, `'wrong'`, `'drop'`, `'win'`. |
| `api.speak(text)` / `api.stopSpeaking()` | Read aloud (text goes through `SQ.maths.say`). Call from a tap handler. |
| `api.topAction(node)` | Pins a control in the top bar before the progress chip. Returns a remover. |

`SQ.ui.readButton(getText)` builds a "Read it to me" button. Read-aloud always goes through `SQ.maths.say` (inside `SQ.speech.speak`), so write the visible maths as symbols and it will be spoken properly.

### Round data shapes

Each game file starts with a comment block that documents its shape and how to add content; this is a trimmed copy. All numbers and text are generated from `rng`, never `Math.random`.

**detective** (Number Detective, `js/games/detective.js`)

```
{ title, template,                       // template = which story function was used (debug only)
  sentences: [string],                   // 5-6 story sentences, 14 words or fewer each, numbers as digits
  questions: [ {                         // always 3, all about the same story
    q: 'How many tulips ...?',
    need: [1, 2],                        // sentence indices whose numbers are needed (1-3)
    options: ['24 − 9 = 15', ...x3],     // three TRUE number sentences, only one matches the story
    answer: 0,                           // index into options
    explain, hintClue, hintSum,          // one line after a right pick / step 1 hint / step 2 hint
    whyNot: [string x3]                  // nudge for picking each option ('' for the right one)
  } x3 ],
  solved: 'Short "Case solved" line.' }
```

To add a story: write a `function (rng)` in `ISLAND_TEMPLATES`, pick names, things and numbers from `rng`, write the sentences, then call `ask(...)` three times (question, `need`, the right sentence as parts like `[24, '−', 9]`, the wrong ones with a reason, explain and hints). `ask` checks every option is a true whole non-negative equation with three different results; anything wrong throws and `make` retries.

**pages** (Treasure Trail, `js/games/pages.js`)

```
{ pages: [ P x4 ] }                      // 4 pages, 4 DIFFERENT kinds
P = { kind,                              // 'ADD' | 'TAKE AWAY' | 'TIMES' | 'SHARE' | 'TIME' | 'MONEY' | 'PATTERN' | 'MISSING NUMBER'
      text, model, q,                    // short story, picture model, the question ('34 + 20 = ?')
      options: [s, s, s], answer,        // three formatted answers and the index of the right one
      explain, hint,                     // after a right answer / nudge after a miss (never gives the answer)
      check }                            // raw numbers so a test can recompute: { op:'add', a, b } etc.
model.type: numberline | array | groups | clock | coins | pattern
```

To add a kind: write `function (rng, isl)` returning a page (use `build3()` for plausible wrong options), register it in `GEN` under its badge name and list the name in `POOLS[island]`. Wording lives in template arrays next to each generator.

**whoops** (Whoops! Robot, `js/games/whoops.js`)

```
{ intro: 'I did my garden maths, but I think I made 3 whoopsies. Can you find them?',
  lines: [ x6, exactly 3 with wrong:true in random positions
    { kind, before: '7 × 5 = ', shown: '30', after: '',   // line shown = before + shown + after
      right: '35', wrong: true,
      others: ['40', '12'],          // 2 distinct plausible wrong fixes (never right, never shown)
      why, hint, check } ] }         // why proves the right value; check holds raw numbers
```

To add a line: write `function (r)` returning `line(before, after, right, bad, more, why, hint, check)` (`bad` = mistakes Bolt may show, `more` = extra wrong fixes; give at least 4 values, all definitely false), add `{ id, gen }` to the island pool in `POOLS` (10+ kinds each) and check `LIMITS`. Place-value lines offer place-value slips (1, 10, 100, 1000) as the wrong fixes.

**train** (Number Train, `js/games/train.js`)

```
{ trains: [ x3 {
    kind: 'number' | 'money' | 'fraction' | 'sum' | 'pattern',
    rule, hint, startLabel, endLabel,
    cards: [ { label, value, frac?: {num, den} } ],   // in the CORRECT order; value is what is compared
    locked: [indices pre-placed],                      // patterns lock index 0
    tray: [card indices, jumbled] } ] }
```

To add a train: write `function (rng)` calling `train(kind, rule, hint, startLabel, endLabel, cards, locked, rng)` and add it to one island's list near the bottom of the content section. Keep card values distinct and sorted into the right order, and give rules a recognisable form ("... by 5s").

**build** (Build It!, `js/games/build.js`)

```
{ island,
  jobs: [
    { kind: 'pay', item: { emoji, name }, price, coins: [cents ...], exactCount },   // exactCount: island 2 only (fewest coins)
    { kind: 'share', emoji, itemName, itemNamePlural, groupName, groupNamePlural, groupEmoji,
      total, groups, perGroup, spare },
    { kind: 'fraction', food, num, den, spaces, need } ] }                          // need = num * spaces / den
```

To add content: add an entry to `PAY_ITEMS` / `SHARE_SETS` (per island) or change the ranges in `makePay` / `makeShare` / `makeFraction`. Instruction text comes from `SQ.buildText`. Every draggable carries `bd-item`.

### Adding a new story, line or template

1. Pick the game and read the header comment of its file (above).
2. Add the generator or template. All randomness from the `rng`; show every number as it will be said (`SQ.maths.say` reads `−`, `×`, `÷`, `=`, `$`, `85c` and `3/4` for you, so write real symbols and do not abbreviate "minutes").
3. Run that game's `<type>-answers.test.mjs` (an independent evaluator re-checks 300 seeds per island), then `speech.test.mjs`, then the game's browser test and `fit.test.mjs`.

## SQ.maths

`js/maths.js`, no DOM needed.

| Signature | Returns |
| --- | --- |
| `SQ.maths.rng(seed)` | A seeded generator (mulberry32) with the methods below. Same seed, same sequence. |
| `rng.next()` | Float in [0, 1). |
| `rng.int(min, max)` | Integer from `min` to `max`, both inclusive. |
| `rng.pick(array)` | One random member. |
| `rng.shuffle(array)` | A new shuffled array; the original is untouched. |
| `rng.chance(p)` | `true` with probability `p`. |
| `SQ.maths.money(cents)` | `"85c"` under a dollar, otherwise `"$3.75"` or `"$2"`. |
| `SQ.maths.say(text)` | Speech-friendly text (rules below). |
| `SQ.maths.options(answer, candidates, rng, n = 3)` | Shuffled array of `n` distinct, non-negative values that include `answer`. Fills from `candidates` (duplicates, negatives and the answer are dropped), then falls back to answer +-1, +-2, +-10 (then further out if still short). |
| `SQ.maths.rngFor(seed, id)` | The rng the shell gives a round: seed mixed with a hash of the round id. |
| `SQ.maths.hash(string)` | Unsigned 32-bit FNV-1a hash. |

`say` rewrites: `-` or `−` between numbers to "take away", `+` "plus", `×` "times", `÷` "divided by", `=` "equals", `<` "is less than", `>` "is greater than", `85c` "85 cents", `$3.75` "3 dollars 75", `$2` "2 dollars", `□` or a `?` standing for a missing number (next to a sign) "what number" (a `?` ending a question is kept), and fractions `3/4` "three quarters" (halves, thirds, quarters, fifths, sixths, eighths, tenths; `1 1/2` becomes "1 and one half").

## Debug URL flags

| Flag | Effect |
| --- | --- |
| `?unlock=1` | Every island and stone is open. Nothing is saved to storage. |
| `?play=<type>:<island>` | Jump straight into a round, e.g. `?play=train:2`. Types: `detective`, `pages`, `whoops`, `train`, `build`. Island is 0, 1 or 2. |
| `?seed=<int>` | Fixes the round seed, so a generated round is identical every time. Without it each mount uses a random seed. |
| `?widefont=1` | Adds `letter-spacing:.035em; word-spacing:.08em` to everything, to stand in for the wider SF Rounded on a real iPad. |
| `?placeholders=1` | The shell ignores the registered games and mounts the "still being built" placeholder on every stone (used by the shell test). |

Flags combine: `?play=build:1&seed=7&unlock=1`.

Test hooks: `SQ.debug.setSeed(n)` (change the fixed seed without reloading, `null` for random), `SQ.debug.round` (the round data passed to the current game), `SQ.debug.seed` (the seed used for it), `SQ.debug.start(type, island)`, `SQ.debug.result(i, k, stars)`, `SQ.debug.chest(i)`, and `SQ.shell.home()`, `SQ.shell.map(i)`, `SQ.shell.round(i, k)`.

## Fitting the real iPad screen

Safari's tab and address bars make the visible area much shorter than the device (about 1024x650 on a 10.2" iPad), so nothing is sized to 100vh or a fixed 1024x768. `core.js` writes the visible height (`visualViewport.height`, else `innerHeight`) to `--app-h` (and 1% of it to `--uh`) on load, resize and rotation; the body height uses it, with `100dvh` then `100vh` as fallbacks, and the screens respect the safe-area insets for Home Screen launches. Never lock the page from scrolling inside a game panel: long content goes in a `SQ.ui.scroller` panel. The global touchmove blocker in `core.js` lets `.sq-scroll` panels scroll and blocks anything started on a draggable (`.tr-card`, `.bd-item`, `.is-dragging`); give a game's draggable items one of those classes.

## Tests

Plain Node. Browser tests start their own static server and headless Chrome over CDP and kill only those; they need Google Chrome at `/Applications/Google Chrome.app`. Run them one at a time, from this folder:

```
node tests/maths.test.mjs
node tests/shell.test.mjs
node tests/voice.test.mjs
node tests/speech.test.mjs
node tests/detective.test.mjs   # and pages, whoops, train, build
node tests/detective-answers.test.mjs   # and pages, whoops, train, build
node tests/full.test.mjs
node tests/fit.test.mjs
```

| Test | What it checks | Ports (env, default) |
| --- | --- | --- |
| `maths.test.mjs` | No browser. `js/maths.js` in a `vm`: rng, money, `say` (signs, money, fractions, minutes, emoji), options. | none |
| `speech.test.mjs` | No browser. For seeds 1..60 on every island of every game, every string a game can have read aloud (each game exposes `speechStrings(round)`) goes through `SQ.maths.say` and must leave no symbols, `$`, `85c` shorthand, `min`, `undefined`/`NaN` or emoji. | none |
| `<type>-answers.test.mjs` x5 | No browser. 300 seeds per island checked by an independent evaluator written in the test, plus determinism and variety. | none |
| `shell.test.mjs` | Home, maps, placeholders, stars, chest, settings, generated rounds, `?seed=`. | `SQ_PORT` / `SQ_CDP` (8320 / 9433) |
| `voice.test.mjs` | Voice ranking, speech and `say` routing with a stubbed `speechSynthesis`. | `SQ_VOICE_PORT` / `SQ_VOICE_CDP` (8331 / 9441) |
| `detective.test.mjs` | Number Detective on every island: perfect run, run with misses, seeds differ, layout and font checks at 5 sizes with and without `?widefont=1`. | `NQ_DET_PORT` / `NQ_DET_CDP` (8341 / 9451) |
| `pages.test.mjs` | Treasure Trail: every picture-model flavour, full plays, layout sweeps. | `SQ_PAGES_PORT` / `SQ_PAGES_CDP` (8342 / 9452) |
| `whoops.test.mjs` | Whoops! Robot: fixes, right-line taps, misses, layout. | `SQ_WHOOPS_PORT` / `SQ_WHOOPS_CDP` (8343 / 9453) |
| `train.test.mjs` | Number Train: touch-drag runs, a failed check (right cards lock, wrong ones hop back, the tray never says "All aboard!"), layout. | `SQ_TRAIN_PORT` / `SQ_TRAIN_CDP` (8344 / 9454) |
| `build.test.mjs` | Build It!: drag and tap play for pay, share and fraction jobs, caps, misses, layout. | `NQ_BUILD_PORT` / `NQ_BUILD_CDP` (8345 / 9455) |
| `full.test.mjs` | Phase 1: from cleared storage, no debug flags, plays all 15 stones in map order through the real UI (reading answers from `SQ.debug.round`), opens each chest, checks islands unlock in order, 45/45 stars, persistence across a reload, the `numberquest.v1` key, clean exits after leaving a round with the cross (no `SQ.debug` helpers, intervals, timers or window/document listeners left) and zero console errors. Phase 2: with `?unlock=1`, each of the 15 rounds 3 more times on random seeds (each logged for replay with `?seed=`). Takes several minutes. | `SQ_FULL_PORT` / `SQ_FULL_CDP` (8350 / 9460) |
| `fit.test.mjs` | Every screen and every distinct game state (worst-case rounds, crowded trays, nudges) at 1024x650, 1133x640, 1080x700, 1180x710, 1366x900, 1194x720, 744x1010, 768x900, 820x1060, 834x1070, 1024x1250 and the 700x500 emergency size, each with and without `?widefont=1`: nothing clipped, overlapping or off screen, no page scroll (except the emergency size), text 18px or more, questions/number sentences/options 22px or more, tap targets 56px tall, nudge text fits its bubble. `SQ_FIT_ONLY=1024x650` runs one size; `SQ_FIT_STATE=train` only states containing that text. | `SQ_FIT_PORT` / `SQ_FIT_CDP` (8360 / 9470) |

`tests/lib/harness.mjs` (server, Chrome, CDP helpers) and `tests/lib/play.mjs` (perfect-play solvers for the five games) are shared by `full.test.mjs` and `fit.test.mjs`.

## Voice

Read-aloud lives in `SQ.speech` (js/core.js). `SQ.speech.rank(voices)` returns the English voices best-first (drops novelty, robotic and Eloquence voices; scores Premium/Enhanced/Natural/Siri/Google tags, known natural names and the locale, en-AU first). A saved choice (`voice` in `numberquest.v1`) overrides the ranking. Text goes through `SQ.maths.say`, then is spoken one sentence per utterance (Normal rate 0.92, Slower 0.78). Settings shows the top 6 voices with "Try it" buttons plus the speed choice.
