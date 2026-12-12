/* Number Quest: Number Detective (type 'detective'). Skill: understanding a word problem and choosing the operation.

   ROUND DATA SHAPE (what SQ.rounds.detective[island].make(rng) returns)
   {
     title:     'The Garden Mystery',          // shown in the top bar
     template:  'garden',                      // which story template was used (debug only)
     sentences: [string],                      // 5-6 story sentences, each 14 words or fewer, numbers as digits
     questions: [ {                            // always 3, all about the same story
       q:        'How many tulips ...?',
       need:     [1, 2],                       // indices of the sentences whose numbers are needed (1-3 distinct)
       options:  ['24 − 9 = 15', ...x3],       // three TRUE number sentences, only one matches the story
       answer:   0,                            // index into options
       explain:  'She gave 9 away, so take away: 24 − 9 = 15.',   // one line shown after the right pick
       hintClue: 'Find the two sentences about planting.',        // step 1 hint after a miss
       hintSum:  'Planting more makes a bigger number.',          // step 2 general hint
       whyNot:   [string x3]                   // step 2: the nudge for picking each option ('' for the right one)
     } x3 ],
     solved:    'Short "Case solved" line.'
   }

   HOW TO ADD OR CHANGE A TEMPLATE
   A template is a function(rng) in the ISLAND_TEMPLATES lists below. It picks names, objects and numbers from rng, writes the
   sentences, then calls ask(...) three times. ask() takes the question text, the `need` indices, the right number sentence as
   parts like [24, '−', 9], a list of wrong ones [[parts, why], ...], and the explain / hint texts. It checks that every option is
   a true whole non-negative equation, that the three results differ, and that the right one only uses numbers from the `need`
   sentences. Anything wrong throws BAD and make() simply tries again, so keep number ranges generous. Rules: only use plural
   nouns with counts of 2 or more, no digits in a sentence except the story's numbers (all different), no nouns in explain text.
   Two-step forms allowed on island 2: a × b + c, a × b − c, a ÷ b + c, a ÷ b − c, c − a × b, c − a ÷ b, a + b − c style chains
   (never c + a × b). Any option that mixes × or ÷ with + or − is displayed by ask() as two steps ("3 × 5 = 15, then 65 − 15 = 50"),
   all three options alike, because Year 3 children read left to right; write explains for those with steps(p). Then add the function to the list for its island.
   ONE DEFENSIBLE ANSWER: read in order, the whole story must give every question exactly one answer. If an event changes a quantity
   (toys chewed, rocks given away), either every question about that quantity reflects it or, better, the three questions use facts
   about different, independent things (balls and bones, but treats in a separate jar). Never rely on a timing phrase like "at the start". */
