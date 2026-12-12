# Number Quest

A maths game for 8 to 9 year olds (Year 3), made for the iPad (and it works on phones and small tablets). Pip the fox travels across three islands solving number puzzles. It is the maths sibling of [Story Quest](https://github.com/brendonlow/story-quest), a reading game, and shares its shell: home screen, island maps, round chrome, stars, progress and read-aloud settings.

**Play it: https://brendonlow.github.io/number-quest/**

On an iPad, open the link in Safari, then Share > Add to Home Screen to play it full screen. Works best in landscape on an iPad, or upright on a phone. Progress is saved on the device.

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

Plain HTML, CSS and classic scripts on a global `window.SQ` (the namespace name is kept from the sibling game; do not rename it). No build, no npm, no modules, no CDN, no web fonts, and no image files apart from the home-screen icons in `icons/` (iPhones and iPads need a PNG for Add to Home Screen; `icons/icon.svg` is the original vector master, drawn for this game with no emoji or third-party art): the in-game art is emoji and CSS. Progress is kept in `localStorage` under `numberquest.v1`. Needs iPadOS 14.5 or later, so avoid regex lookbehind and other newer syntax.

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
| `api.nudge(text, opts)` | Friendly hint bubble from Pip in the top bar. `opts.inline: true` says the game prints this same text on screen itself (see "The inline-hint rule" below): on `is-phone` the bubble is then skipped (and an older bubble removed); everywhere else it still shows. Sound and the mistake count are the game's own. |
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

Safari's tab and address bars make the visible area much shorter than the device (about 1024x650 on a 10.2" iPad), so nothing is sized to 100vh or a fixed 1024x768. `core.js` writes the visible height (`visualViewport.height`, else `innerHeight`) to `--app-h` (and 1% of it to `--uh`) on load, resize and rotation; the body height uses it, with `100dvh` then `100vh` as fallbacks, and the screens respect the safe-area insets for Home Screen launches. Never lock the page from scrolling inside a game panel: long content goes in a `SQ.ui.scroller` panel. The global touchmove blocker in `core.js` is described under "Phones and small tablets" below: a draggable (`.tr-card`, `.bd-item`, `.is-dragging`, or anything `SQ.drag.attach` has been given, which is marked `data-draggable`) never scrolls anything; give a game's draggable items one of those.

## Phones and small tablets

The game was built for iPads and now also works on phones and small tablets. `core.js` measures the visible area (`visualViewport` height, `innerWidth`) and puts exactly one size class on `<html>`, before first paint (`core.js` is loaded from `<head>`), updated on load, resize and rotation:

| Class | When | Examples |
| --- | --- | --- |
| none ("regular") | everything else: iPads, big tablets | 1024x650, 1133x640, 744x1010, 800x1130, 1280x720, 600x900 |
| `is-phone` | portrait (not wider than tall) and width under 600 | 360x600, 375x550, 390x660, 412x760, 430x740, 320x500 |
| `is-short` | landscape and height 480 to under 640 | 960x540, 1024x600, 900x500, 700x500 |
| `is-rotate` | landscape and height under 480 | 844x340, 667x320, 932x380 |

`SQ.ui.sizeClass()` returns `'regular' | 'phone' | 'short' | 'rotate'`. When it changes, `window` fires `sq:sizeclass` (`event.detail = { from, to }`), after the class and `--app-h` are already updated and before the game's own `resize` listeners run. A game that sizes things in JS should re-measure on `sq:sizeclass` as well as on `resize`; a game laid out in CSS needs nothing. Style with `html.is-phone ...` and `html.is-short ...` selectors; the regular layout must not change.

**Minimums.** Regular: text a child reads 18px or more, questions, number sentences and options 22px or more, tap targets 56px tall (44 wide). `is-phone` and `is-short`: text 16px, questions, number sentences and options 18px, tap targets 44px tall and wide (a draggable may be drawn smaller if its touch hit area is 44px). On `is-phone` and `is-short` no screen scrolls as a whole (the island map may on a short phone such as 375x550 and 320x500, and any screen may at the 320x500 and 700x500 emergency sizes, but nothing may then be clipped or out of reach); only a `.sq-scroll` panel scrolls inside itself. Drag games keep the thing dragged and its drop place on screen together, and tap-to-pick then tap-to-place always works.

**What the shell does on a phone.** The round top bar is one row of about 56px: the close button (44px), the game name on one line (ellipsis if it must; the round's subtitle, the `.rt-sub` span, is dropped) and the dots with a short count (`2 of 4`, the label is dropped). Pip's nudge (`api.nudge`, unchanged for games) is a full-width bubble directly under the top bar that overlays the top of the game for the usual 3.6 seconds, wraps to as many lines as it needs at 16px, and goes away when tapped. Home shows the three islands as rows; the island map is a vertical zigzag trail, five stones then the chest from top to bottom, each label beside its stone; settings, result, chest and placeholder screens stack their buttons at 44px or more. Overlays and nudges are mounted on `#app`, so a screen that scrolls never carries them away. On `is-short` the landscape layout is kept, with a slimmer top bar (about 56px instead of 73) and tighter map labels.

**The rotate card.** Under `is-rotate` a full-screen card (`#rotate-card`, in `index.html`) shows Pip, a turning phone and "Turn your phone upright to play!" at 24px, centred, inside the safe areas. The app underneath is only hidden (`visibility: hidden`), never unmounted: a round in progress, its mistakes and any open panel are exactly as they were when the phone is turned back. Turning sideways also stops reading aloud and cancels any drag in progress (`SQ.drag.cancelAll()`: the item glides back, nothing is dropped). No timers or sound are started.

**Scrolling rule.** The page itself never scrolls or rubber-bands (`overscroll-behavior: none`, fixed body). The touchmove blocker in `core.js` cancels a swipe unless the nearest scrolling ancestor of the finger (a `.sq-scroll` panel, the home screen, the map, settings, `.round-body`, the result overlay) is genuinely taller than its box and has room to move in that direction; so a screen or game area taller than the visible area can always be scrolled by touch, and a panel that has reached its end does not hand the swipe on. A touch that starts on a draggable never scrolls anything.

**Layout space for games.** The top bar is 56px on `is-phone` and `is-short` (73px regular). `.round-body` is the game's box (width x height, then the usable area inside its 10 to 14px padding): 390x604 (370x579) at 390x660, 360x544 (340x521) at 360x600, 375x494 at 375x550, 412x704 at 412x760, 430x684 at 430x740, 320x444 at 320x500, 960x484 (939x463) at 960x540, 1024x544 at 1024x600 and 900x444 at 900x500. The box is never wider than the screen and never scrolls on its own except as a last resort at the emergency sizes.

**What each game does on a phone** (390x660 unless said). In every game the Read it to me button is the same round icon button in the top right corner of the top card (Treasure Trail: beside the kind badge), Check and Next are full-width buttons at the bottom, and success and hint lines look alike (16 to 18px, centred; success has a green border, a hint has a dashed one).

- **Number Detective**: the question with the round Read button on top, then the story as 44px rows in a panel that scrolls inside itself, then step 1 (tap the clues) or step 2 (three sums as full-width buttons), the hint or explanation line and Next.
- **Treasure Trail**: a slim trail strip, the kind badge and Read button, the story, the picture (the clock, number line, coins and so on are drawn to the room they have), the question and three answers. After a right answer the explanation takes the story's place so the answers never leave the screen, and Next appears at the bottom.
- **Whoops! Robot**: Bolt and his speech bubble on top, the six lines one per row, and a dock at the bottom that shows the fix picker (three round-edged answers) when a wrong line is open. While the picker is open its own Read button is the only one: the header's is hidden (`.wr.is-fixing`). The list centres itself with auto margins on the panel, never `align-content: center` inside a scrolling panel (content centred in a panel that is too small overflows upwards, where scrolling cannot reach it; the fit test now checks that nothing in a scroll panel starts above or left of its scroll origin and that every control can be scrolled fully into view).
- **Number Train**: the rule card, the train drawn as two rows of carriages (the track wraps) and the tray of loose carriages. Drag or tap a carriage then tap a slot; there is no Check button, the train checks itself when it is full.
- **Build It!**: the instruction card, the work area (counter, buckets or chocolate block), a note line, then the coin or item tray and a full-width Check. Pay, share and fraction all use tap-to-pick, tap-to-place as well as dragging. Item spacing in the share job: items are drawn 28 to 52px, each with a 44px touch area, and neighbours are kept at least 44px apart (centre to centre, both ways) wherever their group or the tray has the room for its items at that pitch; only a crowded layout goes tighter (the solver steps 44, 42 ... 30 until everything fits) and each place then spaces its items as far apart as its own box allows. The fit test measures the effective touch area (the smaller of the 44px `::after` box and the distance to the nearest item) against that rule.

**The inline-hint rule.** After a miss some games print the hint on screen themselves (Number Detective under the options and the clues; Build It! in the note line after a wrong Check). On `is-phone`, Pip's bubble would then only cover the question with the same words, so those games call `api.nudge(text, { inline: true })` and the shell skips the bubble there (the sound and the mistake count still happen). Where the text on screen is not the same as the bubble's (Detective's first wrong clue: the bubble says "We do not need that number", the line says what to look for), where the game shows nothing inline (Treasure Trail, Number Train, Build It!'s "counter is full") or where the inline box would clip the words (Whoops! Robot's speech bubble holds two lines), the bubble stays. Regular and short layouts always show the bubble. On `is-short` the bubble is tappable (tap to dismiss) and nothing may cover it; `tests/fit.test.mjs` checks in every size class that points across the bubble really hit the bubble.

**Testing small screens.** `tests/lib/harness.mjs` emulates a phone for every non-regular size (mobile metrics, touch, device scale factor 2) and has STRICT mode, on by default for `is-phone` and `is-short` sizes: `click`, `tap` and `dragSel` use real touches and, before acting, assert that the target's centre is inside the visible viewport and that `document.elementFromPoint` there is the element or one of its descendants, else they throw. They never call `scrollIntoView` or set `scrollTop`; an element out of view inside an on-screen `.sq-scroll` panel is brought in with a real touch swipe. `h.setStrict(false)` opts out. `tests/fit.test.mjs` has the size classes with their own minimums (see below); to check one game at phone and short sizes: No test can hang: every CDP call in the harness (and in each suite's own copy) times out after 25 s naming the call, every harness helper is a step that fails after 30 s naming itself (`SQ_STEP_TIMEOUT_MS` to change it), and a closed Chrome socket fails everything still waiting.

```
SQ_FIT_SCREENS=train SQ_FIT_CLASS=phone node tests/fit.test.mjs
SQ_FIT_SCREENS=train SQ_FIT_ONLY=390x660,360x600,960x540 node tests/fit.test.mjs
```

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
node tests/phone.test.mjs
node tests/fit.test.mjs
```

| Test | What it checks | Ports (env, default) |
| --- | --- | --- |
| `maths.test.mjs` | No browser. `js/maths.js` in a `vm`: rng, money, `say` (signs, money, fractions, minutes, emoji), options. | none |
| `speech.test.mjs` | No browser. For seeds 1..60 on every island of every game, every string a game can have read aloud (each game exposes `speechStrings(round)`) goes through `SQ.maths.say` and must leave no symbols, `$`, `85c` shorthand, `min`, `undefined`/`NaN` or emoji. | none |
| `<type>-answers.test.mjs` x5 | No browser. 300 seeds per island checked by an independent evaluator written in the test, plus determinism and variety. | none |
| `shell.test.mjs` | Home, maps, placeholders, stars, chest, settings, generated rounds, `?seed=`. Then a phone run in a second Chrome (390x660, touch, strict taps): home, island, map, settings, a round and the close button, the phone nudge, the result card, the touch blocker, touch-swipe scrolling of the home screen and the map at 320x500 and 320x400, and the rotate card with a drag in progress. | `SQ_PORT` / `SQ_CDP` (8320 / 9433); phone run `SQ_PHONE_PORT` / `SQ_PHONE_CDP` (8321 / 9434) |
| `voice.test.mjs` | Voice ranking, speech and `say` routing with a stubbed `speechSynthesis`. | `SQ_VOICE_PORT` / `SQ_VOICE_CDP` (8331 / 9441) |
| `detective.test.mjs` | Number Detective on every island: perfect run, run with misses, seeds differ, layout and font checks at 5 sizes with and without `?widefont=1`; then phone and short runs with strict touch taps. | `NQ_DET_PORT` / `NQ_DET_CDP` (8341 / 9451); phone run `NQ_DET_PHONE_PORT` / `NQ_DET_PHONE_CDP` (8347 / 9457) |
| `pages.test.mjs` | Treasure Trail: every picture-model flavour, full plays, layout sweeps. | `SQ_PAGES_PORT` / `SQ_PAGES_CDP` (8342 / 9452; the phone and short runs reuse them once the first Chrome is closed) |
| `whoops.test.mjs` | Whoops! Robot: fixes, right-line taps, misses, layout. | `SQ_WHOOPS_PORT` / `SQ_WHOOPS_CDP` (8343 / 9453); phone run `SQ_WHOOPS_PHONE_PORT` / `SQ_WHOOPS_PHONE_CDP` (8383 / 9483) |
| `train.test.mjs` | Number Train: touch-drag runs, a failed check (right cards lock, wrong ones hop back, the tray never says "All aboard!"), layout. | `SQ_TRAIN_PORT` / `SQ_TRAIN_CDP` (8344 / 9454); phone run `SQ_TRAIN_PHONE_PORT` / `SQ_TRAIN_PHONE_CDP` (8444 / 9554) |
| `build.test.mjs` | Build It!: drag and tap play for pay, share and fraction jobs, caps, misses, layout. | `NQ_BUILD_PORT` / `NQ_BUILD_CDP` (8345 / 9455); phone run `NQ_BUILD_PHONE_PORT` / `NQ_BUILD_PHONE_CDP` (8348 / 9458) |
| `full.test.mjs` | Phase 1: from cleared storage, no debug flags, plays all 15 stones in map order through the real UI (reading answers from `SQ.debug.round`), opens each chest, checks islands unlock in order, 45/45 stars, persistence across a reload, the `numberquest.v1` key, clean exits after leaving a round with the cross (no `SQ.debug` helpers, intervals, timers or window/document listeners left) and zero console errors. Phase 2: with `?unlock=1`, each of the 15 rounds 3 more times on random seeds (each logged for replay with `?seed=`). Takes several minutes. | `SQ_FULL_PORT` / `SQ_FULL_CDP` (8350 / 9460) |
| `phone.test.mjs` | Real touch input in strict mode, cleared storage, no debug flags (every seed logged). 390x660: all 15 stones in map order through the real UI with chests, islands unlocking in order, 45 / 45 stars, persistence across a reload. 360x600: island 1. 960x540: island 2 (island 1's progress is written into storage first). 320x500: island 3 (one stone of each game type) using only taps and real finger swipes to scroll, never a drag across a scroll. Then mid-round in Build It! at 390x660, turn to 844x340 (the rotate card shows), turn back and finish: the state survived. Takes several minutes. | `NQ_PHONE_PORT` / `NQ_PHONE_CDP` (8370 / 9480) |
| `fit.test.mjs` | Every screen and every distinct game state (worst-case rounds, crowded trays, nudges) in size classes, each with its own minimums: **regular** 1024x650, 1133x640, 1080x700, 1180x710, 1366x900, 1194x720, 744x1010, 768x900, 820x1060, 834x1070, 1024x1250, 800x1130, 1280x720, 600x900, each with and without `?widefont=1` (text 18px, questions/options 22px, taps 56px tall); **phone** 360x600, 375x550, 390x660, 412x760, 430x740 (`?widefont=1` too at 360x600 and 390x660); **short** 960x540 (widefont too), 1024x600, 900x500; **emergency** 700x500 and 320x500 (may scroll, nothing clipped or unreachable); phone and short use text 16px, questions/options 18px, taps 44px; **rotate** 844x340, 667x320, 932x380 (the card covers the screen and is readable) plus a round that survives 390x660 -> 844x340 -> 390x660 unchanged. Nothing clipped, overlapping or off screen, text contrast at least 4.5:1 (3:1 for large text) against a solid background, no page scroll (except where allowed), nudge text fits its bubble and nothing covers the bubble (points across it all hit the bubble, in every class), and on a phone a game that prints its hint inline shows no bubble. Switches: `SQ_FIT_ONLY=390x660,1000x580` any `WxH` list (classified by the same rule as the app), `SQ_FIT_SCREENS=shell,train` a subset (`shell` = home, maps, settings, result, chest, placeholder, rotate card; or any of `detective`, `pages`, `whoops`, `train`, `build`), `SQ_FIT_CLASS=phone` one class (`regular`, `phone`, `short`, `emergency`, `rotate`), `SQ_FIT_STATE=train` only states containing that text, `SQ_FIT_SHOT_FAILS=1` saves a screenshot per failing state into `SQ_FIT_SHOTS`. At the end it prints how many failing checks each screen group has per class. | `SQ_FIT_PORT` / `SQ_FIT_CDP` (8360 / 9470) |

`tests/lib/harness.mjs` (server, Chrome, CDP helpers) and `tests/lib/play.mjs` (perfect-play solvers for the five games) are shared by `full.test.mjs`, `phone.test.mjs` and `fit.test.mjs`. Every test has its own default ports (above), so tests never clash with each other; a port already in use needs the env override.

## Voice

Read-aloud lives in `SQ.speech` (js/core.js). `SQ.speech.rank(voices)` returns the English voices best-first (drops novelty, robotic and Eloquence voices; scores Premium/Enhanced/Natural/Siri/Google tags, known natural names and the locale, en-AU first). A saved choice (`voice` in `numberquest.v1`) overrides the ranking. Text goes through `SQ.maths.say`, then is spoken one sentence per utterance (Normal rate 0.92, Slower 0.78). Settings shows the top 6 voices with "Try it" buttons plus the speed choice.
