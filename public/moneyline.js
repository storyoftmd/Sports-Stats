// Moneyline picks for the Parlay Builder (NBA and NFL): who wins each game, how sure we are, and why.
// Each game's chance blends three independent reads:
//   1. Island Luck's moneyline price, with its margin taken out (what the market thinks),
//   2. ESPN's matchup predictor,
//   3. our own read of the two teams: season record, home / road record, last 5 games (wins and margins),
//      rest (back-to-backs, short weeks, byes), key injuries (team leaders out) and home advantage.
// Every pick carries its reasons, shown when the game is tapped.

import { followBtn } from './sheets.js';

const KAMBI ='https://eu.offering-api.kambicdn.com/offering/v2018/islandluck';
const KQ = 'lang=en_US&market=BS&client_id=200&channel_id=1&useCombined=true';
const CFG = {
  nba: { espn: 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba', kambi: 'basketball/nba', homeAdv: 0.12, marginK: 0.012, star: 0.28,
    restNote: d => d <= 1.2 ? 'back-to-back' : null, restVal: d => d <= 1.2 ? -0.18 : 0, unit: 'pts' },
  nfl: { espn: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl', kambi: 'american_football/nfl', homeAdv: 0.08, marginK: 0.018, star: 0.18,
    restNote: d => d < 5.5 ? 'short week' : d >= 12 ? 'coming off a bye' : null, restVal: d => d < 5.5 ? -0.1 : d >= 12 ? 0.08 : 0, unit: 'pts' },
};
const W = { book: 0.45, espn: 0.35, ours: 0.2 };   // weights of the three reads (re-weighted when one is missing)

const pct = p => `${Math.round(p * 100)}%`;
const usOf = dec => dec >= 2 ? `+${Math.round((dec - 1) * 100)}` : `${Math.round(-100 / (dec - 1))}`;
const decOfUS = us => { const n = +us; return !n ? null : n > 0 ? 1 + n / 100 : 1 + 100 / -n; };
const logit = p => Math.log(p / (1 - p)), sig = x => 1 / (1 + Math.exp(-x));
const recOf = (c, type) => { const r = (c.records || []).find(x => x.type === type || x.name === type); const m = /^(\d+)-(\d+)(?:-(\d+))?/.exec(r?.summary || ''); return m ? { w: +m[1], l: +m[2], t: +(m[3] || 0), s: r.summary } : null; };
const wp = r => r ? (r.w + 0.5 * r.t + 1) / (r.w + r.l + r.t + 2) : 0.5;     // shrunk toward .500 for small samples
const nick = t => (t.name || t.shortDisplayName || t.displayName || '').toLowerCase();

// Island Luck's moneylines for these games (one request: the match list carries the main markets).
async function loadIL(sport, events, getJSON) {
  try {
    const d = await getJSON(`${KAMBI}/listView/${CFG[sport].kambi}/all/all/matches.json?${KQ}`);
    const out = {};
    for (const ev of events) {
      const c = ev.competitions[0], hm = c.competitors.find(x => x.homeAway === 'home'), aw = c.competitors.find(x => x.homeAway === 'away');
      const k = (d.events || []).find(e => (e.event.homeName || '').toLowerCase().endsWith(nick(hm.team)) && (e.event.awayName || '').toLowerCase().endsWith(nick(aw.team)));
      const ml = k?.betOffers?.find(b => /^moneyline$/i.test(b.criterion?.label || '') || /^match odds$/i.test(b.criterion?.label || ''));
      if (!ml) continue;
      const o = name => ml.outcomes.find(x => (x.participant || x.label || '').toLowerCase() === name.toLowerCase());
      const h = o(k.event.homeName), a = o(k.event.awayName);
      if (!h?.odds || !a?.odds) continue;
      out[ev.id] = { ilId: k.event.id, home: { dec: h.odds / 1000 }, away: { dec: a.odds / 1000 } };
    }
    return { games: out, at: new Date() };
  } catch (e) { return { games: {}, at: new Date(), error: e.message || String(e) }; }
}