(function () {
  'use strict';
  var SQ = window.SQ;

  /* ---------- tiny number-sentence helpers ---------- */
  function BAD(msg) { var e = new Error('bad round: ' + msg); e.isBad = true; return e; }

  // parts like [3, '×', 5, '+', 4]: × and ÷ first, then + and − left to right. Throws unless every step is whole and non-negative.
  function ev(p) {
    var vals = [p[0]], ops = [], i, v;
    for (i = 1; i < p.length; i += 2) {
      var op = p[i]; v = p[i + 1];
      if (op === '×') vals[vals.length - 1] *= v;
      else if (op === '÷') {
        if (!v || vals[vals.length - 1] % v !== 0) throw BAD('division not whole');
        vals[vals.length - 1] /= v;
      } else { ops.push(op); vals.push(v); }
    }
    var r = vals[0];
    for (i = 0; i < ops.length; i++) {
      r = ops[i] === '+' ? r + vals[i + 1] : r - vals[i + 1];
      if (r < 0) throw BAD('negative');
    }
    return r;
  }
  function eqStr(p) { return p.join(' ') + ' = ' + ev(p); }
  // Year 3 children read sums left to right, so a sum that mixes × or ÷ with + or − is shown as two steps in working order:
  // [3, '×', 5, '+', 4] -> ['3 × 5 = 15', '15 + 4 = 19']; [9, '−', 16, '÷', 4] -> ['16 ÷ 4 = 4', '9 − 4 = 5'].
  function isMixed(p) {
    var hasM = false, hasA = false;
    for (var i = 1; i < p.length; i += 2) { if (p[i] === '×' || p[i] === '÷') hasM = true; else hasA = true; }
    return hasM && hasA;
  }
  function steps(p) {
    if (p.length !== 5) throw BAD('two steps need two operations');
    var tail = (p[3] === '×' || p[3] === '÷') && p[1] !== '×' && p[1] !== '÷'; // the × or ÷ comes second: do it first
    var first = tail ? [p[2], p[3], p[4]] : [p[0], p[1], p[2]];
    var x = ev(first);
    var second = tail ? [p[0], p[1], x] : [x, p[3], p[4]];
    return [eqStr(first), eqStr(second)];
  }
  function leftNums(p) { var o = []; for (var i = 0; i < p.length; i += 2) o.push(p[i]); return o; }
  function digits(s) { return (String(s).match(/\d+/g) || []).map(Number); }

  var PEOPLE = [
    { n: 'Mia', he: 'she', He: 'She', his: 'her', His: 'Her' }, { n: 'Liam', he: 'he', He: 'He', his: 'his', His: 'His' },
    { n: 'Chloe', he: 'she', He: 'She', his: 'her', His: 'Her' }, { n: 'Noah', he: 'he', He: 'He', his: 'his', His: 'His' },
    { n: 'Priya', he: 'she', He: 'She', his: 'her', His: 'Her' }, { n: 'Jack', he: 'he', He: 'He', his: 'his', His: 'His' },
    { n: 'Zara', he: 'she', He: 'She', his: 'her', His: 'Her' }, { n: 'Hamish', he: 'he', He: 'He', his: 'his', His: 'His' },
    { n: 'Isla', he: 'she', He: 'She', his: 'her', His: 'Her' }, { n: 'Kai', he: 'he', He: 'He', his: 'his', His: 'His' }
  ];
  var CAPTAINS = [
    { n: 'Captain Rosie', he: 'she', He: 'She', his: 'her', His: 'Her' }, { n: 'Captain Finn', he: 'he', He: 'He', his: 'his', His: 'His' },
    { n: 'Captain Zara', he: 'she', He: 'She', his: 'her', His: 'Her' }, { n: 'Captain Jack', he: 'he', He: 'He', his: 'his', His: 'His' }
  ];
  var TABLES = [2, 3, 4, 5, 10];

  /* ---------- building a round ---------- */
  // Builds one question and checks it. spec: { q, need, good, bads: [[parts, why] x2], explain, hintClue, hintSum }
  function ask(r, sentences, spec) {
    var list = [{ p: spec.good, why: '' }].concat(spec.bads.map(function (b) { return { p: b[0], why: b[1] }; }));
    // One style per question: if any option needs two steps, all three are written as two steps.
    var two = list.some(function (o) { return isMixed(o.p); });
    list.forEach(function (o) { o.s = two ? steps(o.p).join(', then ') : eqStr(o.p); o.v = ev(o.p); });
    var strs = {}, vals = {};
    list.forEach(function (o) {
      if (strs[o.s] || vals[o.v]) throw BAD('options not distinct');
      strs[o.s] = vals[o.v] = true;
    });
    if (spec.need.length < 1 || spec.need.length > 3) throw BAD('need size');
    var seen = {};
    spec.need.forEach(function (i) { if (!(i >= 0 && i < sentences.length) || seen[i]) throw BAD('need index'); seen[i] = true; });
    var needNums = [];
    spec.need.forEach(function (i) { needNums = needNums.concat(digits(sentences[i])); });
    var used = leftNums(spec.good);
    used.forEach(function (n) { if (needNums.indexOf(n) < 0) throw BAD('right option uses a number not in the clues'); });
    var all = [];
    sentences.forEach(function (s) { all = all.concat(digits(s)); });
    if (!all.some(function (n) { return used.indexOf(n) < 0; })) throw BAD('no distractor number');
    var order = r.shuffle([0, 1, 2]);
    return {
      q: spec.q,
      need: spec.need.slice(),
      options: order.map(function (k) { return list[k].s; }),
      answer: order.indexOf(0),
      explain: spec.explain,
      hintClue: spec.hintClue,
      hintSum: spec.hintSum,
      whyNot: order.map(function (k) { return list[k].why; })
    };
  }
  // The story numbers must all differ, so each sentence is unambiguous.
  function checkStory(sentences) {
    var all = [];
    sentences.forEach(function (s) { all = all.concat(digits(s)); });
    all.forEach(function (n, i) { if (all.indexOf(n) !== i) throw BAD('repeated number in story'); });
  }

  /* ---------- island 0: add and take away within 50 (backyard, garden, pets) ---------- */
  function garden(r) {
    var P = r.pick(PEOPLE), fl = r.pick(['tulips', 'daisies', 'roses', 'sunflowers']);
    var a = r.int(18, 32), b = r.int(5, Math.min(a - 2, 50 - a)), c = r.int(3, 9), d = r.int(2, 12), e = r.int(2, 12);
    var S = [
      P.n + ' is busy in the garden today.',
      P.n + ' planted ' + a + ' ' + fl + ' in the morning.',
      'After lunch, ' + P.he + ' planted ' + b + ' ' + fl + ' by the fence.',
      'A hungry snail ate ' + c + ' of the morning ' + fl + '.',
      d + ' bees buzzed around the garden.',
      'The shed has ' + e + ' watering cans.'
    ];
    checkStory(S);
    var qs = [
      ask(r, S, { q: 'How many ' + fl + ' did ' + P.n + ' plant altogether?', need: [1, 2], good: [a, '+', b],
        bads: [[[a, '−', b], 'Planting more makes the number bigger, so we add.'], [[a, '+', c], 'The ' + c + ' eaten ones were not planted.']],
        explain: 'Put the two plantings together: ' + eqStr([a, '+', b]) + '.', hintClue: 'Find the two sentences about planting.', hintSum: 'Planting more makes a bigger number.' }),
      ask(r, S, { q: 'How many of the morning ' + fl + ' are left?', need: [1, 3], good: [a, '−', c],
        bads: [[[a, '+', c], 'The snail ate some, so the number gets smaller.'], [[a, '−', b], 'The ' + b + ' were planted after lunch.']],
        explain: 'The snail ate ' + c + ', so take away: ' + eqStr([a, '−', c]) + '.', hintClue: 'You need the morning sentence and the snail sentence.', hintSum: 'Eaten means fewer are left.' }),
      ask(r, S, { q: 'How many more ' + fl + ' were planted in the morning than after lunch?', need: [1, 2], good: [a, '−', b],
        bads: [[[a, '+', b], '"How many more" compares, so take away.'], [[a, '−', c], 'The ' + c + ' is about the snail, not lunch.']],
        explain: 'Compare the two plantings: ' + eqStr([a, '−', b]) + '.', hintClue: 'Find the morning and the after-lunch sentences.', hintSum: '"How many more" means find the difference.' })
    ];
    return { title: 'The Garden Mystery', template: 'garden', sentences: S, questions: qs, solved: P.n + ' planted ' + (a + b) + ' ' + fl + ', and one snail got a very big lunch!' };
  }

  function dogToys(r) {
    var P = r.pick(PEOPLE), pet = r.pick(['Biscuit', 'Ziggy', 'Milo', 'Bella', 'Rusty']);
    var a = r.int(20, 34), b = r.int(6, Math.min(a - 2, 50 - a)), t = r.int(20, 40), c = r.int(3, 9), d = r.int(2, 12);
    // Balls and bones are never chewed or lost, so questions 1 and 2 have one answer; the chewing is about the dog treats only.
    var S = [
      P.n + ' is tidying the backyard for ' + pet + '.',
      pet + '’s toy box has ' + a + ' tennis balls.',
      pet + ' also has ' + b + ' chew bones.',
      'The treat jar has ' + t + ' dog treats.',
      pet + ' ate ' + c + ' of the treats.',
      d + ' birds sat on the clothesline.'
    ];
    checkStory(S);
    var qs = [
      ask(r, S, { q: 'How many balls and bones does ' + pet + ' have altogether?', need: [1, 2], good: [a, '+', b],
        bads: [[[a, '−', b], 'Altogether means put together, so we add.'], [[a, '+', c], 'The treats ' + pet + ' ate are not balls or bones.']],
        explain: 'Balls and bones together: ' + eqStr([a, '+', b]) + '.', hintClue: 'Find the balls sentence and the bones sentence.', hintSum: 'Altogether means add.' }),
      ask(r, S, { q: 'How many treats are left in the jar?', need: [3, 4], good: [t, '−', c],
        bads: [[[t, '+', c], 'Eaten treats are gone, so we have fewer.'], [[t, '−', b], 'The bones are not treats.']],
        explain: pet + ' ate ' + c + ' treats, so take away: ' + eqStr([t, '−', c]) + '.', hintClue: 'You need the treat jar sentence and the eating sentence.', hintSum: 'Ate means fewer are left.' }),
      ask(r, S, { q: 'How many more balls than bones does ' + pet + ' have?', need: [1, 2], good: [a, '−', b],
        bads: [[[a, '+', b], '"How many more" compares, so take away.'], [[a, '−', c], 'The treats are not bones.']],
        explain: 'Compare balls with bones: ' + eqStr([a, '−', b]) + '.', hintClue: 'Find the sentences about balls and bones.', hintSum: '"How many more" means find the difference.' })
    ];
    return { title: 'The Treat Mystery', template: 'dogToys', sentences: S, questions: qs, solved: pet + ' is the treat gobbler, and ' + P.n + ' has solved the case!' };
  }

  function petShop(r) {
    var P = r.pick(PEOPLE);
    var b = r.int(10, 20), c = r.int(4, 9), a = r.int(b + c + 5, 50), d = r.int(2, 12), e = r.pick([7, 8, 9]);
    var S = [
      P.n + ' helps out at the pet shop on Saturdays.',
      'The shop has ' + a + ' animals in total.',
      b + ' of the animals are rabbits.',
      c + ' of the animals are birds.',
      'The shop sells ' + d + ' bags of pet food.',
      'The shop opens at ' + e + ' o’clock.'
    ];
    checkStory(S);
    var qs = [
      ask(r, S, { q: 'How many animals are NOT rabbits?', need: [1, 2], good: [a, '−', b],
        bads: [[[a, '−', c], 'The birds are not the rabbits.'], [[a, '−', d], 'Pet food is not an animal.']],
        explain: 'Take the rabbits away from all the animals: ' + eqStr([a, '−', b]) + '.', hintClue: 'You need all the animals and the rabbits.', hintSum: '"Not rabbits" means take them away.' }),
      ask(r, S, { q: 'How many rabbits and birds are there together?', need: [2, 3], good: [b, '+', c],
        bads: [[[b, '−', c], '"Together" means we add them up.'], [[b, '+', d], 'Bags of food are not birds.']],
        explain: 'Rabbits and birds together: ' + eqStr([b, '+', c]) + '.', hintClue: 'Find the rabbits sentence and the birds sentence.', hintSum: 'Together means add.' }),
      ask(r, S, { q: 'How many more rabbits than birds are there?', need: [2, 3], good: [b, '−', c],
        bads: [[[b, '+', c], '"How many more" compares, so take away.'], [[b, '−', e], 'The opening time is not a bird number.']],
        explain: 'Compare rabbits with birds: ' + eqStr([b, '−', c]) + '.', hintClue: 'Find the rabbits sentence and the birds sentence.', hintSum: '"How many more" means find the difference.' })
    ];
    return { title: 'The Pet Shop Count', template: 'petShop', sentences: S, questions: qs, solved: P.n + ' counted every rabbit and bird. Well done, detective!' };
  }

  /* ---------- island 1: times and share (2, 3, 4, 5, 10), add and take away within 200, "how many more" (pirates, sea, market) ---------- */
  function pirateCoins(r) {
    var P = r.pick(CAPTAINS);
    var g = r.pick([2, 3, 4, 5]), k = r.pick(TABLES), m = r.pick([2, 3, 4, 5]), q = r.pick(TABLES), T = m * q;
    var x = r.int(6, Math.max(6, T - 3)), d = r.int(6, 19);
    if (T < 12) throw BAD('small share');
    var S = [
      P.n + ' and the crew are counting treasure.',
      'The pirate ship has ' + g + ' treasure chests.',
      'Each chest holds ' + k + ' gold coins.',
      P.n + ' has ' + T + ' coins to share equally between ' + m + ' pirates.',
      'Pirate Jo found ' + x + ' coins on the beach.',
      'The ship’s parrot knows ' + d + ' words.'
    ];
    checkStory(S);
    var qs = [
      ask(r, S, { q: 'How many coins are in all the chests?', need: [1, 2], good: [g, '×', k],
        bads: [[[g, '+', k], 'Every chest holds the same, so we use times.'], [[k, '×', d], 'The parrot’s words are not coins.']],
        explain: g + ' chests with ' + k + ' in each: ' + eqStr([g, '×', k]) + '.', hintClue: 'Find how many chests and how many in each.', hintSum: 'Equal groups: use times.' }),
      ask(r, S, { q: 'How many coins does each pirate get?', need: [3], good: [T, '÷', m],
        bads: [[[T, '−', m], 'Sharing equally means dividing, not taking away.'], [[T, '+', m], 'Sharing splits things up, so the number gets smaller.']],
        explain: 'Share ' + T + ' equally between ' + m + ': ' + eqStr([T, '÷', m]) + '.', hintClue: 'One sentence has the coins and the pirates.', hintSum: 'Sharing equally means divide.' }),
      ask(r, S, { q: 'How many more coins did ' + P.n + ' have to share than Jo found?', need: [3, 4], good: [T, '−', x],
        bads: [[[T, '+', x], '"How many more" compares, so take away.'], [[T, '−', d], 'The parrot’s words are not coins.']],
        explain: 'Compare the two piles: ' + eqStr([T, '−', x]) + '.', hintClue: 'Find the captain’s coins and Jo’s coins.', hintSum: '"How many more" means find the difference.' })
    ];
    return { title: 'The Pirate Puzzle', template: 'pirateCoins', sentences: S, questions: qs, solved: P.n + ' counted every coin, and the parrot is still talking!' };
  }

  function marketStall(r) {
    var P = r.pick(PEOPLE), fr = r.pick(['apples', 'oranges', 'mangoes', 'pears']);
    var k = r.pick(TABLES), g = r.pick([2, 3, 4, 5]), z = r.pick([2, 3, 4]), A = k * z;
    var y1 = r.int(30, 99), y2 = r.int(30, 99);
    if (y1 === y2) throw BAD('same sales');
    var lo = Math.min(y1, y2), hi = Math.max(y1, y2);
    var days = y2 > y1 ? ['Saturday', 'Friday'] : ['Friday', 'Saturday'];
    var S = [
      P.n + ' runs a fruit stall at the harbour market.',
      P.He + ' puts ' + k + ' ' + fr + ' in each bag.',
      'There are ' + g + ' bags on the stall table.',
      'A crate holds ' + A + ' ' + fr + '.',
      'On Friday the stall sold ' + y1 + ' pieces of fruit.',
      'On Saturday it sold ' + y2 + ' pieces of fruit.'
    ];
    checkStory(S);
    var qs = [
      ask(r, S, { q: 'How many ' + fr + ' are in the bags on the table?', need: [1, 2], good: [g, '×', k],
        bads: [[[g, '+', k], 'Every bag holds the same, so we use times.'], [[g, '×', A], 'The crate is not a bag on the table.']],
        explain: g + ' bags with ' + k + ' in each: ' + eqStr([g, '×', k]) + '.', hintClue: 'Find how many in each bag and how many bags.', hintSum: 'Equal groups: use times.' }),
      ask(r, S, { q: 'How many more pieces were sold on ' + days[0] + ' than ' + days[1] + '?', need: [4, 5], good: [hi, '−', lo],
        bads: [[[hi, '+', lo], '"How many more" compares, so take away.'], [[hi, '−', k], 'The bag size is not about sales.']],
        explain: 'Compare the two days: ' + eqStr([hi, '−', lo]) + '.', hintClue: 'Find the Friday and Saturday sentences.', hintSum: '"How many more" means find the difference.' }),
      ask(r, S, { q: 'How many bags can ' + P.he + ' fill from the crate?', need: [1, 3], good: [A, '÷', k],
        bads: [[[A, '−', k], 'Filling bags means making equal groups, so we divide.'], [[A, '+', k], 'Filling bags uses fruit up, so it cannot get bigger.']],
        explain: A + ' in bags of ' + k + ': ' + eqStr([A, '÷', k]) + '.', hintClue: 'You need the crate sentence and the bag sentence.', hintSum: 'Groups of the same size: use divide.' })
    ];
    return { title: 'The Market Mix-up', template: 'marketStall', sentences: S, questions: qs, solved: P.n + ' sold lots of fruit and counted every bag. Great work!' };
  }

  function seaShells(r) {
    var P = r.pick(PEOPLE);
    var a = r.int(30, 99), b = r.int(30, 99), m = r.pick([2, 3, 4, 5]), q = r.pick(TABLES), S0 = m * q, d = r.int(6, 19), e = r.int(6, 19);
    if (a === b) throw BAD('same days');
    var big = Math.max(a, b), small = Math.min(a, b);
    var days = a > b ? ['Monday', 'Tuesday'] : ['Tuesday', 'Monday'];
    var S = [
      P.n + ' spends the holidays collecting shells.',
      'On Monday ' + P.he + ' found ' + a + ' shells.',
      'On Tuesday ' + P.he + ' found ' + b + ' shells.',
      P.He + ' puts ' + S0 + ' pink shells equally into ' + m + ' jars.',
      d + ' seagulls sat on the old pier.',
      'The beach hut is ' + e + ' steps from the water.'
    ];
    checkStory(S);
    var qs = [
      ask(r, S, { q: 'How many shells did ' + P.n + ' find on the two days?', need: [1, 2], good: [a, '+', b],
        bads: [[[big, '−', small], 'Both days together means we add.'], [[a, '+', d], 'The seagulls are not shells.']],
        explain: 'Monday and Tuesday together: ' + eqStr([a, '+', b]) + '.', hintClue: 'Find the Monday sentence and the Tuesday sentence.', hintSum: 'Both days together means add.' }),
      ask(r, S, { q: 'How many pink shells go in each jar?', need: [3], good: [S0, '÷', m],
        bads: [[[S0, '−', m], 'Putting shells equally in jars means dividing.'], [[S0, '+', m], 'Sharing splits things up, so the number gets smaller.']],
        explain: 'Share ' + S0 + ' equally into ' + m + ' jars: ' + eqStr([S0, '÷', m]) + '.', hintClue: 'One sentence has the pink shells and the jars.', hintSum: 'Sharing equally means divide.' }),
      ask(r, S, { q: 'How many more shells did ' + P.n + ' find on ' + days[0] + ' than ' + days[1] + '?', need: [1, 2], good: [big, '−', small],
        bads: [[[big, '+', small], '"How many more" compares, so take away.'], [[big, '−', e], 'The steps are not shells.']],
        explain: 'Compare the two days: ' + eqStr([big, '−', small]) + '.', hintClue: 'Find the Monday sentence and the Tuesday sentence.', hintSum: '"How many more" means find the difference.' })
    ];
    return { title: 'The Shell Search', template: 'seaShells', sentences: S, questions: qs, solved: P.n + ' found lots of shells, and the seagulls saw nothing!' };
  }

  /* ---------- island 2: two-step problems (space, rockets, robots) ---------- */
  function rocketSnacks(r) {
    var P = r.pick(PEOPLE);
    var g = r.int(2, 5), k = r.int(3, 9), x = r.int(5, Math.max(5, g * k - 3)), W = r.int(g * k + 15, 95), d = r.int(3, 19);
    // The friend's bag comes from the kitchen, not the supply room, so "left in the supply room" has one answer.
    var S = [
      'Cadet ' + P.n + ' is packing snacks for a rocket trip.',
      'The supply room has ' + W + ' space snacks.',
      P.n + ' fills ' + g + ' boxes from the supply room.',
      'Each box holds ' + k + ' snacks.',
      P.His + ' friend packs ' + x + ' snacks from the kitchen in a bag.',
      'The trip to Mars takes ' + d + ' days.'
    ];
    checkStory(S);
    var packed = [g, '×', k, '+', x], pk = steps(packed), left = [W, '−', g, '×', k], lf = steps(left), more = [g, '×', k, '−', x], mr = steps(more);
    var qs = [
      ask(r, S, { q: 'How many snacks are packed altogether, in the boxes and the bag?', need: [2, 3, 4], good: packed,
        bads: [[[g, '×', k, '−', x], 'The bag adds more snacks, so the total grows.'], [[g, '×', k, '+', d], 'Days are not snacks.']],
        explain: 'Boxes first: ' + pk[0] + '. Then add the bag: ' + pk[1] + '.', hintClue: 'You need the boxes, the snacks in each box and the bag.', hintSum: 'Do the boxes with times, then add the bag.' }),
      ask(r, S, { q: 'How many snacks are left in the supply room after the boxes are filled?', need: [1, 2, 3], good: [W, '−', g, '×', k],
        bads: [[[W, '−', g, '−', k], 'Each box holds the same number, so use times for the boxes.'], [[W, '−', g, '×', x], 'The bag number is not the number in each box.']],
        explain: 'Boxes first: ' + lf[0] + '. Then take them away: ' + lf[1] + '.', hintClue: 'You need the supply room, the boxes and the snacks in each box.', hintSum: 'Boxes first (times), then take them away from the supply room.' }),
      ask(r, S, { q: 'How many more snacks are in the boxes than in the bag?', need: [2, 3, 4], good: [g, '×', k, '−', x],
        bads: [[[g, '×', k, '+', x], '"How many more" compares, so take away.'], [[g, '×', x, '−', k], 'The bag is one bag, not the number of boxes.']],
        explain: 'Boxes first: ' + mr[0] + '. Then compare with the bag: ' + mr[1] + '.', hintClue: 'You need the boxes, the snacks in each box and the bag.', hintSum: 'Do the boxes with times, then take away the bag.' })
    ];
    return { title: 'The Snack Mystery', template: 'rocketSnacks', sentences: S, questions: qs, solved: 'Cadet ' + P.n + ' counted every snack. The rocket is ready!' };
  }

  function robotArms(r) {
    var m = r.pick([2, 3, 4, 5]), q = r.int(4, 9), T = m * q, n = r.int(q + 2, q + 6), z = r.int(2, 5), x = r.int(3, 9), d = r.int(2, 19);
    if (z * x - m < 2) throw BAD('too few eyes');
    // Arms and eyes are separate stock, so no fact changes the number used in another question.
    var S = [
      'Planet Zog has a busy robot workshop.',
      'The workshop shares ' + T + ' robot arms equally between ' + m + ' robots.',
      'Each robot needs ' + n + ' arms to be finished.',
      'The shelf has ' + z + ' boxes with ' + x + ' robot eyes in each.',
      'The workshop is on level ' + d + '.'
    ];
    checkStory(S);
    var e1 = steps([n, '−', T, '÷', m]), e2 = steps([z, '×', x, '−', m]), e3 = steps([m, '×', n, '−', T]);
    var qs = [
      ask(r, S, { q: 'How many more arms does each robot still need?', need: [1, 2], good: [n, '−', T, '÷', m],
        bads: [[[m, '×', n, '−', T], 'That is for all the robots, but the question asks about each one.'], [[n, '+', T, '÷', m], 'Still needs means how many are missing, so take away.']],
        explain: 'Share first: ' + e1[0] + '. Then take that from what each robot needs: ' + e1[1] + '.', hintClue: 'You need the arms and robots, and what each robot needs.', hintSum: 'Share the arms first, then take that from what each robot needs.' }),
      ask(r, S, { q: 'How many robot eyes are left on the shelf if each robot takes one?', need: [1, 3], good: [z, '×', x, '−', m],
        bads: [[[z, '+', x, '−', m], 'Every box holds the same, so use times for the boxes.'], [[z, '×', x, '+', m], 'The robots take eyes away, so the number gets smaller.']],
        explain: 'All the eyes first: ' + e2[0] + '. Then the robots take some: ' + e2[1] + '.', hintClue: 'You need the boxes of eyes and the number of robots.', hintSum: 'Boxes with times, then take away one eye for each robot.' }),
      ask(r, S, { q: 'How many more arms are needed for all the robots to be finished?', need: [1, 2], good: [m, '×', n, '−', T],
        bads: [[[m, '×', n, '−', x], 'The eyes are not arms.'], [[m, '×', n, '+', T], 'The arms already made are not needed, so take them away.']],
        explain: 'All the arms needed first: ' + e3[0] + '. Then take the arms made: ' + e3[1] + '.', hintClue: 'You need the arms made, the robots and what each robot needs.', hintSum: 'Robots times arms each, then take away the arms made.' })
    ];
    return { title: 'The Robot Riddle', template: 'robotArms', sentences: S, questions: qs, solved: 'Every robot has a plan. Well done, detective!' };
  }

  function moonRocks(r) {
    var P = r.pick(PEOPLE);
    var g = r.int(2, 5), k = r.int(3, 9), w = r.int(5, Math.max(5, g * k - 3)), x = r.int(10, 30), y = r.int(3, Math.min(9, x - 2)), z = r.int(3, 12);
    if (w >= g * k) throw BAD('buggy too full');
    // Three separate piles: the sacks, the buggy seat and the pocket. Only the pocket changes, and only question 3 is about it.
    var S = [
      'Astronaut ' + P.n + ' is on a moon walk.',
      P.n + ' puts ' + k + ' moon rocks in each of ' + g + ' sacks.',
      P.His + ' moon buggy carries ' + w + ' rocks on its seat.',
      P.He + ' has ' + x + ' rocks in ' + P.his + ' pocket.',
      P.He + ' gives ' + y + ' rocks from ' + P.his + ' pocket to a museum.',
      P.He + ' finds ' + z + ' more rocks and puts them in ' + P.his + ' pocket.'
    ];
    checkStory(S);
    var m1 = steps([g, '×', k, '+', w]), m2 = steps([g, '×', k, '−', w]);
    var qs = [
      ask(r, S, { q: 'How many rocks are in the sacks and on the buggy seat altogether?', need: [1, 2], good: [g, '×', k, '+', w],
        bads: [[[g, '+', k, '+', w], 'Every sack holds the same, so use times for the sacks.'], [[g, '×', k, '+', x], 'The pocket is not on the buggy seat.']],
        explain: 'Sacks first: ' + m1[0] + '. Then add the buggy seat: ' + m1[1] + '.', hintClue: 'You need the sacks, the rocks in each sack and the buggy seat.', hintSum: 'Do the sacks with times, then add the buggy seat.' }),
      ask(r, S, { q: 'How many more rocks are in the sacks than on the buggy seat?', need: [1, 2], good: [g, '×', k, '−', w],
        bads: [[[g, '×', k, '+', w], '"How many more" compares, so take away.'], [[g, '×', k, '−', y], 'The museum gift is not on the buggy seat.']],
        explain: 'Sacks first: ' + m2[0] + '. Then compare with the buggy seat: ' + m2[1] + '.', hintClue: 'You need the sacks, the rocks in each sack and the buggy seat.', hintSum: 'Do the sacks with times, then take away the buggy seat.' }),
      ask(r, S, { q: 'How many rocks are in the pocket after the gift and the new find?', need: [3, 4, 5], good: [x, '−', y, '+', z],
        bads: [[[x, '−', y, '−', z], 'Finding rocks makes the pocket fuller, so we add.'], [[x, '+', y, '+', z], 'Giving rocks away makes the pocket emptier.']],
        explain: 'Give some away, then find some: ' + eqStr([x, '−', y, '+', z]) + '.', hintClue: 'You need the pocket, the gift and the new find.', hintSum: 'Take away the gift, then add the find.' })
    ];
    return { title: 'The Moon Rock Case', template: 'moonRocks', sentences: S, questions: qs, solved: 'Astronaut ' + P.n + ' knows where every rock went!' };
  }

  var ISLAND_TEMPLATES = [
    [garden, dogToys, petShop],
    [pirateCoins, marketStall, seaShells],
    [rocketSnacks, robotArms, moonRocks]
  ];

  function maker(island) {
    return function make(rng) {
      var list = ISLAND_TEMPLATES[island], tpl = rng.pick(list), lastErr = null;
      for (var tries = 0; tries < 80; tries++) {
        try { return tpl(rng); } catch (e) { if (!e.isBad) throw e; lastErr = e; }
      }
      throw lastErr;
    };
  }

  SQ.rounds.detective[0] = { id: 'detective-0', title: 'The Backyard Mystery', make: maker(0) };
  SQ.rounds.detective[1] = { id: 'detective-1', title: 'The Pirate Puzzle', make: maker(1) };
  SQ.rounds.detective[2] = { id: 'detective-2', title: 'The Rocket Riddle', make: maker(2) };

  /* ---------- the game ---------- */
  function readText(round, qi) { return round.sentences.join(' ') + ' ' + round.questions[qi].q; }
  // Every string a child can have read to them (and the hint and explanation text), for tests/speech.test.mjs.
  function speechStrings(round) {
    var out = [round.solved];
    round.questions.forEach(function (q, i) { out.push(readText(round, i), q.q, q.explain, q.hintClue, q.hintSum); q.options.forEach(function (o) { out.push(o); }); q.whyNot.forEach(function (w) { if (w) out.push(w); }); });
    return out;
  }

  SQ.registerGame('detective', {
    speechStrings: speechStrings,
    mount: function (root, round, api) {
      var el = SQ.ui.el;
      var timers = [], dead = false;
      function later(fn, ms) { var t = setTimeout(function () { if (!dead) fn(); }, ms); timers.push(t); return t; }

      var qi = 0, mistakes = 0, doneN = 0, qMiss = 0, sMiss = 0;
      var phase = 'clues'; // 'clues' -> 'sum' -> 'right'
      var foundN = 0, q = null;
      var rows = [], optBtns = [];

      var qText = el('div', { class: 'dt-q', text: '' });
      var bubble = el('div', 'dt-bubble panel anim-fade-in', [qText]);
      var fox = el('div', 'dt-fox', [el('span', { class: 'dt-fox-face', text: '🦊' }), el('span', { class: 'dt-glass', text: '🔍' })]);
      var stepText = el('div', { class: 'dt-step', text: '' });
      var cluesChip = el('div', { class: 'chip dt-clues', text: '' });
      var stepHead = el('div', 'dt-stephead', [stepText, cluesChip]);
      var instr = el('p', { class: 'dt-instr', text: 'Tap the sentences with the numbers you need.' });
      var optsBox = el('div', { class: 'dt-opts', hidden: true });
      var hint = el('div', { class: 'dt-hint', hidden: true });
      var explain = el('div', { class: 'dt-explain panel anim-fade-in', hidden: true });
      var solvedBox = el('div', { class: 'dt-solved panel anim-fade-in', hidden: true });
      var readBtn = SQ.ui.readButton(function () { return readText(round, qi); });
      readBtn.setAttribute('aria-label', 'Read it to me');
      var nextBtn = el('button', { class: 'btn btn-primary dt-next', type: 'button', hidden: true, dataset: { act: 'dt-next' }, onClick: onNext, text: 'Next ▶' });

      var list = SQ.ui.scroller(el('div', 'dt-list'));
      var story = el('div', 'dt-story panel panel-soft' + (round.sentences.length > 5 ? ' is-dense' : ''), [list]);
      round.sentences.forEach(function (s, i) {
        var row = el('button', { class: 'dt-row story-text', type: 'button', dataset: { i: i }, onClick: function () { onRow(i); } }, [el('span', { class: 'dt-row-text', text: s })]);
        rows.push(row);
        list.appendChild(row);
      });

      var side = el('div', 'dt-side', [
        el('div', 'dt-pipwrap', [fox, bubble]),
        stepHead,
        instr, optsBox, hint, explain, solvedBox,
        el('div', 'dt-actions', [readBtn, nextBtn])
      ]);
      var dtRoot = el('div', 'dt', [story, side]);
      root.appendChild(dtRoot);

      function setStep(n) {
        stepText.textContent = n === 1 ? 'Step 1: Find the clues' : 'Step 2: Which sum solves it?';
      }
      function refreshClues() { cluesChip.textContent = 'Clues: ' + foundN + ' / ' + q.need.length + (foundN === q.need.length ? ' ✔' : ''); }
      function showHint(text) {
        hint.hidden = false; hint.textContent = '💡 ' + text;
        hint.classList.remove('anim-fade-in'); void hint.offsetWidth; hint.classList.add('anim-fade-in');
      }

      function showQuestion() {
        q = round.questions[qi];
        dtRoot.classList.remove('is-right');
        phase = 'clues'; qMiss = 0; sMiss = 0; foundN = 0;
        qText.textContent = q.q;
        setStep(1); refreshClues(); stepHead.hidden = false;
        instr.hidden = false; hint.hidden = true; hint.textContent = '';
        explain.hidden = true; optsBox.hidden = true; optsBox.innerHTML = ''; optBtns = [];
        nextBtn.hidden = true;
        rows.forEach(function (r) {
          r.className = 'dt-row story-text';
          var mk = r.querySelector('.dt-mark'); if (mk) r.removeChild(mk);
        });
        bubble.classList.remove('anim-fade-in'); void bubble.offsetWidth; bubble.classList.add('anim-fade-in');
      }

      function openSum() {
        phase = 'sum';
        setStep(2);
        instr.hidden = true; hint.hidden = true;
        optsBox.hidden = false; optsBox.innerHTML = ''; optBtns = [];
        q.options.forEach(function (text, o) {
          // a two-step option may wrap, but only after the comma
          var cut = text.indexOf(', then ');
          var kids = cut < 0 ? text : el('span', { class: 'dt-opt-text' }, [el('span', { class: 'dt-opt-part', text: text.slice(0, cut + 1) }), ' ', el('span', { class: 'dt-opt-part', text: text.slice(cut + 2) })]);
          var b = el('button', { class: 'dt-opt' + (cut < 0 ? '' : ' is-two'), type: 'button', dataset: { o: o }, onClick: function () { onOpt(o); } }, kids);
          optBtns.push(b); optsBox.appendChild(b);
        });
      }

      function onRow(i) {
        if (dead || phase !== 'clues') return;
        var row = rows[i];
        if (row.classList.contains('is-found') || row.classList.contains('is-tried')) return;
        if (q.need.indexOf(i) >= 0) {
          row.classList.add('is-found');
          row.appendChild(el('span', { class: 'dt-mark', text: '✔' }));
          foundN++; refreshClues();
          hint.hidden = true;
          if (foundN === q.need.length) {
            api.sfx('right');
            phase = 'wait';
            later(openSum, 650);
          } else api.sfx('tap');
        } else {
          mistakes++; qMiss++;
          row.classList.add('is-tried');
          row.classList.remove('anim-shake'); void row.offsetWidth; row.classList.add('anim-shake');
          api.sfx('wrong');
          var hasNum = /\d/.test(round.sentences[i]);
          api.nudge(qMiss === 1 ? (hasNum ? 'We do not need that number for this question.' : 'That sentence has no numbers. Look for numbers!') : q.hintClue, qMiss === 1 ? undefined : { inline: true });
          showHint(q.hintClue);
        }
      }

      function onOpt(o) {
        if (dead || phase !== 'sum') return;
        var b = optBtns[o];
        if (b.classList.contains('is-tried')) return;
        if (o === q.answer) {
          phase = 'right'; dtRoot.classList.add('is-right');
          b.classList.add('is-right');
          b.appendChild(el('span', { class: 'dt-tick', text: '✔' }));
          optBtns.forEach(function (x, n) { if (n !== o) x.classList.add('is-dim'); });
          api.sfx('right');
          doneN++;
          api.setProgress(doneN, round.questions.length, 'questions');
          hint.hidden = true;
          explain.hidden = false; explain.textContent = q.explain;
          explain.classList.remove('anim-fade-in'); void explain.offsetWidth; explain.classList.add('anim-fade-in');
          if (doneN >= round.questions.length) {
            readBtn.hidden = true; nextBtn.hidden = true; stepHead.hidden = true;
            solvedBox.hidden = false; solvedBox.innerHTML = '';
            solvedBox.appendChild(el('div', { class: 'dt-case', text: 'Case solved! 🎉' }));
            solvedBox.appendChild(el('div', { class: 'dt-solved-line', text: round.solved }));
            later(function () { api.complete({ mistakes: mistakes }); }, 3200);
          } else {
            nextBtn.hidden = false;
          }
        } else {
          mistakes++; sMiss++;
          b.classList.add('is-tried');
          b.classList.remove('anim-shake'); void b.offsetWidth; b.classList.add('anim-shake');
          api.sfx('wrong');
          api.nudge(q.whyNot[o], { inline: true });   // showHint below prints the same line under the options
          showHint(q.whyNot[o] + (sMiss >= 2 ? ' ' + q.hintSum : ''));
        }
      }

      function onNext() {
        if (dead || phase !== 'right') return;
        api.sfx('tap');
        qi++;
        showQuestion();
      }

      api.setProgress(0, round.questions.length, 'questions');
      showQuestion();

      return function cleanup() {
        dead = true;
        timers.forEach(clearTimeout);
        SQ.speech.stop();
      };
    }
  });
})();
