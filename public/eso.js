// Esports soccer: over / under picks for the matches about to start.
//  • Matches, start times and total goals lines: Island Luck's public odds feed.
//  • Player results: Esports Battle's own public results (football.esportsbattle.com), same format only (2x4 or 2x6).
//  • Cyber Live Arena publishes no results we can read, so its matches are listed with their line but get no pick.
import { FORMATS, MODEL, formatOf, expectedGoals, chanceOver, bookOver } from './esomodel.js';
import { factsHTML } from './casefile.js';
import { STAKE, loadRecord, rememberPicks, gradeRecord, waiting, tally, bookTally } from './esorecord.js';

const IL = 'https://eu.offering-api.kambicdn.com/offering/v2018/islandluck/listView/football/esports_football/all/all/matches.json?lang=en_US&market=BS&client_id=200&channel_id=1&useCombined=true';
const EB = 'https://football.esportsbattle.com/api';
const REFRESH_MS = 60e3, MAX_TOURS = 4, SKIP_BELOW = 55;
const E = { win: 30, at: 0, matches: [], picks: {}, started: false, open: new Set(), run: 0 };
const tourCache = new Map(), playerCache = new Map(), meetCache = new Map();
let H = null;

const avg = a => a.length ? a.reduce((t, x) => t + x, 0) / a.length : NaN;
const f1 = x => Number.isFinite(x) ? x.toFixed(1) : '–';
const pc = x => `${Math.round(x * 100)}%`;
const clock = t => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const minsTo = t => Math.ceil((t - Date.now()) / 6e4);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const on = name => H.$(`#tab-${name}`).classList.contains('active');

// ---------------------------------------------------------------- data
// "Roma (ZORO)" → { team: 'Roma', nick: 'ZORO' }
function side(name) {
  const m = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(name || '');
  return m ? { team: m[1], nick: m[2].trim() } : { team: '', nick: name || '?' };
}

async function loadMatches() {
  const d = await H.getJSON(IL);
  return (d.events || []).filter(x => x.event.state === 'NOT_STARTED').map(x => {
    const e = x.event, b = (x.betOffers || []).find(o => o.criterion?.englishLabel === 'Total Goals');
    const over = b?.outcomes.find(o => o.type === 'OT_OVER'), under = b?.outcomes.find(o => o.type === 'OT_UNDER');
    const ok = [over, under].every(o => o && o.status === 'OPEN' && o.odds > 1000);
    return { id: e.id, start: +new Date(e.start), league: e.group, covered: /battle/i.test(e.group), fmt: formatOf(e.group),
      a: side(e.homeName), b: side(e.awayName), line: ok ? over.line / 1000 : null, over: ok ? over.odds / 1000 : null, under: ok ? under.odds / 1000 : null };
  }).sort((p, q) => p.start - q.start);
}

// The results site answers slowly when asked for a lot at once: at most six requests at a time.
const queue = []; let busy = 0;
function ebGet(path) {
  return new Promise((ok, no) => { queue.push({ path, ok, no }); pump(); });
}
function pump() {
  while (busy < 6 && queue.length) {
    const q = queue.shift(); busy++;
    H.getJSON(EB + q.path).catch(() => H.getJSON(EB + q.path)).then(q.ok, q.no).finally(() => { busy--; pump(); });
  }
}

// Finished tournaments never change, so their scores are kept in this browser (the newest 120 tournaments).
const SAVED = 'courtside-edge.eso.v2';
let saved = null;
function savedTours() { if (!saved) { try { saved = JSON.parse(localStorage.getItem(SAVED) || '{}'); } catch { saved = {}; } } return saved; }
function saveTour(id, fmt, rows) {
  const all = savedTours();
  all[id] = { f: fmt, r: rows };
  Object.keys(all).map(Number).sort((a, b) => b - a).slice(120).forEach(k => delete all[k]);
  try { localStorage.setItem(SAVED, JSON.stringify(all)); } catch { }
}