// Everything about one team going into this game.
function teamRead(sport, c, sum, gameDate) {
  const id = String(c.team.id);
  const total = recOf(c, 'total'), venue = recOf(c, c.homeAway === 'home' ? 'home' : 'road');
  const l5 = (sum.lastFiveGames || []).find(x => String(x.team?.id) === id)?.events || [];
  const res = l5.map(g => {
    const home = String(g.homeTeamId) === id, us = +(home ? g.homeTeamScore : g.awayTeamScore), them = +(home ? g.awayTeamScore : g.homeTeamScore);
    return { w: g.gameResult === 'W', margin: us - them, opp: g.opponent?.abbreviation || '', at: g.atVs, date: new Date(g.gameDate), score: g.score };
  });
  const last = res.reduce((m, g) => (!m || g.date > m ? g.date : m), null);
  const rest = last ? (gameDate - last) / 864e5 : null;
  const leaders = ((sum.leaders || []).find(x => String(x.team?.id) === id)?.leaders || [])
    .map(L => ({ cat: L.displayName || L.name, val: L.leaders?.[0]?.displayValue, id: String(L.leaders?.[0]?.athlete?.id || ''), name: L.leaders?.[0]?.athlete?.displayName }))
    .filter(x => x.id);
  const inj = ((sum.injuries || []).find(x => String(x.team?.id) === id)?.injuries || [])
    .filter(i => /^(out|doubt|injured reserve|suspen)/i.test(i.status || ''))
    .map(i => { const aid = String(i.athlete?.id || ''), lead = leaders.filter(L => L.id === aid);
      return { name: i.athlete?.displayName || '', pos: i.athlete?.position?.abbreviation || '', status: i.status, lead, ir: /reserve/i.test(i.status || '') }; });
  // Out for this game: Out / Doubtful (IR players have usually been gone a while and are priced in, so they count less).
  const stars = inj.filter(i => i.lead.length && !i.ir), qbOut = sport === 'nfl' && stars.some(i => i.pos === 'QB');
  return { id, abbr: c.team.abbreviation, name: c.team.shortDisplayName || c.team.name, logo: c.team.logo, home: c.homeAway === 'home',
    total, venue, res, rest, leaders, inj, stars, qbOut,
    l5w: res.filter(g => g.w).length, l5m: res.length ? res.reduce((s, g) => s + g.margin, 0) / res.length : 0 };
}

// Our own read: log-odds that the home team wins.
function ourRead(sport, H, A) {
  const C = CFG[sport];
  let s = C.homeAdv;
  s += 2.2 * (wp(H.total) - wp(A.total));
  s += 0.9 * (wp(H.venue) - wp(A.venue));
  s += 0.35 * ((H.l5w - A.l5w) / 5) + C.marginK * (H.l5m - A.l5m);
  if (H.rest != null) s += C.restVal(H.rest);
  if (A.rest != null) s -= C.restVal(A.rest);
  const injHit = T => Math.min(2, T.stars.length) * C.star + (T.qbOut ? 0.45 : 0) + Math.min(0.15, 0.03 * T.inj.filter(i => !i.lead.length && !i.ir).length);
  s += injHit(A) - injHit(H);
  return sig(Math.max(-3, Math.min(3, s)));
}

