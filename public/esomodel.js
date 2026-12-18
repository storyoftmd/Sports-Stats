// The numbers behind the esports soccer over/under picks. No page code here, so it can be tested on its own.
// Expected goals: each player's scoring and conceding over recent games (same format only), compared with the format's
// average and pulled toward it when there are few games; then blended with how these two have scored against each other.

// Average total goals per format, and the settings below, come from 6,068 finished Esports Battle matches (12 to 18 Dec 2026).
// Checked by predicting each match from earlier ones only. See the README for how often each chance level really hit.
export const FORMATS = {
  '2x4': { name: '2x4 min', mu: 5.86 },
  '2x6': { name: '2x6 min', mu: 8.63 },
};
export const MODEL = { games: 40, shrink: 25, h2hGames: 12, h2hWeight: 30, minGames: 8 };

export const formatOf = name => /volta/i.test(name) ? 'volta' : /2\s*x\s*6/i.test(name) ? '2x6' : '2x4';

// a, b: each player's recent games, newest first: [{ gf, ga }]. meets: totals when they met, newest first.
export function expectedGoals(a, b, meets, fmt) {
  const h = FORMATS[fmt].mu / 2, K = MODEL.shrink;
  const rate = (list, k) => { const g = list.slice(0, MODEL.games); return (g.reduce((t, x) => t + x[k], 0) + K * h) / (g.length + K) / h; };
  const ga = h * rate(a, 'gf') * rate(b, 'ga'), gb = h * rate(b, 'gf') * rate(a, 'ga');
  const m = meets.slice(0, MODEL.h2hGames), base = ga + gb;
  const total = (base * MODEL.h2hWeight + m.reduce((t, x) => t + x, 0)) / (MODEL.h2hWeight + m.length);
  return { base, total, a: ga * total / base, b: gb * total / base };
}

// Chance of more than `line` goals, when `mean` are expected (Poisson).
export function chanceOver(mean, line) {
  let p = Math.exp(-mean), sum = 0;
  for (let k = 0; k <= Math.floor(line); k++) { sum += p; p *= mean / (k + 1); }
  return 1 - sum;
}

// The book's own view of the over, with its margin taken out.
export const bookOver = (over, under) => (1 / over) / (1 / over + 1 / under);
