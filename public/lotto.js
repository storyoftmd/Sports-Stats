// Courtside Edge: Lotto tickets for both Parlay Builders.
// A lotto ticket is a long-odds parlay that still has a real shot: every leg has a solid chance on its own (rated 55-82),
// and enough of them are stacked to pay roughly 8x to 25x the stake (about +700 to +2400).
// With Island Luck odds, legs the book pays more on than our stats expect go first.
// Callers pass legs all priced the same way (all Island Luck, or all our own fair odds) so the shown odds match the build.

export const LOTTO = { minRating: 55, maxRating: 82, minDec: 8, maxDec: 25, minLegs: 3, maxLegs: 8, tickets: 5 };

// cands: legs, each { p, rating, il?: { dec, edge }, score, key (player:stat), player, game }
// One leg per player on a ticket. Returns up to 5 tickets { legs, chance, dec, ilDec }, best legs first, no leg used twice.
export function lottoBuild(cands) {
  // Chance per leg = its rating (with Island Luck on, half our stats and half the book's view), the same on both sports.
  const pr = l => l.rating / 100;
  const legDec = l => l.il?.dec || 1 / pr(l);
  const list = cands.filter(l => l.rating >= LOTTO.minRating && l.rating <= LOTTO.maxRating && legDec(l) > 1.15)
    .sort((a, b) => b.score - a.score);
  const nGames = new Set(list.map(l => l.game)).size || 1;
  const perGameCap = Math.max(2, Math.ceil(6 / nGames));   // spread across games; a one-game night allows more from that game
  const used = new Set(), out = [];
  for (let k = 0; k < LOTTO.tickets; k++) {
    const pick = [], perGame = {};
    let dec = 1;
    for (const l of list) {
      if (dec >= LOTTO.minDec && pick.length >= LOTTO.minLegs) break;
      if (pick.length === LOTTO.maxLegs) break;
      if (used.has(l.key) || (perGame[l.game] || 0) >= perGameCap || pick.some(q => q.player === l.player)) continue;
      if (dec * legDec(l) > LOTTO.maxDec) continue;   // would overshoot into a true longshot: try a shorter leg
      pick.push(l); dec *= legDec(l); perGame[l.game] = (perGame[l.game] || 0) + 1;
    }
    if (dec < LOTTO.minDec || pick.length < LOTTO.minLegs) break;
    pick.forEach(l => used.add(l.key));
    out.push({ legs: pick, chance: pick.reduce((s, l) => s * pr(l), 1), dec: pick.reduce((s, l) => s / pr(l), 1),
      ilDec: pick.every(l => l.il) ? pick.reduce((s, l) => s * l.il.dec, 1) : null });
  }
  return out;
}

// "1 in 12" style chance for a ticket.
export const oneIn = c => `1 in ${Math.max(2, Math.round(1 / Math.max(c, 0.001)))}`;

export const lottoNote = (useIL) => `<p class="muted pb-lotto-note"><b>Lotto tickets:</b> long odds with a real shot. Every leg is rated ${LOTTO.minRating}–${LOTTO.maxRating}
  on its own (a better-than-even chance), stacked until the ticket pays about ${LOTTO.minDec}× to ${LOTTO.maxDec}× your stake. Each ticket shows its estimated chance ("1 in 8").
  ${useIL ? 'Legs Island Luck pays more on than our stats expect go first. ' : ''}Expect most to miss: play small. For research, not betting advice. Bet responsibly. 21+.</p>`;