// Finished matches of one tournament, as [time, player 1, player 2, goals 1, goals 2, team 1, team 2].
// One still being played is re-read each minute.
function tourMatches(id, fmt, live) {
  if (!live && savedTours()[id]) return Promise.resolve(savedTours()[id].r);
  const key = live ? `${id}|${Math.floor(Date.now() / REFRESH_MS)}` : String(id);
  if (!tourCache.has(key)) {
    const p = ebGet(`/tournaments/${id}/matches${live ? '?live=1' : ''}`).then(list => {
      const rows = list.filter(finished).map(m => { const [p, q] = [m.participant1, m.participant2];
        return [+new Date(m.date), p.nickname, q.nickname, p.score, q.score, p.team?.token_international || '', q.team?.token_international || '']; });
      if (!live) saveTour(id, fmt, rows);
      return rows;
    });
    p.catch(() => tourCache.delete(key));
    tourCache.set(key, p);
  }
  return tourCache.get(key);
}
const finished = m => m.status_id === 3 && Number.isFinite(m.participant1?.score) && Number.isFinite(m.participant2?.score);

// One player's games out of tournament rows, newest first: [{ t, gf, ga, total, opp, team, oppTeam }]
const gamesOf = (rows, nick) => rows.flatMap(([t, p, q, gp, gq, tp, tq]) => same(p, nick) ? [{ t, gf: gp, ga: gq, total: gp + gq, opp: q, team: tp, oppTeam: tq }]
  : same(q, nick) ? [{ t, gf: gq, ga: gp, total: gp + gq, opp: p, team: tq, oppTeam: tp }] : []).sort((x, y) => y.t - x.t);

// From results already saved in this browser, so a returning visitor sees picks at once while the newest results load.
function savedPick(m) {
  const rows = Object.values(savedTours()).filter(x => x.f === m.fmt).flatMap(x => x.r), ga = gamesOf(rows, m.a.nick), gb = gamesOf(rows, m.b.nick);
  const fresh = g => g.length >= 16 && Date.now() - g[0].t < 3 * 864e5;
  return fresh(ga) && fresh(gb) ? judge(m, ga, gb, near(m, ga)) : null;
}

// A player's recent matches in one format, newest first.
async function playerGames(nick, fmt) {
  const key = `${nick.toLowerCase()}|${fmt}`, had = playerCache.get(key);
  if (had && Date.now() - had.at < 3 * REFRESH_MS) return had.games;
  const tours = [];
  for (let page = 1; page <= 3 && tours.length < MAX_TOURS; page++) {
    const d = await ebGet(`/participants/${encodeURIComponent(nick)}/tournaments?page=${page}`);
    tours.push(...(d.tournaments || []).filter(t => t.status_id >= 3 && formatOf(t.token_international) === fmt));
    if (page >= (d.totalPages || 1)) break;
  }
  const lists = await Promise.all(tours.slice(0, MAX_TOURS + 1).map(t => tourMatches(t.id, fmt, t.status_id !== 4).catch(() => [])));
  const games = gamesOf(lists.flat(), nick);
  playerCache.set(key, { at: Date.now(), games });
  return games;
}

// Finished meetings between two players in one format, newest first: [{ t, a, b, total }]
async function meetings(na, nb, fmt, want = MODEL.h2hGames) {
  const key = `${na}|${nb}|${fmt}|${want}`.toLowerCase(), had = meetCache.get(key);
  if (had && Date.now() - had.at < 3 * REFRESH_MS) return had.list;
  const list = [];
  for (let page = 1; page <= 5 && list.length < want; page++) {
    const d = await ebGet(`/participants/${encodeURIComponent(na)}/compare/${encodeURIComponent(nb)}/matches?page=${page}`);
    for (const m of d.matches || []) {
      if (!finished(m) || formatOf(m.tournament?.token_international || '') !== fmt) continue;
      const a = same(m.participant1.nickname, na) ? m.participant1 : m.participant2, b = a === m.participant1 ? m.participant2 : m.participant1;
      list.push({ t: +new Date(m.date), a: a.score, b: b.score, total: a.score + b.score, ta: a.team?.token_international, tb: b.team?.token_international });
    }
    if (page >= (d.totalPages || 1)) break;
  }
  list.sort((x, y) => y.t - x.t);
  meetCache.set(key, { at: Date.now(), list });
  return list;
}

// For a pick: their meetings inside the matches already read (they usually share a tournament); only asks for more when there are few.
const near = (m, ga) => ga.filter(x => same(x.opp, m.b.nick)).map(x => ({ t: x.t, a: x.gf, b: x.ga, total: x.total, ta: x.team, tb: x.oppTeam }));
async function pickMeetings(m, ga) {
  const had = near(m, ga);
  return had.length >= 4 ? had : meetings(m.a.nick, m.b.nick, m.fmt, 8).catch(() => had);
}