// Load every selected game: ESPN's summary (predictor, form, injuries, leaders, odds) plus Island Luck.
export async function mlLoad({ sport, events, getJSON, pool }) {
  const C = CFG[sport];
  const evs = events.filter(ev => (ev.competitions[0].status?.type?.state || ev.status?.type?.state) === 'pre');
  const [il, sums] = await Promise.all([
    loadIL(sport, evs, getJSON),
    (async () => { const out = {}; await pool(evs, 6, async ev => { try { out[ev.id] = await getJSON(`${C.espn}/summary?event=${ev.id}`); } catch { out[ev.id] = {}; } }); return out; })(),
  ]);
  const games = evs.map(ev => {
    const c = ev.competitions[0], sum = sums[ev.id] || {}, date = new Date(ev.date || c.date);
    const H = teamRead(sport, c.competitors.find(x => x.homeAway === 'home'), sum, date);
    const A = teamRead(sport, c.competitors.find(x => x.homeAway === 'away'), sum, date);
    // ESPN predictor: home and away projections (NFL leaves a sliver for a tie).
    const ph = +sum.predictor?.homeTeam?.gameProjection, pa = +sum.predictor?.awayTeam?.gameProjection;
    const espn = ph > 0 && pa > 0 ? ph / (ph + pa) : null;
    // Prices: Island Luck first; otherwise the line ESPN shows (DraftKings) for reference.
    const pc = (sum.pickcenter || [])[0], ilg = il.games[ev.id];
    const dk = pc ? { home: decOfUS(pc.homeTeamOdds?.moneyLine), away: decOfUS(pc.awayTeamOdds?.moneyLine) } : null;
    const price = ilg ? { home: ilg.home.dec, away: ilg.away.dec, src: 'Island Luck' } : dk?.home && dk?.away ? { home: dk.home, away: dk.away, src: pc.provider?.name || 'ESPN odds' } : null;
    const book = price ? (1 / price.home) / (1 / price.home + 1 / price.away) : null;   // margin taken out
    const ours = ourRead(sport, H, A);
    let num = W.ours * ours, den = W.ours;
    if (book != null) { num += W.book * book; den += W.book; }
    if (espn != null) { num += W.espn * espn; den += W.espn; }
    const pHome = Math.max(0.03, Math.min(0.97, num / den));
    const side = (T, O, p) => ({ T, O, p, rating: Math.round(p * 100), dec: price ? price[T.home ? 'home' : 'away'] : null, ilOn: !!ilg,
      implied: price ? 1 / price[T.home ? 'home' : 'away'] : null, espn: espn == null ? null : T.home ? espn : 1 - espn,
      book: book == null ? null : T.home ? book : 1 - book, ours: T.home ? ours : 1 - ours });
    const g = { ev, sport, date, H, A, espn, price, pc, ilId: ilg?.ilId,
      series: (sum.seasonseries || []).map(x => x.summary).filter(Boolean)[0] || '',
      sides: { home: side(H, A, pHome), away: side(A, H, 1 - pHome) } };
    g.pick = g.sides.home.p >= 0.5 ? g.sides.home : g.sides.away;
    for (const s of Object.values(g.sides)) { s.g = g; s.edge = s.implied != null ? s.p - s.implied : null; s.why = reasons(g, s); }
    return g;
  });
  return { sport, games, il, at: new Date(), nSel: evs.length };
}

