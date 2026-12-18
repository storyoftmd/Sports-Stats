// The running record of the esports soccer picks. Each pick is kept as it stood at kickoff, then graded from the final score.
// Saved only in this browser (localStorage), so it covers the matches this device had on screen before they started.
const KEY = 'courtside-edge.eso.record.v1', KEEP = 1500, GIVE_UP = 4 * 864e5;
export const STAKE = 10;

export function loadRecord() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } }
function store(rec) {
  Object.values(rec).sort((a, b) => b.t - a.t).slice(KEEP).forEach(r => delete rec[r.id]);
  try { localStorage.setItem(KEY, JSON.stringify(rec)); } catch { }
}

// items: [{ m, r }] from the picks page. Only before kickoff, so the last version seen is the one that counts.
export function rememberPicks(items) {
  const now = Date.now(), open = items.filter(({ m, r }) => r?.chance && r.line === m.line && m.start > now);
  if (!open.length) return;
  const rec = loadRecord();
  for (const { m, r } of open) rec[m.id] = { id: m.id, t: m.start, fmt: m.fmt, a: m.a.nick, b: m.b.nick, line: m.line, over: r.over, chance: +r.chance.toFixed(2),
    dec: r.dec, skip: r.skip, book: +r.book.toFixed(3), bookDec: r.bookDec };
  store(rec);
}

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
export const waiting = rec => Object.values(rec).filter(r => !r.res && r.t < Date.now() - 12 * 6e4);

// findGames(nick, fmt, opponent) → that player's finished games. Returns true when something was graded.
export async function gradeRecord(findGames, pool) {
  const todo = waiting(loadRecord()).sort((a, b) => b.t - a.t).slice(0, 40), done = {};
  await pool(todo, 3, async r => {
    const games = await findGames(r.a, r.fmt, r.b).catch(() => null);
    if (!games) return;
    const g = games.filter(x => same(x.opp, r.b) && Math.abs(x.t - r.t) < 10 * 6e4).sort((x, y) => Math.abs(x.t - r.t) - Math.abs(y.t - r.t))[0];
    if (g) done[r.id] = { ga: g.gf, gb: g.ga, res: g.total === r.line ? 'void' : (g.total > r.line) === r.over ? 'hit' : 'miss' };
    else if (Date.now() - r.t > GIVE_UP) done[r.id] = { res: 'void' };   // never played, or no result published
  });
  if (!Object.keys(done).length) return false;
  const rec = loadRecord();   // read again: picks may have been added meanwhile
  for (const id in done) if (rec[id]) Object.assign(rec[id], done[id]);
  store(rec);
  return true;
}

// Hits, misses and profit on a flat stake for a list of graded picks.
export function tally(list) {
  const n = list.length, won = list.filter(r => r.res === 'hit');
  return { n, hit: won.length, miss: n - won.length, pct: n ? won.length / n : NaN, profit: won.reduce((t, r) => t + STAKE * (r.dec - 1), 0) - STAKE * (n - won.length) };
}
// The same matches, taking whichever side Island Luck's price favoured.
export function bookTally(list) {
  return tally(list.map(r => ({ dec: r.bookDec, res: ((r.book >= 0.5) === r.over) === (r.res === 'hit') ? 'hit' : 'miss' })));
}