// ---------------------------------------------------------------- the pick
function judge(m, ga, gb, meets) {
  if (ga.length < MODEL.minGames || gb.length < MODEL.minGames) return { few: true, ga, gb, meets };
  const exp = expectedGoals(ga, gb, meets.map(x => x.total), m.fmt);
  if (m.line == null) return { noLine: true, exp, ga, gb, meets };
  const ours = chanceOver(exp.total, m.line), book = bookOver(m.over, m.under), p = (ours + book) / 2;
  const over = p >= 0.5, chance = over ? p : 1 - p;
  return { line: m.line, exp, ga, gb, meets, ours, book, over, chance, dec: over ? m.over : m.under, bookDec: book >= 0.5 ? m.over : m.under, skip: Math.round(chance * 100) < SKIP_BELOW, agree: (ours >= 0.5) === (book >= 0.5) };
}

// Reasons, each marked + (helps the pick) or − (goes against it).
function reasons(m, r) {
  const F = [], want = r.over ? 1 : -1, tone = d => Math.abs(d) < 0.25 ? 'even' : d * want > 0 ? 'good' : 'bad', L = m.line, e = H.esc;
  F.push({ tone: tone(r.exp.total - L), html: `<b>Expected goals:</b> ${f1(r.exp.total)} against a line of ${L} (${e(m.a.nick)} ${f1(r.exp.a)}, ${e(m.b.nick)} ${f1(r.exp.b)}).` });
  for (const [p, g] of [[m.a, r.ga], [m.b, r.gb]]) {
    const ten = g.slice(0, 10), n = ten.filter(x => x.total > L).length, t = avg(ten.map(x => x.total));
    F.push({ tone: tone(n - ten.length / 2), html: `<b>${e(p.nick)}:</b> last ${ten.length} matches averaged ${f1(t)} goals and went over ${L} in <b>${n} of ${ten.length}</b>. Scores ${f1(avg(ten.map(x => x.gf)))}, concedes ${f1(avg(ten.map(x => x.ga)))}.` });
  }
  if (r.meets.length) {
    const k = r.meets.slice(0, MODEL.h2hGames), n = k.filter(x => x.total > L).length;
    F.push({ tone: k.length < 3 ? 'even' : tone(n - k.length / 2), html: `<b>Head-to-head:</b> over ${L} in <b>${n} of their last ${k.length}</b> meetings, averaging ${f1(avg(k.map(x => x.total)))} goals. Latest: ${k.slice(0, 5).map(x => `${x.a}–${x.b}`).join(', ')}.` });
  } else F.push({ tone: 'even', html: '<b>Head-to-head:</b> no recent meetings in this format.' });
  F.push({ tone: tone((r.book - 0.5) * 10), html: `<b>Island Luck's price:</b> gives the over ${pc(r.book)} once the margin is taken out. Player records alone give it ${pc(r.ours)}.` });
  const need = 1 / r.dec;
  F.push({ tone: r.chance > need + 0.01 ? 'good' : r.chance < need - 0.01 ? 'bad' : 'even', html: `<b>The price:</b> ${H.american(r.dec)} has to win ${pc(need)} of the time to break even. We put it at ${pc(r.chance)}.` });
  return F;
}

// ---------------------------------------------------------------- over / under page
const when = m => { const n = minsTo(m.start); return n <= 0 ? 'starting now' : `in ${n} min`; };