// The reasons for one side, each marked as helping (+) or hurting (−) its case.
function reasons(g, s) {
  const { T, O } = s, C = CFG[g.sport], out = [];
  const add = (tone, html) => out.push({ tone, html });
  const recTxt = r => r ? r.s : 'no record yet';
  // 1. The numbers.
  const parts = [];
  if (s.espn != null) parts.push(`ESPN's matchup predictor gives ${T.abbr} <b>${pct(s.espn)}</b>`);
  if (s.book != null) parts.push(`${g.price.src}'s price (${usOf(s.dec)}) works out to <b>${pct(s.book)}</b> with the book's margin taken out`);
  parts.push(`our read of the two teams says <b>${pct(s.ours)}</b>`);
  add(s.p >= 0.5 ? 'good' : 'bad', `<b>Win chance ${pct(s.p)}.</b> ${parts.join('; ')}.`);
  // 2. Season record.
  const d = wp(T.total) - wp(O.total);
  add(d > 0.04 ? 'good' : d < -0.04 ? 'bad' : 'even', `<b>Record:</b> ${T.abbr} ${recTxt(T.total)}, ${O.abbr} ${recTxt(O.total)}.`
    + (Math.abs(d) > 0.15 ? ` ${d > 0 ? T.abbr : O.abbr} has been clearly the better team this season.` : Math.abs(d) <= 0.04 ? ' About even on the season.' : ''));
  // 3. Home / away.
  const tv = T.venue, ov = O.venue;
  add(T.home ? (wp(tv) >= wp(ov) ? 'good' : 'even') : (wp(tv) > wp(ov) ? 'good' : 'bad'),
    `<b>${T.home ? 'Home' : 'On the road'}:</b> ${T.abbr} ${T.home ? 'plays at home' : 'is the away team'} (${recTxt(tv)} ${T.home ? 'at home' : 'on the road'} this season); `
    + `${O.abbr} is ${recTxt(ov)} ${O.home ? 'at home' : 'on the road'}.${T.home ? ` Home ${g.sport === 'nba' ? 'court' : 'field'} is worth a little on its own.` : ''}`);
  // 4. Recent form.
  if (T.res.length || O.res.length) {
    const f = x => `${x.l5w}-${x.res.length - x.l5w} in the last ${x.res.length} (avg margin ${x.l5m >= 0 ? '+' : ''}${x.l5m.toFixed(1)})`;
    const dd = (T.l5w - O.l5w) + (T.l5m - O.l5m) / (g.sport === 'nba' ? 8 : 6);
    add(dd > 0.8 ? 'good' : dd < -0.8 ? 'bad' : 'even', `<b>Form:</b> ${T.abbr} ${f(T)}; ${O.abbr} ${f(O)}.`
      + (T.res[T.res.length - 1] ? ` ${T.abbr}'s last game: ${T.res[T.res.length - 1].w ? 'W' : 'L'} ${T.res[T.res.length - 1].score} ${T.res[T.res.length - 1].at} ${T.res[T.res.length - 1].opp}.` : ''));
  }
  // 5. Injuries.
  const injTxt = X => X.inj.filter(i => !i.ir || i.lead.length).slice(0, 5).map(i => `${i.name}${i.pos ? ` (${i.pos})` : ''} ${i.status.toLowerCase()}${i.lead.length ? ` · <b>team leader in ${i.lead.map(L => `${L.cat.toLowerCase()}${L.val ? `, ${L.val}` : ''}`).join(' / ')}</b>` : ''}`).join('; ');
  const tI = T.stars.length + (T.qbOut ? 1 : 0), oI = O.stars.length + (O.qbOut ? 1 : 0);
  if (!T.inj.length && !O.inj.length) add('even', '<b>Injuries:</b> no one listed out for either team.');
  else {
    if (O.inj.length) add(oI ? 'good' : 'even', `<b>${O.abbr} missing:</b> ${injTxt(O) || 'no one new (only players already on injured reserve)'}${O.qbOut ? '. <b>Their starting QB is out</b>, the biggest single swing in football' : ''}${oI && !O.qbOut ? `. ${oI === 1 ? 'A key player' : `${oI} key players`} out helps ${T.abbr}` : ''}.`);
    if (T.inj.length) add(tI ? 'bad' : 'even', `<b>${T.abbr} missing:</b> ${injTxt(T) || 'no one new (only players already on injured reserve)'}${T.qbOut ? '. <b>Their starting QB is out</b>' : ''}${tI ? `. That's a real hit for ${T.abbr}` : ''}.`);
  }
  // 6. Rest.
  const rn = X => X.rest != null ? C.restNote(X.rest) : null;
  if (rn(T) || rn(O)) {
    const bad = C.restVal(T.rest ?? 3) < C.restVal(O.rest ?? 3);
    add(bad ? 'bad' : 'good', `<b>Rest:</b> ${[rn(O) && `${O.abbr} is on a ${rn(O)}`.replace('on a coming', 'coming'), rn(T) && `${T.abbr} is on a ${rn(T)}`.replace('on a coming', 'coming')].filter(Boolean).join('; ')}.`);
  }
  // 7. Season series.
  if (g.series) add(new RegExp(`^${T.abbr}\\b`).test(g.series) && /lead|won/i.test(g.series) ? 'good' : new RegExp(`^${O.abbr}\\b`).test(g.series) && /lead|won/i.test(g.series) ? 'bad' : 'even', `<b>This season:</b> ${g.series}.`);
  // 8. Leaders.
  const lead = X => {   // one entry per player: "Jayson Tatum 26.3 points, 6.7 assists"
    const by = new Map();
    for (const L of X.leaders.slice(0, 3)) {
      if (!by.has(L.name)) by.set(L.name, []);
      // NBA values are bare numbers ("26.3"), so add the stat; NFL values already say it ("632 YDS, 4 TD").
      by.get(L.name).push(/[a-z]/i.test(L.val || '') ? L.val : `${L.val} ${(L.cat || '').replace(/ per game/i, '').toLowerCase()}`);
    }
    return [...by].map(([n, v]) => `${n} ${v.join(', ')}`).join('; ');
  };
  if (T.leaders.length) add('even', `<b>Who carries them:</b> ${T.abbr}: ${lead(T)}.${O.leaders.length ? ` ${O.abbr}: ${lead(O)}.` : ''}`);
  // 9. Line and price.
  if (g.pc?.details) add('even', `<b>The line:</b> ${g.pc.details}${g.pc.overUnder ? `, total ${g.pc.overUnder}` : ''} (${g.pc.provider?.name || 'ESPN'}).`);
  if (s.dec) add(s.edge >= 0.02 ? 'good' : s.edge <= -0.04 ? 'bad' : 'even',
    `<b>The price:</b> ${s.ilOn ? 'Island Luck' : g.price.src} pays <b>${usOf(s.dec)}</b> on ${T.abbr} ($10 wins $${(10 * (s.dec - 1)).toFixed(2)}), ${/^(8|11|18)/.test(String(Math.round(s.implied * 100))) ? 'an' : 'a'} ${pct(s.implied)} chance.`
    + (s.edge >= 0.02 ? ' Our chance is higher than that: the price looks fair to generous.' : s.edge <= -0.04 ? ' Our chance is lower than the price implies: thin value.' : ' About what we\'d expect.'));
  return out;
}

// One-line "why" built from the strongest reasons.
function headline(s) {
  const { T, O } = s, bits = [];
  if (O.qbOut) bits.push(`${O.abbr}'s starting QB is out`);
  else if (O.stars.length) bits.push(`${O.abbr} is without ${O.stars.map(i => i.name).slice(0, 2).join(' and ')}`);
  if (wp(T.total) - wp(O.total) > 0.12) bits.push(`better record (${T.total?.s} vs ${O.total?.s})`);
  if (T.l5w >= 4 && T.l5w > O.l5w) bits.push(`won ${T.l5w} of the last ${T.res.length}`);
  if (O.l5w <= 1 && O.res.length >= 4) bits.push(`${O.abbr} has lost ${O.res.length - O.l5w} of ${O.res.length}`);
  if (T.home && wp(T.venue) > 0.6) bits.push(`${T.venue.s} at home`);
  if (!T.home && wp(O.venue) < 0.4) bits.push(`${O.abbr} is ${O.venue?.s} at home`);
  if (T.stars.length || T.qbOut) bits.push(`despite missing ${T.qbOut ? 'its QB' : T.stars.map(i => i.name).slice(0, 2).join(' and ')}`);
  return bits.length ? bits.slice(0, 3).join(' · ') : s.p >= 0.5 ? 'The stronger side on the numbers' : 'The underdog: bigger payout, smaller chance';
}

// Up to 5 parlays: one team per game, legs near the chosen rating (low rating = underdogs and bigger payouts).
export function mlBuild(data, minRating, nLegs) {
  const cands = [];
  for (const g of data.games) {
    const ok = Object.values(g.sides).filter(s => s.rating >= minRating);
    if (!ok.length) continue;
    const best = ok.map(s => ({ s, value: -0.6 * (s.rating - minRating) + (s.edge != null ? 60 * s.edge : 0) })).sort((a, b) => b.value - a.value)[0];
    cands.push(best);
  }
  cands.sort((a, b) => b.value - a.value);
  const asked = nLegs;
  nLegs = Math.min(nLegs, cands.length);
  if (nLegs < 2) return { parlays: [], nCand: cands.length, shrunk: 0 };
  const top = cands.slice(0, Math.min(cands.length, nLegs + 3)), combos = [];
  const walk = (i, pick) => {
    if (pick.length === nLegs) { combos.push(pick.slice()); return; }
    for (let j = i; j <= top.length - (nLegs - pick.length); j++) { pick.push(top[j]); walk(j + 1, pick); pick.pop(); }
  };
  walk(0, []);
  combos.sort((a, b) => b.reduce((t, c) => t + c.value, 0) - a.reduce((t, c) => t + c.value, 0));
  const parlays = combos.slice(0, 5).map(cs => { const legs = cs.map(c => c.s);
    return { legs, chance: legs.reduce((t, l) => t * l.p, 1), dec: legs.reduce((t, l) => t / l.p, 1),
      ilDec: legs.every(l => l.dec && l.ilOn) ? legs.reduce((t, l) => t * l.dec, 1) : null }; });
  return { parlays, nCand: cands.length, shrunk: nLegs < asked ? nLegs : 0 };
}

const whyList = s => `<ul class="ml-why">${s.why.map(r => `<li class="ml-${r.tone}"><span class="ml-dot" aria-hidden="true">${r.tone === 'good' ? '+' : r.tone === 'bad' ? '−' : '•'}</span><span>${r.html}</span></li>`).join('')}</ul>`;

// One tappable game: the pick, its price and rating; tap for the full reasoning.
function legHTML(s, h, open) {
  const g = s.g, at = s.T.home ? 'vs' : '@';
  const when = g.date.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  return `<details class="ml-leg"${open ? ' open' : ''}><summary>
      ${s.T.logo ? `<img class="ml-logo" src="${h.esc(s.T.logo)}" alt="" loading="lazy">` : ''}
      <div class="tk-main"><div class="tk-name"><b>${h.esc(s.T.name)} to win</b> <span class="muted">${h.esc(s.T.abbr)} ${at} ${h.esc(s.O.abbr)} · ${h.esc(when)}</span></div>
        <div class="pb-line">${s.dec ? `${s.ilOn ? '<span class="pb-il">Island Luck</span>' : h.esc(g.price.src)} <b>${usOf(s.dec)}</b>` : `Fair odds <b>${h.american(1 / s.p)}</b>`}
          ${s.edge != null ? ` · <span class="${s.edge >= 0.03 ? 'pb-edge-good' : s.edge <= -0.05 ? 'pb-edge-bad' : 'muted'}">edge ${s.edge >= 0 ? '+' : ''}${Math.round(s.edge * 100)}</span>` : ''}</div>
        <div class="muted pb-why">${h.esc(headline(s)).replace(/&lt;\/?b&gt;/g, '')}</div>
        <div class="ml-tap">Why? <span aria-hidden="true">▾</span></div></div>
      ${h.ring(s.rating)}</summary>${whyList(s)}</details>`;
}

export function mlRender(view, data, opts, h) {
  const { rating, legs, title, sportName } = opts;
  const { parlays, nCand, shrunk } = mlBuild(data, rating, legs);
  const il = data.il, nIL = Object.keys(il.games || {}).length;
  const bar = `<div class="pb-ilbar"><button class="chip" data-ml-refresh>↻ Refresh odds</button><span class="muted">${il.error ? `Couldn't read Island Luck (${h.esc(il.error)}): prices shown are ESPN's.`
    : `Island Luck moneylines for ${nIL} of ${data.games.length} game${data.games.length === 1 ? '' : 's'} · read at ${il.at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`}</span></div>`;
  const card = (pz, i) => {
    const v = h.parlayVerdict(pz.chance), dec = pz.ilDec || pz.dec;
    const links = pz.ilDec ? pz.legs.map(l => l.g.ilId ? `<a href="https://www.islandluck.com/sports#event/${l.g.ilId}" target="_blank" rel="noopener">${h.esc(l.g.A.abbr)} @ ${h.esc(l.g.H.abbr)}</a>` : '').join(' · ') : '';
    return `<div class="pb-card tk"><div class="tk-head"><div><div class="tk-kicker">Parlay ${i + 1} · ${pz.legs.length} legs · Moneyline</div>
        <div class="tk-title">${h.esc(title)}</div></div><span class="ck-verdict ${v[0]}">${v[1]} · ${h.chancePct(pz.chance)}</span></div>
      ${pz.legs.map(l => legHTML(l, h)).join('')}<div class="tk-tear"></div>
      <div class="tk-stats"><div><span>${pz.ilDec ? 'Island Luck odds' : 'Fair odds'}</span><b>${h.american(dec)}</b></div><div><span>$10 pays</span><b>$${(10 * dec).toFixed(2)}</b></div>
        <div><span>Weakest leg</span><b>${Math.min(...pz.legs.map(l => l.rating))}</b></div></div>
      <div class="tk-notes muted">${pz.ilDec ? `<div>Open on Island Luck: ${links}</div>` : '<div>Fair odds from our chances, with no sportsbook margin: your book will pay less.</div>'}</div>
      <div class="tk-actions">${followBtn({ sport: data.sport, type: 'ml', title, label: `Moneyline · rating ${rating}+`, setting: rating, chance: pz.chance, dec,
          src: pz.ilDec ? 'Island Luck odds' : 'Fair odds',
          legs: pz.legs.map(l => ({ kind: 'ml', teamId: l.T.id, name: l.T.name, team: l.T.abbr, opp: l.O.abbr, home: l.T.home, ev: String(l.g.ev.id), date: l.g.date.toISOString(),
            rating: l.rating, dec: (l.ilOn && l.dec) || 1 / l.p, us: l.ilOn && l.dec ? usOf(l.dec) : '' })) })}
        <button class="btn ghost sm" data-ml-share="${i}">Share</button></div></div>`;
  };
  const every = data.games.slice().sort((a, b) => b.pick.p - a.pick.p);
  view.innerHTML = bar + (data.games.length ? `
    ${shrunk ? `<div class="pb-warn">Only <b>${shrunk}</b> game${shrunk === 1 ? '' : 's'} had a side rated ${rating}+, so these are ${shrunk}-leg parlays. Lower the rating or add games for more legs.</div>` : ''}
    ${parlays.length ? `<p class="muted">${nCand} game${nCand === 1 ? '' : 's'} with a side rated ${rating}+. Tap any team for the full reasoning.</p><div class="pb-cards">${parlays.map(card).join('')}</div>`
      : `<p class="empty">Only ${nCand} game${nCand === 1 ? '' : 's'} had a side rated ${rating}+, not enough for a parlay. Lower the rating${data.games.length < 3 ? ' or add games' : ''}: moneyline favorites rarely rate above 85.</p>`}
    <h3 class="section-title">Every game: who wins and why</h3>
    <p class="muted">Our pick in each ${h.esc(sportName)} game, most confident first. Tap a game to see the reasons, then the other side's case.</p>
    <div class="ml-all">${every.map(g => { const other = g.pick === g.sides.home ? g.sides.away : g.sides.home;
      return `<div class="ml-game">${legHTML(g.pick, h)}<details class="ml-other"><summary class="muted">${h.esc(other.T.abbr)}'s case (${Math.round(other.p * 100)}%${other.dec ? `, pays ${usOf(other.dec)}` : ''}) ▾</summary>${whyList(other)}</details></div>`; }).join('')}</div>
    <p class="muted">How the chance is worked out: ${Math.round(W.book * 100)}% Island Luck's price with its margin removed (ESPN's listed line if Island Luck hasn't posted the game),
      ${Math.round(W.espn * 100)}% ESPN's matchup predictor, ${Math.round(W.ours * 100)}% our own read: season and home/road records, the last 5 games and their margins,
      rest${sportName === 'NFL' ? ' (short weeks, byes)' : ' (back-to-backs)'}, team leaders out injured, and home advantage. "Edge" = our chance minus the price's: positive means the price looks generous.
      Capped at 97: upsets happen every ${sportName === 'NFL' ? 'week' : 'night'}. For research, not betting advice. Bet responsibly. 21+.</p>`
    : `<p class="empty">No ${h.esc(sportName)} games left to start in this selection.</p>`);
  view.querySelectorAll('[data-ml-share]').forEach(b => b.onclick = () => { const pz = parlays[+b.dataset.mlShare], dec = pz.ilDec || pz.dec;
    h.shareTicket(b, `${pz.legs.length}-leg ${sportName} moneyline parlay (${title})\n` + pz.legs.map(l => `• ${l.T.name} to win${l.dec ? ` (${usOf(l.dec)})` : ''}: ${headline(l)}`).join('\n')
      + `\nOdds ${h.american(dec)} · $10 pays $${(10 * dec).toFixed(2)} · chance ≈ ${h.chancePct(pz.chance)}\nBuilt with Courtside Edge`); });
  return { parlays };
}
