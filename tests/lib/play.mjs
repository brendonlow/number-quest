// Perfect-play helpers for the five Number Quest games, shared by full.test.mjs and fit.test.mjs. Each solver plays the round that is
// currently open through the real UI (mouse taps, touch drags), reading the answers from SQ.debug.round. It stops once the last move
// is made; the game then ends the round (result overlay) by itself.
import { sleep } from './harness.mjs';

// Fewest coins that make `price` (the same answer the game checks for on island 2).
export function coinPlan(price, coins) {
  const best = [0], pick = [0];
  for (let p = 1; p <= price; p++) { best[p] = Infinity; for (const c of coins) if (c <= p && best[p - c] + 1 < best[p]) { best[p] = best[p - c] + 1; pick[p] = c; } }
  const out = []; for (let p = price; p > 0; p -= pick[p]) out.push(pick[p]);
  return out.sort((a, b) => b - a);
}
export const unlockedOf = (tr) => tr.cards.map((_, k) => k).filter((k) => !tr.locked.includes(k));
export const getRound = (h) => h.evalJs(`JSON.parse(JSON.stringify(SQ.debug.round))`);

export function makeSolvers(h) {
  const { click, dragSel, evalJs, wait } = h;
  const coinSel = (c) => `.bd-stack .bd-coin[data-cents="${c}"]`;
  return {
    async detective(r) {
      for (let qi = 0; qi < r.questions.length; qi++) {
        const q = r.questions[qi];
        for (const n of q.need) await click(`.dt-row[data-i="${n}"]`);
        await wait(`document.querySelectorAll('.dt-opt').length===3`, 'detective options');
        await click(`.dt-opt[data-o="${q.answer}"]`);
        if (qi < r.questions.length - 1) await click('[data-act="dt-next"]');
      }
    },
    async pages(r) {
      for (let pi = 0; pi < r.pages.length; pi++) {
        await click(`.pg-opt[data-i="${r.pages[pi].answer}"]`);
        await wait(`!document.querySelector('.pg-next').hidden`, 'pages next');
        await sleep(300);
        await click('[data-act="pg-next"]');
      }
    },
    async whoops(r) {
      for (let i = 0; i < r.lines.length; i++) {
        const l = r.lines[i];
        if (!l.wrong) continue;
        await click(`.wr-line[data-i="${i}"]`);
        await click('.wr-opt', l.right);
      }
    },
    async train(r) {
      for (let t = 0; t < r.trains.length; t++) {
        await wait(`document.querySelector('.nt-wrap')?.dataset.ready==='1' && SQ.debug.trainState().train===${t}`, 'train ' + (t + 1) + ' ready', 14000);
        for (const k of unlockedOf(r.trains[t])) await dragSel(`.nt-card[data-card="${k}"]`, `.nt-slot[data-car="${k}"]`);
        if (t < r.trains.length - 1) await wait(`SQ.debug.trainState().train===${t + 1}`, 'next train', 12000);
      }
    },
    async build(r) {
      for (let j = 0; j < r.jobs.length; j++) {
        const job = r.jobs[j];
        if (job.kind === 'pay') for (const c of coinPlan(job.price, job.coins)) await dragSel(coinSel(c), '.bd-counter');
        else if (job.kind === 'share') for (let g = 0; g < job.groups; g++) for (let k = 0; k < job.perGroup; k++) await dragSel('.bd-items-tray .bd-token', `.bd-plate[data-zone="${g}"]`);
        else for (let k = 0; k < job.need; k++) {
          const idx = await evalJs(`[...document.querySelectorAll('.bd-space')].findIndex(s=>!s.querySelector('.bd-piece'))`);
          await dragSel('.bd-pile', `.bd-space[data-space="${idx}"]`);
        }
        await click('[data-act="check"]', undefined, 300);
        await wait(`!document.querySelector('[data-act="next"]').hidden`, 'build next');
        await click('[data-act="next"]', undefined, 350);
      }
    }
  };
}

// A deliberately wrong first move, so a nudge appears (used to abandon a round mid-way). Returns once something is on screen.
export function makeAbandoners(h) {
  const { click, dragSel, evalJs } = h;
  return {
    async detective(r) { const q = r.questions[0]; const w = r.sentences.map((_, n) => n).find((n) => !q.need.includes(n)); await click(`.dt-row[data-i="${w}"]`); await click(`.dt-row[data-i="${q.need[0]}"]`); },
    async pages(r) { const p = r.pages[0]; await click(`.pg-opt[data-i="${[0, 1, 2].find((i) => i !== p.answer)}"]`); },
    async whoops(r) { const w = r.lines.findIndex((l) => l.wrong), x = r.lines.findIndex((l) => !l.wrong); await click(`.wr-line[data-i="${w}"]`); await click(`.wr-line[data-i="${x}"]`); },
    async train(r) {
      await h.wait(`document.querySelector('.nt-wrap')?.dataset.ready==='1'`, 'train ready', 14000);
      const k = unlockedOf(r.trains[0])[0];
      await dragSel(`.nt-card[data-card="${k}"]`, `.nt-slot[data-car="${k}"]`);
    },
    async build(r) { const job = r.jobs[0]; await dragSel(`.bd-stack .bd-coin[data-cents="${job.coins[0]}"]`, '.bd-counter'); await click('[data-act="check"]', undefined, 300); }
  };
}