function card(m) {
  const e = H.esc, r = E.picks[m.id];
  const name = p => `<button class="link" data-eso-pl="${e(p.nick)}" data-fmt="${m.fmt}" data-line="${m.line ?? ''}">${e(p.nick)}</button><small>${e(p.team)}</small>`;
  let body;
  if (!r) body = '<div class="eso-wait">Reading both players\' records. The first time can take up to a minute.</div>';
  else if (r.error) body = `<div class="eso-wait">Couldn't read the players' results: ${e(r.error)}. It tries again at the next refresh.</div>`;
  else if (r.few) body = `<div class="eso-wait">No pick: not enough recent ${FORMATS[m.fmt].name} matches (${e(m.a.nick)} ${r.ga.length}, ${e(m.b.nick)} ${r.gb.length}).</div>`;
  else if (r.noLine) body = `<div class="eso-wait">Island Luck's total isn't open right now. We expect about <b>${f1(r.exp.total)}</b> goals.</div>`;
  else body = `<div class="eso-pick ${r.skip ? 'skip' : ''}">${H.ring(Math.round(r.chance * 100))}
      <div class="eso-call"><b>${r.over ? 'Over' : 'Under'} ${m.line}</b><span>${r.skip ? 'Too close to call: skip it' : r.chance * r.dec < 1 ? 'Likelier side, but this price is too short to pay off' : r.agree ? 'Player records and the price agree' : 'Player records and the price disagree'}</span></div>
      <div class="eso-price"><b>${H.american(r.dec)}</b>Island Luck</div></div>
    <div class="eso-nums"><div><b>${f1(r.exp.total)}</b><span>expected goals</span></div>
      <div><b>${f1(avg(r.meets.slice(0, MODEL.h2hGames).map(x => x.total)))}</b><span>${r.meets.length ? `last ${Math.min(r.meets.length, MODEL.h2hGames)} meetings` : 'never met'}</span></div>
      <div><b>${pc(r.over ? r.book : 1 - r.book)}</b><span>Island Luck's view</span></div></div>
    <details data-why="${m.id}" ${E.open.has(m.id) ? 'open' : ''}><summary>Why ${r.over ? 'over' : 'under'}?</summary>${factsHTML(reasons(m, r), 'The case')}</details>`;
  return `<article class="eso-card"><div class="eso-top"><span class="${minsTo(m.start) <= 10 ? 'soon' : ''}"><b>${clock(m.start)}</b> · <span data-when="${m.start}">${when(m)}</span></span><span>${FORMATS[m.fmt].name}</span></div>
    <div class="eso-vs"><div>${name(m.a)}</div><i>vs</i><div>${name(m.b)}</div></div>${body}
    <div class="eso-links"><button class="link" data-eso-h2h="${e(m.a.nick)}|${e(m.b.nick)}" data-fmt="${m.fmt}" data-line="${m.line ?? ''}">All meetings</button>
      <a href="https://www.islandluck.com/sports#event/${m.id}" target="_blank" rel="noopener">Open on Island Luck</a></div></article>`;
}

const inWindow = () => E.matches.filter(m => m.start > Date.now() - 6e4 && m.start <= Date.now() + E.win * 6e4);

function render() {
  const { $, $$, esc } = H, list = inWindow(), main = list.filter(m => m.covered), other = list.filter(m => !m.covered);
  const label = E.win === 30 ? '30 minutes' : E.win === 60 ? 'hour' : '2 hours';
  let html = main.length ? `<div class="eso-list">${main.map(card).join('')}</div>`
    : `<p class="empty">No Esports Battle matches are listed for the next ${label}.${E.win < 120 ? ' Try a longer window.' : ''}</p>`;
  if (other.length) html += `<h3 class="eso-group">Cyber Live Arena<small>No picks: this league's past results aren't published, so there is nothing to judge the players on.</small></h3>
    <div class="eso-plain">${other.map(m => `<div class="eso-row"><time>${clock(m.start)}</time><span>${esc(m.a.nick)} <span class="muted">vs</span> ${esc(m.b.nick)}</span>
      <span>${m.line == null ? 'no line yet' : `<b>${m.line}</b> · O ${H.american(m.over)} · U ${H.american(m.under)}`}</span></div>`).join('')}</div>`;
  $('#eso-list').innerHTML = html;
  const clear = main.filter(m => E.picks[m.id]?.chance && !E.picks[m.id].skip).length;
  $('#eso-sub').textContent = `${main.length} match${main.length === 1 ? '' : 'es'} with player records, ${clear} clear pick${clear === 1 ? '' : 's'}. Updated ${clock(E.at)}, refreshes every minute.`;
  $$('#eso-list details').forEach(d => d.ontoggle = () => E.open[d.open ? 'add' : 'delete'](+d.dataset.why));
  names();
  rememberPicks(E.matches.map(m => ({ m, r: E.picks[m.id] })));
  strip();
}

// Player names seen on the board fill the search boxes' suggestions.
function names() {
  const all = [...new Set(E.matches.filter(m => m.covered).flatMap(m => [m.a.nick, m.b.nick]))].sort((a, b) => a.localeCompare(b));
  H.$('#eso-names').innerHTML = all.map(n => `<option value="${H.esc(n)}">`).join('');
}

async function refresh() {
  const run = ++E.run;
  if (!E.at) H.$('#eso-list').innerHTML = H.loading("Loading Island Luck's esports soccer matches…");
  try { const m = await loadMatches(); if (run !== E.run) return; E.matches = m; E.at = Date.now();
    for (const x of m) if (E.picks[x.id]?.chance && E.picks[x.id].line !== x.line) E.picks[x.id] = judge(x, E.picks[x.id].ga, E.picks[x.id].gb, E.picks[x.id].meets); }   // the line moved: judge it again
  catch (e) { if (run === E.run && !E.matches.length) H.$('#eso-list').innerHTML = H.errBox(e); return; }
  for (const m of inWindow()) if (m.covered && (!E.picks[m.id] || E.picks[m.id].error)) { const s = savedPick(m); if (s) E.picks[m.id] = s; }
  render();
  await H.pool(inWindow().filter(m => m.covered), 3, async m => {
    if (run !== E.run) return;
    let r;
    try {
      const [ga, gb] = await Promise.all([playerGames(m.a.nick, m.fmt), playerGames(m.b.nick, m.fmt)]);
      r = judge(m, ga, gb, await pickMeetings(m, ga));
    } catch (e) { r = { error: e.message || String(e) }; }
    if (run !== E.run) return;
    E.picks[m.id] = r;
    render();
  });
  if (run === E.run) grade();
}

// ---------------------------------------------------------------- record
let grading = false;
async function grade() {
  if (grading || !waiting(loadRecord()).length) return;
  grading = true;
  try {
    const any = await gradeRecord(async (nick, fmt, opp) => {
      const g = await playerGames(nick, fmt), rec = Object.values(loadRecord()).filter(r => !r.res && same(r.a, nick) && same(r.b, opp) && r.fmt === fmt);
      // Older than the matches read for a pick: ask for the two players' meetings instead.
      const old = rec.some(r => r.t < Date.now() - 864e5 && !g.some(x => same(x.opp, opp) && Math.abs(x.t - r.t) < 6e5));
      return old ? (await meetings(nick, opp, fmt, 30)).map(x => ({ t: x.t, gf: x.a, ga: x.b, total: x.total, opp })).concat(g) : g;
    }, H.pool);
    if (any) strip();
  } finally { grading = false; }
  if (on('eso-record')) showRecord();
}

const money = x => `${x < 0 ? '−' : x > 0 ? '+' : ''}$${Math.abs(x).toFixed(2)}`;
const graded = () => Object.values(loadRecord()).filter(r => r.res === 'hit' || r.res === 'miss').sort((a, b) => b.t - a.t);

// One-line summary above the picks.
function strip() {
  const t = tally(graded().filter(r => !r.skip)), s = H.$('#eso-strip');
  s.hidden = !t.n;
  if (t.n) s.innerHTML = `<span>Our record on this device</span><b>${t.hit} of ${t.n}</b><span>clear picks hit (${pc(t.pct)}), ${money(t.profit)} at $${STAKE} each</span>`;
}

function showRecord() {
  const { $, esc } = H, all = Object.values(loadRecord()).sort((a, b) => b.t - a.t), g = graded(), view = $('#eso-rec-view');
  const open = all.filter(r => !r.res).length;
  if (!g.length) {
    view.innerHTML = `<p class="empty">No graded picks yet.${open ? ` ${open} pick${open === 1 ? ' is' : 's are'} waiting for a final score.` : ' Open the Over / Under page before matches start and each pick is saved here.'}</p>`;
    return;
  }
  const clear = g.filter(r => !r.skip), c = tally(clear), row = (l, t) => t.n ? `<tr><td>${l}</td><td>${t.hit} of ${t.n}</td><td>${pc(t.pct)}</td><td class="${t.profit < 0 ? 'neg' : 'pos'}">${money(t.profit)}</td></tr>` : '';
  const band = (lo, hi) => tally(clear.filter(r => r.chance >= lo && r.chance < hi));
  view.innerHTML = `<div class="eso-stats">${stat(c.n ? `${c.hit}-${c.miss}` : '–', 'clear picks, hit and missed')}${stat(c.n ? pc(c.pct) : '–', 'clear picks hit')}
      ${stat(c.n ? money(c.profit) : '–', `$${STAKE} on each clear pick`)}${stat(open, 'waiting for a score')}</div>
    ${c.n < 50 ? `<p class="eso-note">Only ${c.n} clear pick${c.n === 1 ? '' : 's'} graded so far. Give it at least 50 before reading much into it.</p>` : ''}
    <div class="table-wrap"><table class="eso-out"><thead><tr><th>Which picks</th><th>Hit</th><th>Rate</th><th>$${STAKE} each</th></tr></thead><tbody>
      ${row('Clear picks', c)}${row('Clear, and the price paid enough', tally(clear.filter(r => r.chance * r.dec >= 1)))}
      ${row('55–59% chance', band(0.55, 0.6))}${row('60–64% chance', band(0.6, 0.65))}${row('65% and up', band(0.65, 1.01))}
      ${row('Marked "skip it"', tally(g.filter(r => r.skip)))}${row('All picks', tally(g))}${row("Island Luck's favorite, same matches", bookTally(g))}</tbody></table></div>
    <h3 class="eso-group">Latest results<small>${g.length > 60 ? 'newest 60 of ' : ''}${g.length}</small></h3>
    <div class="table-wrap"><table class="eso-out"><thead><tr><th>When</th><th>Match</th><th>Pick</th><th class="hide-sm">Chance</th><th class="hide-sm">Price</th><th>Score</th><th></th></tr></thead><tbody>
      ${g.slice(0, 60).map(r => `<tr class="${r.skip ? 'dim' : ''}"><td>${day(r.t)}<br><span class="muted">${clock(r.t)}</span></td><td>${esc(r.a)}<br>${esc(r.b)}</td><td>${r.over ? 'Over' : 'Under'} ${r.line}${r.skip ? '<br><span class="muted">skip</span>' : ''}</td>
        <td class="hide-sm">${pc(r.chance)}</td><td class="hide-sm">${H.american(r.dec)}</td><td>${r.ga}–${r.gb}</td><td class="${r.res === 'hit' ? 'pos' : 'neg'}">${r.res === 'hit' ? 'Hit' : 'Miss'}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted eso-foot">Saved in this browser only. It counts matches that were on this device's Over / Under page before kickoff.</p>`;
}

// ---------------------------------------------------------------- player form and head-to-head pages
const ou = (t, L) => t > L ? '<span class="o">Over</span>' : t < L ? '<span class="u">Under</span>' : 'Push';
const day = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const stat = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
const overOf = (list, L) => `${list.filter(x => x.total > L).length} of ${list.length}`;

async function showPlayer() {
  const { $, esc } = H, nick = $('#eso-pl').value.trim(), fmt = $('#eso-pl-fmt').value, L = +$('#eso-pl-line').value || 5.5, view = $('#eso-pl-view');
  if (!nick) { view.innerHTML = '<p class="empty">Type a player\'s name first.</p>'; return; }
  view.innerHTML = H.loading(`Loading ${nick}'s matches…`);
  let g; try { g = await playerGames(nick, fmt); } catch (e) { view.innerHTML = H.errBox(e); return; }
  if (!g.length) { view.innerHTML = `<p class="empty">No recent ${FORMATS[fmt].name} matches found for “${esc(nick)}”. Check the spelling, or try the other format. Only Esports Battle players have results here.</p>`; return; }
  const ten = g.slice(0, 10), w = g.filter(x => x.gf > x.ga).length, d = g.filter(x => x.gf === x.ga).length;
  view.innerHTML = `<h3 class="eso-group">${esc(nick)}<small>last ${g.length} ${FORMATS[fmt].name} matches</small></h3>
    <div class="eso-stats">${stat(f1(avg(g.map(x => x.total))), 'goals per match')}${stat(f1(avg(g.map(x => x.gf))), 'scored')}${stat(f1(avg(g.map(x => x.ga))), 'conceded')}
      ${stat(overOf(ten, L), `over ${L}, last ${ten.length}`)}${stat(overOf(g, L), `over ${L}, all shown`)}${stat(`${w}-${d}-${g.length - w - d}`, 'won, drawn, lost')}</div>
    ${H.spark(g, x => x.total, L)}
    <div class="table-wrap" style="margin-top:14px"><table class="eso-out"><thead><tr><th>When</th><th>Opponent</th><th class="hide-sm">Team</th><th>Score</th><th>Goals</th><th>${L}</th></tr></thead>
    <tbody>${g.map(x => `<tr><td>${day(x.t)}<span class="hide-sm"> ${clock(x.t)}</span></td><td>${esc(x.opp)}</td><td class="hide-sm">${esc(x.team || '')}</td><td>${x.gf}–${x.ga}</td><td>${x.total}</td><td>${ou(x.total, L)}</td></tr>`).join('')}</tbody></table></div>`;
}

async function showH2H() {
  const { $, esc } = H, a = $('#eso-h2h-a').value.trim(), b = $('#eso-h2h-b').value.trim(), fmt = $('#eso-h2h-fmt').value, L = +$('#eso-h2h-line').value || 5.5, view = $('#eso-h2h-view');
  if (!a || !b) { view.innerHTML = '<p class="empty">Type both players\' names first.</p>'; return; }
  view.innerHTML = H.loading(`Loading ${a} vs ${b}…`);
  let g; try { g = await meetings(a, b, fmt, 30); } catch (e) { view.innerHTML = H.errBox(e); return; }
  if (!g.length) { view.innerHTML = `<p class="empty">No recent ${FORMATS[fmt].name} meetings found between “${esc(a)}” and “${esc(b)}”.</p>`; return; }
  const wa = g.filter(x => x.a > x.b).length, wb = g.filter(x => x.b > x.a).length;
  view.innerHTML = `<h3 class="eso-group">${esc(a)} vs ${esc(b)}<small>last ${g.length} meetings</small></h3>
    <div class="eso-stats">${stat(f1(avg(g.map(x => x.total))), 'goals per match')}${stat(overOf(g, L), `over ${L}`)}${stat(f1(avg(g.map(x => x.a))), `${esc(a)} scores`)}${stat(f1(avg(g.map(x => x.b))), `${esc(b)} scores`)}
      ${stat(`${wa}-${g.length - wa - wb}-${wb}`, `${esc(a)} won, drawn, lost`)}${stat(`${Math.min(...g.map(x => x.total))} to ${Math.max(...g.map(x => x.total))}`, 'fewest to most goals')}</div>
    ${H.spark(g, x => x.total, L)}
    <div class="table-wrap" style="margin-top:14px"><table class="eso-out"><thead><tr><th>When</th><th>${esc(a)}</th><th>Score</th><th>${esc(b)}</th><th>Goals</th><th>${L}</th></tr></thead>
    <tbody>${g.map(x => `<tr><td>${day(x.t)}<span class="hide-sm"> ${clock(x.t)}</span></td><td>${esc(x.ta || '')}</td><td>${x.a}–${x.b}</td><td>${esc(x.tb || '')}</td><td>${x.total}</td><td>${ou(x.total, L)}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------------------------------------------------------------- start
export function esoOnTab(name) {
  if (name === 'eso-record') { showRecord(); grade(); }
  if (name !== 'eso-home' && !(name.startsWith('eso-') && !E.at)) return;
  if (Date.now() - E.at > REFRESH_MS) refresh();
}

export function initEso(helpers) {
  H = helpers;
  const { $, $$ } = H;
  $$('#eso-win button').forEach(b => b.onclick = () => {
    E.win = +b.dataset.min;
    $$('#eso-win button').forEach(x => x.classList.toggle('on', x === b));
    refresh();
  });
  $('#eso-refresh').onclick = refresh;
  $('#eso-pl-form').onsubmit = e => { e.preventDefault(); showPlayer(); };
  $('#eso-h2h-form').onsubmit = e => { e.preventDefault(); showH2H(); };
  $('#eso-list').onclick = e => {
    const p = e.target.closest('[data-eso-pl]'), h = e.target.closest('[data-eso-h2h]'), b = p || h;
    if (!b) return;
    const pre = p ? '#eso-pl' : '#eso-h2h';
    $(`${pre}-fmt`).value = b.dataset.fmt;
    if (b.dataset.line) $(`${pre}-line`).value = b.dataset.line;
    if (p) { $('#eso-pl').value = b.dataset.esoPl; H.showTab('eso-player'); showPlayer(); }
    else { [$('#eso-h2h-a').value, $('#eso-h2h-b').value] = b.dataset.esoH2h.split('|'); H.showTab('eso-h2h'); showH2H(); }
  };
  // While the page is on screen: countdowns every 15 seconds, fresh lines and results every minute.
  setInterval(() => {
    if (document.hidden || !on('eso-home')) return;
    if (Date.now() - E.at > REFRESH_MS) refresh();
    else $$('#eso-list [data-when]').forEach(x => { x.textContent = when({ start: +x.dataset.when }); });
  }, 15e3);
}
