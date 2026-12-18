// Courtside Edge — front end. All upstream data goes through the server's /api/proxy (cached):
// serve.ps1 on this computer, or the Cloudflare Functions in /functions when hosted.
import { fetchReportList } from './reports.js';
import { initOdds } from './odds.js';
import { initNfl, nflOnTab, nflSlip, nflGrade } from './nfl.js';
import { mlLoad, mlRender } from './moneyline.js';
import { breakdownHTML, factsHTML, commonFacts } from './casefile.js';
import { initSheets, followBtn, renderSheets } from './sheets.js';
import { LOTTO, lottoBuild, oneIn, lottoNote } from './lotto.js';
import { initEso, esoOnTab } from './eso.js';

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
// Depth charts + game logs. (site.web.api.espn.com has the same data but refuses requests from Cloudflare.)
const ESPN_WEB = 'https://site.api.espn.com/apis';
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build';
const POSITIONS = ['G', 'F', 'C'];
const POS_NAMES = { G: 'Guards', F: 'Forwards', C: 'Centers' };
const POS_SINGLE = { G: 'Guard', F: 'Forward', C: 'Center' };
const INJ_STATUSES = ['Out', 'Doubtful', 'Questionable', 'Probable', 'Available'];
const INJ_REFRESH_MS = 5 * 60 * 1000;
const HOME_REFRESH_MS = 2 * 60 * 1000;
const ESPN_ARTICLE = 'https://content.core.api.espn.com/v1/sports/news';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const proxy = u => `/api/proxy?u=${encodeURIComponent(u)}`;
const loading = msg => `<div class="loading"><div class="sk-wrap" aria-hidden="true"><div class="sk l1"></div><div class="sk c"></div><div class="sk l2"></div></div><div class="loading-msg">${esc(msg)}</div></div>`;
const errBox = e => `<div class="error">Couldn't load data: ${esc(e.message || e)}. Check your connection and that the local server is running, then try again.</div>`;
const fmt1 = n => (Number.isFinite(n) ? n.toFixed(1) : '–');
const pct = (m, a) => (a ? ((m / a) * 100).toFixed(1) + '%' : '–');
const headshot = id => `https://a.espncdn.com/i/headshots/nba/players/full/${id}.png`;
const fmtDate = d => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

// Same URL asked for twice at once (e.g. the slate scan and a game preview both want a game log): share one request.
const inflight = new Map();
function getJSON(u) {
  if (inflight.has(u)) return inflight.get(u);
  const p = (async () => {
    const r = await fetch(proxy(u));
    if (!r.ok) {
      let m = `${r.status} ${r.statusText}`;
      try { m = (await r.json()).error || m; } catch { }
      throw new Error(m);
    }
    return r.json();
  })().finally(() => inflight.delete(u));
  inflight.set(u, p);
  return p;
}

// Small notes the Office page reads to show what each agent last worked on (this browser only).
const officeNote = (key, value) => { try { localStorage.setItem(`courtside-edge.office.${key}`, JSON.stringify({ ...value, at: Date.now() })); } catch { } };

// ---------------------------------------------------------------- tabs
// NBA / NFL switch. Each sport has its own tabs; the Odds Calculator is shared.
const SPORT_KEY = 'courtside-edge.sport';
const SHARED_TABS = ['odds', 'sheets'];
let sport = 'nba', NBA_LABEL = 'NBA stats for smarter parlays';
const BNAV = { nba: ['home', 'game', 'parlay', 'check'], nfl: ['nfl-home', 'nfl-game', 'nfl-parlay', 'nfl-check'], eso: ['eso-home', 'eso-player', 'eso-h2h', 'odds'] };
const BNAV_STD = ['Home', 'Games', 'Builder', 'Check'], BNAV_NAMES = { eso: ['Picks', 'Players', 'H2H', 'Odds'] };
const HOME_TAB = { nba: 'home', nfl: 'nfl-home', eso: 'eso-home' }, SPORT_ICON = { nba: 'favicon.svg', nfl: 'football.svg', eso: 'soccer.svg' };
const sportOf = tab => tab.startsWith('nfl-') ? 'nfl' : tab.startsWith('eso-') ? 'eso' : 'nba';
function buildSheet() {
  $('#bsheet-grid').innerHTML = $$('.tabs .tab').filter(t => SHARED_TABS.includes(t.dataset.tab) || sportOf(t.dataset.tab) === sport)
    .map(t => `<button data-tab="${t.dataset.tab}">${t.innerHTML}</button>`).join('');
  $$('#bsheet-grid [data-tab]').forEach(b => b.onclick = () => showTab(b.dataset.tab));
}
function setSport(s) {
  if (s === sport) return;
  sport = s;
  try { localStorage.setItem(SPORT_KEY, s); } catch { }
  document.body.classList.toggle('sport-nfl', s === 'nfl');
  document.body.classList.toggle('sport-eso', s === 'eso');
  document.documentElement.classList.remove('pre-nfl');
  $$('.sport-switch button').forEach(b => b.classList.toggle('on', b.dataset.sport === s));
  $('.brand-ball').src = SPORT_ICON[s];
  $('link[rel="icon"]')?.setAttribute('href', SPORT_ICON[s]);
  $('.brand').dataset.goto = HOME_TAB[s];
  $('#season-label').textContent = s === 'eso' ? 'Esports soccer · over / under picks' : s === 'nfl' ? `${new Date().getMonth() < 6 ? new Date().getFullYear() - 1 : new Date().getFullYear()} NFL season · stats for smarter parlays` : NBA_LABEL;
  $$('#bnav [data-tab]').forEach((b, i) => { b.dataset.tab = BNAV[s][i]; b.lastChild.textContent = (BNAV_NAMES[s] || BNAV_STD)[i]; });
  buildSheet();
}
function showTab(name) {
  if (!SHARED_TABS.includes(name)) setSport(sportOf(name));
  if (name.startsWith('nfl-')) nflOnTab(name);
  esoOnTab(name);
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  $$('.panel').forEach(p => p.classList.toggle('active', p.id === `tab-${name}`));
  const on = $('.tab.active'), bar = $('.tabs');   // phones: keep the chosen tab visible in the swipeable row
  if (on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft += on.getBoundingClientRect().left - bar.getBoundingClientRect().left - (bar.clientWidth - on.offsetWidth) / 2;
  if (name === 'injuries' && !S.injLoadedAt) S.injLoadP = loadInjuries();
  if (name === 'banned') { renderBanned(); loadPlayerIndex(); }
  if (name === 'picks') initPicksTab();
  if (name === 'pvt' && S.pvt) renderPvtGames();
  if (name === 'parlay' && S.pb) renderPbGames();
  if (name === 'sheets') renderSheets();
  if ((name === 'home' || name === 'game') && Date.now() - (S.homeAt || 0) > HOME_REFRESH_MS) loadHome();
  // Phones: bottom bar (one of its four tabs, or More for the rest) and the More sheet.
  const inBar = $$('#bnav [data-tab]').some(b => b.dataset.tab === name);
  $$('#bnav button').forEach(b => b.classList.toggle('on', b.dataset.tab === name || (!inBar && b.hasAttribute('data-more'))));
  $$('#bsheet-grid button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  $('#bsheet') && ($('#bsheet').hidden = true);
  window.scrollTo({ top: 0 });
}
$$('.tab').forEach(t => t.onclick = () => showTab(t.dataset.tab));
// Phone bottom bar + More sheet (built from the same tab list, so it stays in step with it).
buildSheet();
$$('#bnav [data-tab]').forEach(b => b.onclick = () => showTab(b.dataset.tab));
$$('.sport-switch button').forEach(b => b.onclick = () => showTab(HOME_TAB[b.dataset.sport]));
$('#bnav [data-slip]').onclick = () => $('#slip-open').click();
$('#bnav [data-more]').onclick =() => { $('#bsheet').hidden = !$('#bsheet').hidden; };
$('#bsheet').onclick = e => { if (e.target.id === 'bsheet') $('#bsheet').hidden = true; };
$$('#bnav button').forEach(b => b.classList.toggle('on', b.dataset.tab === 'home'));
$$('[data-goto]').forEach(b => b.onclick = () => showTab(b.dataset.goto));   // reads data-goto at click time (the brand changes with the sport)

// ---------------------------------------------------------------- shared data
const S = { teams: [], teamById: {}, rosters: {}, gamelogs: {}, nGames: 5, propStat: 'PTS', propLine: null, h2hStat: 'PTS', h2h: null,
  injStatus: new Set(INJ_STATUSES), injOfficial: null, injNotes: null, injReport: null, injLoadedAt: 0,
  injDate: null, injList: null, injParsed: {}, injFollowLatest: true };

async function loadTeams() {
  const d = await getJSON(`${ESPN}/teams`);
  S.teams = d.sports[0].leagues[0].teams.map(x => x.team).filter(t => t.isActive !== false).map(t => ({
    id: String(t.id), abbr: t.abbreviation, name: t.displayName, short: t.shortDisplayName,
    color: '#' + (t.color || '444444'), logo: t.logos?.[0]?.href,
  })).sort((a, b) => a.name.localeCompare(b.name));
  S.teams.forEach(t => S.teamById[t.id] = t);
}

const teamOptions = (sel) => S.teams.map(t => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(t.name)}</option>`).join('');

// Roster positions are ESPN's own G / F / C. The depth chart is only used to order players
// within a column and to spot depth-chart starters who didn't start the last game (☆).
async function loadRoster(teamId) {
  if (S.rosters[teamId]) return S.rosters[teamId];
  const [r, dc, last] = await Promise.all([
    getJSON(`${ESPN}/teams/${teamId}/roster`),
    getJSON(`${ESPN_WEB}/site/v2/sports/basketball/nba/teams/${teamId}/depthcharts`).catch(() => null),
    loadLastStarters(teamId).catch(() => null),
  ]);
  const ranks = {};
  const posMap = dc?.depthchart?.[0]?.positions || {};
  for (const key of ['pg', 'sg', 'sf', 'pf', 'c']) {
    (posMap[key]?.athletes || []).forEach((a, i) => (ranks[a.id] ||= []).push({ pos: key.toUpperCase(), idx: i }));
  }
  const players = (r.athletes || []).map(a => {
    const rk = (ranks[a.id] || []).sort((x, y) => x.idx - y.idx);
    const espnPos = a.position?.abbreviation || '';
    const pos = POSITIONS.includes(espnPos) ? espnPos : POSITIONS.find(p => espnPos.startsWith(p)) || null;
    return {
      id: String(a.id), name: a.displayName, jersey: a.jersey, pos, depth: rk[0]?.idx ?? 99, espnPos,
      height: a.displayHeight, weight: a.displayWeight, age: a.age, exp: a.experience?.years,
      headshot: a.headshot?.href || headshot(a.id), injury: a.injuries?.[0]?.status || null, teamId: String(teamId),
      startedLast: !!last?.ids.has(String(a.id)), depthStarter: rk[0]?.idx === 0,
      dcSlots: rk.map(x => x.pos), injuryDetail: a.injuries?.[0]?.details?.type || a.injuries?.[0]?.type?.description || '',
    };
  }).sort((a, b) => b.startedLast - a.startedLast || a.depth - b.depth || a.name.localeCompare(b.name));
  // Depth chart by slot (PG..C), in order, for projected matchups.
  const slots = {};
  for (const key of ['pg', 'sg', 'sf', 'pf', 'c']) slots[key.toUpperCase()] = (posMap[key]?.athletes || []).map(a => String(a.id));
  const out = { players, info: dc?.team || null, last, slots };
  S.rosters[teamId] = out;
  return out;
}

// Who started the team's most recent completed game (from that game's box score).
async function loadLastStarters(teamId) {
  const sch = await getJSON(`${ESPN}/teams/${teamId}/schedule`);
  const ev = (sch.events || []).filter(e => e.competitions?.[0]?.status?.type?.completed).sort((x, y) => new Date(y.date) - new Date(x.date))[0];
  if (!ev) return null;
  const sum = await getJSON(`${ESPN}/summary?event=${ev.id}`);
  const opp = ev.competitions[0].competitors.find(c => String(c.team.id) !== String(teamId));
  const ids = new Set(boxPlayers(sum, String(teamId)).filter(p => p.starter).map(p => p.id));
  return { ids, date: new Date(ev.date), opp: opp?.team?.abbreviation, home: opp?.homeAway === 'away' };
}

const starterMark = pl => pl.startedLast ? '<span class="star" title="Started the team\'s last game">★</span>'
  : pl.depthStarter ? '<span class="star hollow" title="Listed as a starter on the depth chart, but did not start the last game">☆</span>' : '';

function injBadge(status) {
  if (!status) return '';
  const s = status.toLowerCase();
  const cls = s.startsWith('out') ? 'b-out' : s.startsWith('doubt') ? 'b-doubtful' : s.startsWith('quest') ? 'b-questionable'
    : s.startsWith('prob') ? 'b-probable' : s.startsWith('avail') ? 'b-available' : s.includes('day') ? 'b-dtd' : 'b-other';
  return `<span class="badge ${cls}">${esc(status)}</span>`;
}

// ---------------------------------------------------------------- TEAMS tab (LeBron)
function renderTeamGrid() {
  $('#team-grid').innerHTML = S.teams.map(t => `
    <button class="team-card" style="--tc:${t.color}" data-team="${t.id}">
      <img src="${t.logo}" alt="" loading="lazy"><div><div class="nm">${esc(t.name)}</div><div class="ab">${t.abbr}</div></div>
    </button>`).join('');
  $$('#team-grid .team-card').forEach(b => b.onclick = () => openRoster(b.dataset.team));
}

async function openRoster(teamId) {
  S.openTeam = teamId;
  const t = S.teamById[teamId];
  const view = $('#roster-view');
  $('#team-grid').classList.add('hidden');
  view.classList.remove('hidden');
  view.innerHTML = loading(`Loading the ${t.name} roster…`);
  try {
    const { players, info, last } = await loadRoster(teamId);
    const cols = POSITIONS.map(p => ({ p, list: players.filter(x => x.pos === p) }));
    const unlisted = players.filter(x => !x.pos);
    const card = pl => `
      <button class="p-card" data-player="${pl.id}">
        <img src="${pl.headshot}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
        <div><div class="pn">${starterMark(pl)}${esc(pl.name)} ${banMark(pl.id, pl.name)}${injBadge(pl.injury)}</div>
        <div class="ps">#${esc(pl.jersey ?? '–')} · ${esc(pl.height ?? '')} · ${esc(pl.weight ?? '')}</div></div>
      </button>`;
    view.innerHTML = `
      <div class="roster-head" style="--tc:${t.color}">
        <img src="${t.logo}" alt="">
        <div><h2>${esc(t.name)}</h2>
          <div class="meta">${info ? `${esc(info.recordSummary || '')} · ${esc(info.standingSummary || '')}` : ''} · ${players.length} players</div></div>
        <div class="actions">
          <button class="btn ghost" id="r-back">← All teams</button>
          <button class="btn ghost" id="r-h2h">Head-to-head</button>
          <button class="btn ghost" id="r-inj">Injuries</button>
        </div>
      </div>
      <div class="pos-columns">
        ${cols.map(c => `<div class="pos-col"><h4>${c.p} <span>${POS_NAMES[c.p]}</span></h4>${c.list.map(card).join('') || '<div class="muted">—</div>'}</div>`).join('')}
      </div>
      ${unlisted.length ? `<h3 class="section-title">No position listed</h3>
        <div class="pos-columns">${unlisted.map(pl => `<div>${card(pl)}</div>`).join('')}</div>` : ''}
      <p class="muted"><span class="star">★</span> Started the last game${last ? ` (${fmtDate(last.date)} ${last.home ? 'vs' : '@'} ${esc(last.opp)})` : ''}
        &nbsp;·&nbsp; <span class="star hollow">☆</span> Depth-chart starter who didn't start that game (rest, injury, or a lineup change)
        <br>Positions are ESPN's roster listings (Guard / Forward / Center). Click a player to see recent games.</p>`;
    $('#r-back').onclick = () => { view.classList.add('hidden'); $('#team-grid').classList.remove('hidden'); };
    $('#r-h2h').onclick = () => { $('#h2h-a').value = teamId; showTab('h2h'); };
    $('#r-inj').onclick = () => { $('#inj-team').value = t.name; showTab('injuries'); renderInjuries(); };
    $$('#roster-view .p-card').forEach(b => b.onclick = () => openPlayer(teamId, b.dataset.player));
  } catch (e) { view.innerHTML = errBox(e) + `<p><button class="btn ghost" onclick="location.reload()">Reload</button></p>`; }
}

// ---------------------------------------------------------------- PLAYER tab (Kobe)
const STAT_DEFS = {
  PTS: g => g.pts, REB: g => g.reb, AST: g => g.ast, '3PM': g => g.tpm, STL: g => g.stl, BLK: g => g.blk, TO: g => g.to,
  PRA: g => g.pts + g.reb + g.ast, PR: g => g.pts + g.reb, PA: g => g.pts + g.ast, RA: g => g.reb + g.ast, MIN: g => g.min,
};

async function loadGamelog(pid) {
  if (S.gamelogs[pid]) return S.gamelogs[pid];
  const d = await getJSON(`${ESPN_WEB}/common/v3/sports/basketball/nba/athletes/${pid}/gamelog`);
  return (S.gamelogs[pid] = parseGamelog(d));
}

// One ESPN game log (any season) → games newest first. Skips preseason and games without a stat line.
function parseGamelog(d) {
  const L = d.labels || [];
  const games = [], seen = new Set();
  for (const st of d.seasonTypes || []) {
    if (/preseason/i.test(st.displayName || '')) continue;
    for (const cat of st.categories || []) for (const ev of cat.events || []) {
      if (seen.has(ev.eventId)) continue;
      const meta = d.events?.[ev.eventId];
      if (!meta || !ev.stats) continue;
      seen.add(ev.eventId);
      const v = Object.fromEntries(L.map((l, i) => [l, ev.stats[i]]));
      const mk = s => String(s || '0-0').split('-').map(Number);
      const [fgm, fga] = mk(v.FG), [tpm, tpa] = mk(v['3PT']), [ftm, fta] = mk(v.FT);
      games.push({
        id: ev.eventId, date: new Date(meta.gameDate), opp: meta.opponent?.abbreviation, oppLogo: meta.opponent?.logo,
        oppId: String(meta.opponent?.id ?? ''), team: meta.team?.abbreviation || '',
        atVs: meta.atVs, result: meta.gameResult, score: meta.score, note: meta.eventNote || '', season: st.displayName,
        min: +v.MIN || 0, pts: +v.PTS || 0, reb: +v.REB || 0, ast: +v.AST || 0, stl: +v.STL || 0, blk: +v.BLK || 0,
        to: +v.TO || 0, pf: +v.PF || 0, fgm, fga, tpm, tpa, ftm, fta,
      });
    }
  }
  games.sort((a, b) => b.date - a.date);
  return games;
}

const avg = (games, f) => games.length ? games.reduce((s, g) => s + f(g), 0) / games.length : NaN;

async function openPlayer(teamId, playerId) {
  showTab('player');
  $('#pl-team').value = teamId;
  await fillPlayerSelect(teamId);
  $('#pl-player').value = playerId;
  S.propLine = null;
  renderPlayer();
}

async function fillPlayerSelect(teamId) {
  const sel = $('#pl-player');
  if (!teamId) { sel.innerHTML = '<option value="">Pick a team first</option>'; return; }
  sel.innerHTML = '<option>Loading…</option>';
  const { players } = await loadRoster(teamId);
  const groups = [...POSITIONS, null].map(p => {
    const list = players.filter(x => x.pos === p);
    if (!list.length) return '';
    return `<optgroup label="${p ? POS_NAMES[p] : 'Other'}">${list.map(x => `<option value="${x.id}">${x.startedLast ? '★ ' : ''}${Ban.active(x.id, x.name) ? '🚫 ' : ''}${esc(x.name)}${x.injury ? ` (${esc(x.injury)})` : ''}</option>`).join('')}</optgroup>`;
  }).join('');
  sel.innerHTML = `<option value="">Select a player</option>${groups}`;
}

async function renderPlayer() {
  const teamId = $('#pl-team').value, pid = $('#pl-player').value;
  const view = $('#player-view');
  if (!pid) { view.innerHTML = '<p class="empty">Pick a player to see their recent games.</p>'; return; }
  const t = S.teamById[teamId];
  const pl = (await loadRoster(teamId)).players.find(x => x.id === pid)
    || { id: pid, name: 'Player', headshot: headshot(pid), espnPos: '' };   // e.g. traded since a head-to-head game
  view.innerHTML = loading(`Pulling ${pl.name}'s game log…`);
  let all;
  try { all = await loadGamelog(pid); } catch (e) { view.innerHTML = errBox(e); return; }
  const n = S.nGames;
  const games = all.slice(0, n);
  S.currentPlayer = { pl, t };
  const ban = Ban.active(pl.id, pl.name);
  const head = `
    <div class="player-head" style="--tc:${t.color}">
      <img class="hs" src="${pl.headshot}" alt="" onerror="this.style.visibility='hidden'">
      <div><h2>${starterMark(pl)}${esc(pl.name)} ${banMark(pl.id, pl.name)}${injBadge(pl.injury)}</h2>
        <div class="meta">${esc(t.name)} · #${esc(pl.jersey ?? '–')} · ${pl.pos ? POS_SINGLE[pl.pos] : esc(pl.espnPos)}</div>
        <div class="meta">${esc(pl.height ?? '')} · ${esc(pl.weight ?? '')}${pl.age ? ` · Age ${pl.age}` : ''}${pl.exp != null ? ` · ${pl.exp ? pl.exp + ' yrs exp' : 'Rookie'}` : ''}</div>
        ${ban ? `<div class="ban-note">🚫 On your banned list since ${new Date(ban.bannedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}: “${esc(ban.reason)}”</div>` : ''}
      </div>
      <div class="ph-actions">${ban ? '<button class="btn ghost" id="pl-ban-view">View banned list</button>'
        : '<button class="btn ghost" id="pl-ban">🚫 Ban him</button>'}</div>
    </div>`;
  if (!games.length) { view.innerHTML = head + '<p class="empty">No regular-season or playoff games logged yet this season.</p>'; return; }

  const kpi = (label, f, digits = 1) => {
    const a = avg(games, f), s = avg(all, f);
    return `<div class="kpi"><div class="k">${label} · avg</div><div class="v">${Number.isFinite(a) ? a.toFixed(digits) : '–'}</div>
      <div class="s">Season ${Number.isFinite(s) ? s.toFixed(digits) : '–'} <span style="color:${a >= s ? 'var(--good)' : 'var(--bad)'}">${a >= s ? '▲' : '▼'}</span></div>
      <div class="per" title="Each game, newest first">${games.map(g => `<span>${f(g)}</span>`).join('')}</div></div>`;
  };
  const sumF = k => games.reduce((s, g) => s + g[k], 0);
  const kpis = `<div class="kpis">
    ${kpi('Points', g => g.pts)}${kpi('Rebounds', g => g.reb)}${kpi('Assists', g => g.ast)}${kpi('3PM', g => g.tpm)}
    ${kpi('PRA', STAT_DEFS.PRA)}${kpi('Minutes', g => g.min)}
    <div class="kpi"><div class="k">FG% / 3P%</div><div class="v" style="font-size:17px">${pct(sumF('fgm'), sumF('fga'))}</div><div class="s">3P ${pct(sumF('tpm'), sumF('tpa'))}</div>
      <div class="per" title="FG% each game, newest first">${games.map(g => `<span>${g.fga ? Math.round(g.fgm / g.fga * 100) : '–'}</span>`).join('')}</div></div>
  </div>
  <p class="muted" style="margin:-6px 0 14px">Small numbers under each average = that stat in each game, newest first. Full box line for every game is in the table below.</p>`;

  // Prop line checker
  const f = STAT_DEFS[S.propStat];
  if (S.propLine == null) S.propLine = Math.max(0.5, Math.round(avg(games, f)) - 0.5);
  const line = S.propLine;
  const vals = games.map(f);
  const overs = vals.filter(v => v > line).length;
  const max = Math.max(line, ...vals, 1) * 1.1;
  const chrono = [...games].reverse();
  const prop = `<div class="prop-box">
    <h3>Prop line check · last ${games.length}</h3>
    <div class="controls" style="margin-bottom:6px">
      <label>Stat <select id="prop-stat">${Object.keys(STAT_DEFS).map(k => `<option ${k === S.propStat ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      <label>Line <input id="prop-line" type="number" step="0.5" min="0" value="${line}"></label>
      <button class="btn ghost" id="prop-slip-over">+ Over ${line} to slip</button>
      <button class="btn ghost" id="prop-slip-under">+ Under ${line} to slip</button>
    </div>
    <div class="prop-result">Over <b>${line}</b> ${esc(S.propStat)} in <b class="${overs / games.length >= 0.6 ? 'win' : overs / games.length <= 0.4 ? 'loss' : ''}">${overs} of ${games.length}</b> games
      (${Math.round(overs / games.length * 100)}%) · average ${fmt1(avg(games, f))} · season ${fmt1(avg(all, f))}</div>
    <div class="bars">
      ${chrono.map(g => { const v = f(g); return `<div class="bar ${v > line ? 'over' : 'under'}" title="${fmtDate(g.date)} ${g.atVs} ${g.opp}: ${v}">
        <div class="val">${v}</div><div class="fill" style="height:${v / max * 100}%"></div></div>`; }).join('')}
      <div class="line-mark" style="bottom:${line / max * 100}%"><span>${line}</span></div>
    </div>
    <div class="bar-labels">${chrono.map(g => `<span>${g.atVs === '@' ? '@' : ''}${esc(g.opp)}<br>${fmtDate(g.date)}</span>`).join('')}</div>
  </div>`;

  const seasonPts = avg(all, g => g.pts);
  const rows = games.map(g => `<tr>
    <td class="l">${fmtDate(g.date)}</td><td class="l">${g.atVs} ${esc(g.opp)}</td>
    <td class="l"><span class="${g.result === 'W' ? 'win' : 'loss'}">${esc(g.result)}</span> ${esc(g.score)}</td>
    <td>${g.min}</td><td class="${g.pts >= seasonPts * 1.2 ? 'hot' : g.pts <= seasonPts * 0.8 ? 'cold' : ''}">${g.pts}</td>
    <td>${g.reb}</td><td>${g.ast}</td><td>${g.pts + g.reb + g.ast}</td>
    <td>${g.fgm}-${g.fga}</td><td class="muted">${pct(g.fgm, g.fga)}</td><td>${g.tpm}-${g.tpa}</td><td class="muted">${pct(g.tpm, g.tpa)}</td>
    <td>${g.ftm}-${g.fta}</td><td class="muted">${pct(g.ftm, g.fta)}</td>
    <td>${g.stl}</td><td>${g.blk}</td><td>${g.to}</td><td>${g.pf}</td>
    <td class="l muted">${esc(g.note)}</td></tr>`).join('');
  const A = k => fmt1(avg(games, x => x[k]));
  const table = `<div class="table-wrap"><table>
    <thead><tr><th class="l">Date</th><th class="l">Opp</th><th class="l">Result</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>PRA</th>
      <th>FG</th><th>FG%</th><th>3PT</th><th>3P%</th><th>FT</th><th>FT%</th><th>STL</th><th>BLK</th><th>TO</th><th>PF</th><th class="l">Note</th></tr></thead>
    <tbody>${rows}
      <tr class="avg"><td class="l" colspan="3">Average (last ${games.length})</td><td>${A('min')}</td><td>${A('pts')}</td><td>${A('reb')}</td><td>${A('ast')}</td>
      <td>${fmt1(avg(games, STAT_DEFS.PRA))}</td><td>${A('fgm')}-${A('fga')}</td><td>${pct(sumF('fgm'), sumF('fga'))}</td>
      <td>${A('tpm')}-${A('tpa')}</td><td>${pct(sumF('tpm'), sumF('tpa'))}</td><td>${A('ftm')}-${A('fta')}</td><td>${pct(sumF('ftm'), sumF('fta'))}</td>
      <td>${A('stl')}</td><td>${A('blk')}</td><td>${A('to')}</td><td>${A('pf')}</td><td></td></tr>
    </tbody></table></div>
    <p class="muted">Games the player sat out (DNP / inactive) aren't in the log. Green points = 20%+ above his season average; red = 20%+ below.</p>`;

  view.innerHTML = head + kpis + prop + table;
  officeNote('kobe', { player: pl.name, team: t.abbr, n: games.length, pts: +fmt1(avg(games, g => g.pts)), seasonPts: +fmt1(avg(all, g => g.pts)) });
  $('#prop-stat').onchange = e => { S.propStat = e.target.value; S.propLine = null; renderPlayer(); };
  $('#prop-line').onchange = e => { S.propLine = Math.max(0, parseFloat(e.target.value) || 0); renderPlayer(); };
  const toSlip = side => Slip.add({ playerId: pl.id, name: pl.name, teamId: t.id, team: t.abbr, stat: S.propStat, line, side });
  $('#prop-slip-over').onclick = () => toSlip('over');
  $('#prop-slip-under').onclick = () => toSlip('under');
}

function initPlayerTab() {
  $('#pl-team').innerHTML = `<option value="">Select a team</option>${teamOptions()}`;
  $('#pl-team').onchange = async e => { await fillPlayerSelect(e.target.value); renderPlayer(); };
  $('#pl-player').onchange = () => { S.propLine = null; renderPlayer(); };
  $('#player-view').addEventListener('click', e => {
    if (e.target.closest('#pl-ban')) banFromPlayerPage(S.currentPlayer.pl, S.currentPlayer.t);
    if (e.target.closest('#pl-ban-view')) showTab('banned');
  });
  $$('#pl-n button').forEach(b => b.onclick = () => {
    S.nGames = +b.dataset.n; S.propLine = null;
    $$('#pl-n button').forEach(x => x.classList.toggle('on', x === b));
    renderPlayer();
  });
}

// ---------------------------------------------------------------- HEAD-TO-HEAD tab (Bird)
const TEAM_STAT_ROWS = [
  ['FG', 'Field goals'], ['Field Goal %', 'FG%'], ['3PT', '3-pointers'], ['Three Point %', '3P%'], ['FT', 'Free throws'],
  ['Free Throw %', 'FT%'], ['Rebounds', 'Rebounds'], ['Offensive Rebounds', 'Off. rebounds'], ['Assists', 'Assists'],
  ['Steals', 'Steals'], ['Blocks', 'Blocks'], ['Total Turnovers', 'Turnovers'], ['Points in Paint', 'Points in paint'],
  ['Fast Break Points', 'Fast-break pts'], ['Points Conceded Off Turnovers', 'Pts off turnovers'], ['Largest Lead', 'Largest lead'],
];

async function runH2H() {
  const a = $('#h2h-a').value, b = $('#h2h-b').value;
  const view = $('#h2h-view');
  if (!a || !b || a === b) { view.innerHTML = '<p class="empty">Pick two different teams.</p>'; return; }
  const A = S.teamById[a], B = S.teamById[b];
  view.innerHTML = loading(`Finding every ${A.abbr}–${B.abbr} game this season…`);
  try {
    const sch = await getJSON(`${ESPN}/teams/${a}/schedule`);
    const meets = (sch.events || []).filter(e => e.competitions?.[0]?.competitors?.some(c => String(c.team.id) === b));
    const done = meets.filter(e => e.competitions[0].status?.type?.completed).sort((x, y) => new Date(x.date) - new Date(y.date));
    const upcoming = meets.filter(e => !e.competitions[0].status?.type?.completed);
    const [sums] = await Promise.all([
      Promise.all(done.map(e => getJSON(`${ESPN}/summary?event=${e.id}`))),
      Promise.all([loadRoster(a), loadRoster(b)]).catch(() => null),   // for position labels and starter marks
    ]);
    S.h2h = { a, b, done, upcoming, sums };
    renderH2H();
  } catch (e) { view.innerHTML = errBox(e); }
}

function boxPlayers(sum, teamId) {
  const side = sum.boxscore?.players?.find(p => String(p.team.id) === teamId);
  const st = side?.statistics?.[0];
  if (!st) return [];
  const L = st.labels;
  return st.athletes.map(x => {
    const v = Object.fromEntries(L.map((l, i) => [l, x.stats?.[i]]));
    const n = k => +v[k] || 0;
    const split = k => String(v[k] || '0-0').split('-').map(s => +s || 0);
    const [tpm, tpa] = split('3PT'), [fgm, fga] = split('FG'), [ftm, fta] = split('FT');
    return { id: String(x.athlete.id), name: x.athlete.displayName, pos: x.athlete.position?.abbreviation, starter: x.starter,
      dnp: x.didNotPlay || !x.stats?.length, reason: x.reason,
      g: { pts: n('PTS'), reb: n('REB'), ast: n('AST'), tpm, tpa, fgm, fga, ftm, fta, stl: n('STL'), blk: n('BLK'), to: n('TO'),
        min: n('MIN'), dreb: n('DREB'), pm: parseInt(v['+/-'], 10) || 0 } };
  });
}

function renderH2H() {
  const { a, b, done, upcoming, sums } = S.h2h;
  const A = S.teamById[a], B = S.teamById[b];
  const view = $('#h2h-view');
  const upTxt = upcoming.length ? `<div class="upcoming">Still to play: ${upcoming.map(e => {
    const c = e.competitions[0], home = c.competitors.find(x => x.homeAway === 'home');
    return `${new Date(e.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} (${String(home.team.id) === a ? 'vs ' + B.abbr : '@ ' + B.abbr})`;
  }).join(' · ')}</div>` : '';
  if (!done.length) {
    view.innerHTML = `<p class="empty">${esc(A.name)} and ${esc(B.name)} haven't played each other yet this season.</p>${upTxt}`;
    return;
  }

  // Series + game cards
  let wa = 0, wb = 0;
  const cards = done.map((e, i) => {
    const comps = e.competitions[0].competitors;
    const ca = comps.find(c => String(c.team.id) === a), cb = comps.find(c => String(c.team.id) === b);
    const sa = +(ca.score?.value ?? ca.score), sb = +(cb.score?.value ?? cb.score);
    sa > sb ? wa++ : wb++;
    const home = ca.homeAway === 'home' ? A : B;
    const row = (t, s, w) => `<div class="row ${w ? 'w' : 'l'}"><img src="${t.logo}" alt=""> ${esc(t.name)} <span class="sc">${s}</span></div>`;
    const note = e.competitions[0].notes?.[0]?.headline || '';
    return `<div class="game-card"><div class="gd">Game ${i + 1} · ${new Date(e.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · at ${esc(home.short || home.name)}${note ? ' · ' + esc(note) : ''}</div>
      ${row(A, sa, sa > sb)}${row(B, sb, sb > sa)}<div class="gd" style="margin:6px 0 0">Margin ${Math.abs(sa - sb)} · Total ${sa + sb}</div></div>`;
  }).join('');
  const lead = wa === wb ? `Season series tied ${wa}-${wb}` : `${wa > wb ? A.abbr : B.abbr} leads the season series ${Math.max(wa, wb)}-${Math.min(wa, wb)}`;
  officeNote('bird', { a: A.abbr, b: B.abbr, lead, games: done.length });

  // Team stats table
  const statOf = (sum, tid, label) => sum.boxscore?.teams?.find(t => String(t.team.id) === tid)?.statistics?.find(s => s.label === label)?.displayValue ?? '–';
  const scoreOf = (e, tid) => { const c = e.competitions[0].competitors.find(x => String(x.team.id) === tid); return +(c.score?.value ?? c.score); };
  const avgVal = vals => {
    if (vals.some(v => /^\d+-\d+$/.test(v))) {
      const parts = vals.map(v => v.split('-').map(Number));
      return `${fmt1(parts.reduce((s, p) => s + p[0], 0) / parts.length)}-${fmt1(parts.reduce((s, p) => s + p[1], 0) / parts.length)}`;
    }
    const nums = vals.map(parseFloat).filter(Number.isFinite);
    return nums.length ? fmt1(nums.reduce((s, x) => s + x, 0) / nums.length) : '–';
  };
  const multi = done.length > 1;
  const gHead = done.map((e, i) => `<th colspan="2">Game ${i + 1} · ${fmtDate(new Date(e.date))}</th>`).join('') + (multi ? '<th colspan="2">Average</th>' : '');
  const sub = done.map(() => `<th>${A.abbr}</th><th>${B.abbr}</th>`).join('') + (multi ? `<th>${A.abbr}</th><th>${B.abbr}</th>` : '');
  const ptsRow = `<tr><td class="l"><b>Points</b></td>${done.map(e => `<td><b>${scoreOf(e, a)}</b></td><td><b>${scoreOf(e, b)}</b></td>`).join('')}
    ${multi ? `<td><b>${fmt1(avg(done, e => scoreOf(e, a)))}</b></td><td><b>${fmt1(avg(done, e => scoreOf(e, b)))}</b></td>` : ''}</tr>`;
  const statRows = TEAM_STAT_ROWS.map(([label, nice]) => {
    const va = sums.map(s => statOf(s, a, label)), vb = sums.map(s => statOf(s, b, label));
    if (va.every(v => v === '–')) return '';
    return `<tr><td class="l">${nice}</td>${va.map((v, i) => `<td>${esc(v)}</td><td>${esc(vb[i])}</td>`).join('')}
      ${multi ? `<td>${avgVal(va.filter(v => v !== '–'))}</td><td>${avgVal(vb.filter(v => v !== '–'))}</td>` : ''}</tr>`;
  }).join('');
  const teamTable = `<div class="table-wrap"><table><thead><tr><th class="l" rowspan="2">Team stat</th>${gHead}</tr><tr>${sub}</tr></thead>
    <tbody>${ptsRow}${statRows}</tbody></table></div>`;

  // Player comparison
  const f = STAT_DEFS[S.h2hStat];
  const playerRows = tid => {
    const map = new Map();
    sums.forEach((s, gi) => boxPlayers(s, tid).forEach(p => {
      if (!map.has(p.id)) map.set(p.id, { id: p.id, name: p.name, pos: p.pos, per: Array(sums.length).fill(null) });
      map.get(p.id).per[gi] = p.dnp ? { dnp: true, reason: p.reason } : p.g;
    }));
    const list = [...map.values()].map(p => {
      const played = p.per.filter(x => x && !x.dnp);
      return { ...p, n: played.length, avg: played.length ? avg(played, f) : -1 };
    }).filter(p => p.n > 0).sort((x, y) => y.avg - x.avg);
    const rp = id => S.rosters[tid]?.players.find(x => x.id === id);
    return list.map(p => `<tr><td class="l">${rp(p.id) ? starterMark(rp(p.id)) : ''}<a href="#" data-open-player="${p.id}" data-team="${tid}">${esc(p.name)}</a> ${banMark(p.id, p.name)}
      <span class="muted">${esc(rp(p.id)?.pos || p.pos || '')}${rp(p.id) ? '' : ' · no longer on roster'}</span></td>
      ${p.per.map(g => g == null ? '<td class="muted">—</td>' : g.dnp ? `<td class="muted" title="${esc(g.reason || '')}">DNP</td>` : `<td>${f(g)}</td>`).join('')}
      <td><b>${fmt1(p.avg)}</b></td><td>${p.n}</td></tr>`).join('');
  };
  const plHead = `<tr><th class="l">Player</th>${done.map((e, i) => `<th>G${i + 1} · ${fmtDate(new Date(e.date))}</th>`).join('')}<th>Avg</th><th>GP</th></tr>`;
  const playerTable = `
    <div class="controls"><div class="chips" id="h2h-stat">${Object.keys(STAT_DEFS).map(k => `<button class="chip ${k === S.h2hStat ? 'on' : ''}" data-k="${k}">${k}</button>`).join('')}</div></div>
    <div class="table-wrap"><table><thead>${plHead}</thead><tbody>
      <tr class="team-sep"><td colspan="${done.length + 3}">${esc(A.name)}</td></tr>${playerRows(a)}
      <tr class="team-sep"><td colspan="${done.length + 3}">${esc(B.name)}</td></tr>${playerRows(b)}
    </tbody></table></div>
    <p class="muted">“—” = not on the roster or not in that game's box score. Click a player for his last 5/10 games.</p>`;

  view.innerHTML = `<div class="series-summary"><b>${esc(lead)}</b> <span class="muted">· ${done.length} game${done.length > 1 ? 's' : ''} played</span></div>
    <div class="series">${cards}</div>${upTxt}
    <h3 class="section-title">Team stats by meeting</h3>${teamTable}
    <h3 class="section-title">Player stats in these meetings · ${esc(S.h2hStat)}</h3>${playerTable}`;
  $$('#h2h-stat .chip').forEach(c => c.onclick = () => { S.h2hStat = c.dataset.k; renderH2H(); });
  $$('#h2h-view [data-open-player]').forEach(x => x.onclick = ev => { ev.preventDefault(); openPlayer(x.dataset.team, x.dataset.openPlayer); });
}

function initH2HTab() {
  const def = id => S.teams.find(t => t.abbr === id)?.id;
  $('#h2h-a').innerHTML = teamOptions(def('BOS'));
  $('#h2h-b').innerHTML = teamOptions(def('PHI'));
  $('#h2h-go').onclick = runH2H;
  $('#h2h-a').onchange = $('#h2h-b').onchange = runH2H;
}

// ---------------------------------------------------------------- INJURY tab (Magic)
let pdfjsLib = null;
async function getPdfJs() {
  if (!pdfjsLib) {
    pdfjsLib = await import(`${PDFJS}/pdf.min.mjs`);
    pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS}/pdf.worker.min.mjs`;
  }
  return pdfjsLib;
}

// Turns the official NBA injury report PDF into rows. The PDF is a table:
// Game Date | Game Time | Matchup | Team | Player Name | Current Status | Reason
// Blank cells mean "same as the row above", and long reasons wrap onto a second line.
async function parseInjuryPdf(buf) {
  const pdfjs = await getPdfJs();
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  // pdf.js hands back one item per word. Words in Date..Status columns form "anchor" rows; a long Reason wraps onto
  // lines just above and below its anchor (it is vertically centred), so each reason line joins the nearest anchor row.
  const rows = [];
  const cur = { date: '', time: '', matchup: '', team: '' };
  let cols = null;
  const groupByY = (words, tol) => {
    const out = [];
    for (const w of [...words].sort((m, n) => n.y - m.y || m.x - n.x)) {
      const g = out[out.length - 1];
      if (g && Math.abs(g.y - w.y) <= tol) g.words.push(w); else out.push({ y: w.y, words: [w] });
    }
    return out;
  };
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const items = tc.items.filter(i => i.str && i.str.trim()).map(i => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5] }));
    const mu = items.find(i => /^Matchup$/i.test(i.s));
    let headerY = Infinity;
    if (mu) {
      const hdr = items.filter(i => Math.abs(i.y - mu.y) < 2).sort((m, n) => m.x - n.x);
      const games = hdr.filter(i => /^Game$/i.test(i.s));
      const at = re => hdr.find(i => re.test(i.s))?.x;
      const c = [['date', games[0]?.x], ['time', games[1]?.x], ['matchup', mu.x], ['team', at(/^Team$/i)],
        ['player', at(/^Player$/i)], ['status', at(/^Current$/i)], ['reason', at(/^Reason$/i)]];
      if (c.every(([, x]) => x != null)) { cols = c.map(([k, x]) => ({ k, x })); headerY = mu.y; }
    }
    if (!cols) continue;
    const colOf = x => { let k = cols[0].k; for (const c of cols) if (x + 4 >= c.x) k = c.k; return k; };
    const footerY = items.find(i => /^Page$/i.test(i.s))?.y ?? -Infinity;
    const titleY = items.find(i => /^Report:$/i.test(i.s))?.y ?? Infinity;   // "Injury Report: 12/10/26 08:30 AM" on every page
    const body = items.filter(i => i.y < headerY - 2 && i.y < titleY - 2 && Math.abs(i.y - footerY) > 2).map(i => ({ ...i, k: colOf(i.x) }));
    const anchors = groupByY(body.filter(i => i.k !== 'reason'), 2);
    anchors.forEach(a => {
      a.cells = {};
      a.words.sort((m, n) => m.x - n.x).forEach(w => a.cells[w.k] = a.cells[w.k] ? `${a.cells[w.k]} ${w.s}` : w.s);
      a.reason = [];
    });
    if (!anchors.length) continue;
    const carried = rows[rows.length - 1];   // last row of the previous page
    for (const line of groupByY(body.filter(i => i.k === 'reason'), 2)) {
      const text = line.words.sort((m, n) => m.x - n.x).map(w => w.s).join(' ');
      if (carried && line.y - anchors[0].y > 12) { carried.reason += ' ' + text; continue; }   // reason wrapped across the page break
      const near = anchors.reduce((best, a) => Math.abs(a.y - line.y) < Math.abs(best.y - line.y) ? a : best);
      near.reason.push({ y: line.y, text });
    }
    let prevY = null;
    for (const a of anchors) {
      const c = a.cells;
      const reason = a.reason.sort((m, n) => n.y - m.y).map(r => r.text).join(' ').replace(/\s+/g, ' ').trim();
      if (c.date) cur.date = c.date;
      if (c.time) cur.time = c.time;
      if (c.matchup) cur.matchup = c.matchup;
      if (c.player || c.status) {
        if (c.team) cur.team = c.team;
        const nm = (c.player || '').split(',').map(s => s.trim());
        rows.push({ ...cur, player: nm.length === 2 ? `${nm[1]} ${nm[0]}` : c.player || '', status: c.status || '', reason });
      } else if (/NOT YET SUBMITTED/i.test(reason + ' ' + Object.values(c).join(' '))) {
        if (c.team) cur.team = c.team;
        rows.push({ ...cur, player: '', status: 'Not yet submitted', reason: 'Team has not submitted its report yet' });
      } else if (c.team) {
        // a long team name wrapped onto a second line
        if (prevY != null && prevY - a.y < 15 && rows.length) { cur.team += ' ' + c.team; rows[rows.length - 1].team = cur.team; }
        else cur.team = c.team;
      }
      prevY = a.y;
    }
  }
  rows.forEach(r => r.reason = r.reason.replace(/(\w)- (\w)/g, '$1-$2').replace(/\s+/g, ' ').trim());
  return rows;
}

// The report list works like nba.com/players/injury-report: one button per 15-minute report for the chosen day.
// Only the report you pick (or the newest, by default) is downloaded and parsed; parsed reports are kept in memory.
const shiftDate = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

async function loadInjuries(fresh = false) {
  S.injLoadedAt = Date.now();
  if (!S.injList) $('#inj-reports').innerHTML = loading('Finding today\'s official NBA injury reports…');
  if (!S.injNotes || fresh) $('#inj-notes').innerHTML = loading('Loading injury notes…');
  const notesP = getJSON(`${ESPN}/injuries`).then(d => {
    S.injNotes = (d.injuries || []).flatMap(t => (t.injuries || []).map(i => ({
      team: t.displayName, player: i.athlete?.displayName, pos: i.athlete?.position?.abbreviation || '', pid: i.athlete?.links?.[0]?.href?.match(/id\/(\d+)/)?.[1],
      status: i.status, date: i.date ? new Date(i.date) : null, short: i.shortComment, long: i.longComment,
      type: [i.details?.side, i.details?.type, i.details?.detail].filter(x => x && x !== 'Not Specified').join(' '),
      ret: i.details?.returnDate,
    })));
  }).catch(e => { S.injNotes = e; });
  const listP = loadReportList(fresh).then(() => {
    const reps = S.injList?.reports || [];
    const latest = reps[reps.length - 1];
    if (latest && (S.injFollowLatest || !S.injReport)) return selectReport(latest);
  });
  await Promise.all([notesP, listP]);
  renderInjuries();
}

async function loadReportList(fresh = false) {
  try {
    S.injList = await fetchReportList(S.injDate || '', fresh);
    if (!S.injDate) S.injDate = S.injList.date;
  } catch (e) { S.injList = e; }
  renderReportPicker();
}

async function selectReport(rep) {
  S.injReport = rep;
  renderReportPicker();
  if (!S.injParsed[rep.url]) {
    S.injOfficial = null;
    $('#inj-official').innerHTML = loading(`Reading the ${rep.label} ET report…`);
    try {
      const pdf = await fetch(proxy(rep.url));
      if (!pdf.ok) throw new Error(`PDF download failed (${pdf.status})`);
      S.injParsed[rep.url] = await parseInjuryPdf(await pdf.arrayBuffer());
    } catch (e) {
      if (S.injReport === rep) { S.injOfficial = e; renderInjuries(); }
      return;
    }
  }
  if (S.injReport !== rep) return;   // the user clicked another report while this one loaded
  S.injOfficial = S.injParsed[rep.url];
  loadPrevReport(rep);
  const cnt = s => S.injOfficial.filter(r => r.status === s).length;
  officeNote('magic', { report: rep.label, day: S.injList?.label, out: cnt('Out'), questionable: cnt('Questionable'), doubtful: cnt('Doubtful') });
  renderInjuries();
}

// ---- What changed since the previous report (same day)
const injKey = r => `${r.team}|${normName(r.player)}`;
async function loadPrevReport(rep) {
  const reps = S.injList?.reports || [];
  const i = reps.findIndex(r => r.url === rep.url);
  const prev = i > 0 ? reps[i - 1] : null;
  S.injPrev = { rep: prev, rows: null };
  if (!prev) return;
  try { await getParsedReport(prev); } catch { return; }   // no comparison if the older report can't be read
  if (S.injReport !== rep) return;
  S.injPrev = { rep: prev, rows: S.injParsed[prev.url] };
  renderInjuries();
}
function getParsedReport(rep) {
  S.injParsing ||= {};
  if (S.injParsed[rep.url]) return Promise.resolve(S.injParsed[rep.url]);
  return S.injParsing[rep.url] ||= (async () => {
    const pdf = await fetch(proxy(rep.url));
    if (!pdf.ok) throw new Error(`PDF download failed (${pdf.status})`);
    return S.injParsed[rep.url] = await parseInjuryPdf(await pdf.arrayBuffer());
  })().finally(() => { delete S.injParsing[rep.url]; });
}

// ---------------------------------------------------------------- NOTIFICATION BELL (injury report changes)
// Checks the official report every 5 minutes, compares each new report with the one before it and
// lists status changes, new players and removals. Read/unread state is kept in this browser only.
const BELL_KEY = 'courtside-edge.bell.v1';
const BELL_CHECK_MS = 5 * 60 * 1000;
const Bell = {
  load() { try { return JSON.parse(localStorage.getItem(BELL_KEY)) || {}; } catch { return {}; } },
  save(st) { try { localStorage.setItem(BELL_KEY, JSON.stringify(st)); } catch { } },
};
async function checkInjuryChanges() {
  let L;
  try { L = await fetchReportList('', false); } catch { return; }
  const reps = L.reports || [];
  let st = Bell.load();
  if (st.date !== L.date) st = { date: L.date, label: L.label, items: [], seen: [], done: [] };
  // Compare each report with the one before it, the last hour at most on first load.
  for (let i = Math.max(1, reps.length - 4); i < reps.length; i++) {
    const cur = reps[i], prev = reps[i - 1];
    if (st.done.includes(cur.url)) continue;
    let a, b;
    try { [a, b] = await Promise.all([getParsedReport(prev), getParsedReport(cur)]); } catch { continue; }
    const d = diffReports(a, b);
    const base = { at: cur.label, url: cur.url };
    for (const [k, ch] of d.byKey) {
      const r = d.curMap.get(k);
      st.items.push({ ...base, id: `${cur.url}|${k}`, key: k, kind: ch.kind, from: ch.from || '', to: r.status, player: r.player, team: r.team });
    }
    for (const r of d.removed) st.items.push({ ...base, id: `${cur.url}|${injKey(r)}|gone`, key: injKey(r), kind: 'removed', from: r.status, to: '', player: r.player, team: r.team });
    st.done.push(cur.url);
  }
  st.items = st.items.slice(-150);
  Bell.save(st);
  renderBell();
}
function bellUnread(st = Bell.load()) { return (st.items || []).filter(i => !st.seen.includes(i.id)); }
function renderBell() {
  const st = Bell.load(), items = st.items || [], unread = bellUnread(st);
  const n = unread.length;
  $('#bell-n').textContent = n > 99 ? '99+' : n;
  $('#bell-n').hidden = !n;
  $('#bell').classList.toggle('ring', n > 0);
  $('#bell').title = n ? `${n} new injury report change${n === 1 ? '' : 's'}` : 'Injury report changes';
  document.title = (n ? `(${n}) ` : '') + document.title.replace(/^\(\d+\+?\) /, '');
  const panel = $('#bell-panel');
  if (panel.hidden) return;
  injPosLookup();
  const slipNames = new Set(Slip.all().map(l => normName(l.name)));
  const abbr = name => S.teams.find(t => t.name === name)?.abbr || name;
  const line = i => i.kind === 'new' ? `<span class="chg chg-new">New</span> ${injBadge(i.to)}`
    : i.kind === 'removed' ? `<span class="chg chg-gone">Off the report</span> <span class="muted">was ${esc(i.from)}</span>`
    : changeBadge({ kind: 'changed', from: i.from, to: i.to });
  const list = [...items].reverse().slice(0, 40);
  panel.innerHTML = `<div class="bell-hd"><b>Injury report changes</b><span class="muted">${esc(st.label || '')}</span>
      ${n ? `<button class="btn ghost sm" id="bell-read">Mark all read</button>`
        : items.length ? `<button class="btn ghost sm" id="bell-clear" title="Remove these from the list">Clear</button>` : ''}</div>
    ${list.length ? `<div class="bell-list">${list.map(i => `
      <button class="bell-item ${st.seen.includes(i.id) ? '' : 'unread'}" data-id="${esc(i.id)}">
        <div class="bell-top">${posTag(i.team, i.player)}<b>${esc(i.player)}</b> <span class="muted">${esc(abbr(i.team))}</span>
          ${slipNames.has(normName(i.player)) ? '<span class="chg chg-slip">On your slip</span>' : ''}<span class="bell-at">${esc(i.at)}</span></div>
        <div class="bell-line">${line(i)}</div></button>`).join('')}</div>`
      : `<p class="muted bell-empty">All clear. The bell checks each new report (every 15 minutes from the NBA) and lights up when a player's status changes.</p>`}
    <button class="btn ghost sm bell-all" id="bell-open">Open the injury report →</button>`;
  $('#bell-read')?.addEventListener('click', e => { e.stopPropagation(); st.seen = items.map(i => i.id); Bell.save(st); renderBell(); });
  // Clearing keeps the list of reports already checked, so cleared changes don't come back.
  $('#bell-clear')?.addEventListener('click', e => { e.stopPropagation(); st.items = []; st.seen = []; Bell.save(st); renderBell(); });
  $('#bell-open').onclick = () => { closeBell(); showTab('injuries'); };
  panel.querySelectorAll('.bell-item').forEach(b => b.onclick = () => {
    const it = items.find(i => i.id === b.dataset.id);
    if (!st.seen.includes(it.id)) { st.seen.push(it.id); Bell.save(st); }
    closeBell(); renderBell();
    goToInjuryChange(it, st.date);
  });
}
function closeBell() { $('#bell-panel').hidden = true; $('#bell').setAttribute('aria-expanded', 'false'); }
async function goToInjuryChange(it, date) {
  showTab('injuries');
  await S.injLoadP;
  if (S.injDate !== date) await changeInjDay(date);
  const reps = S.injList?.reports || [];
  const rep = reps.find(r => r.url === it.url);
  if (rep) { S.injFollowLatest = rep === reps[reps.length - 1]; S.injChangesOnly = true; await selectReport(rep); }
  // Wait for the comparison to render, then scroll to the player's row and flash it.
  for (let i = 0; i < 120; i++) {
    if (S.injPrev?.rep && !S.injPrev.rows) { await new Promise(r => setTimeout(r, 250)); continue; }   // comparison still loading: the table will redraw
    await new Promise(r => setTimeout(r, 60));
    const row = it.kind !== 'removed' && [...$$('#inj-official tr[data-ik]')].find(r => r.dataset.ik === it.key);
    if (row) { row.scrollIntoView({ block: 'center' }); row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 2500); return; }
    if (it.kind === 'removed' && $('.chg-removed')) { $('.chg-box').scrollIntoView({ block: 'center' }); return; }
    await new Promise(r => setTimeout(r, 250));
  }
}
// ---------------------------------------------------------------- GAME PICKS (own tab)
// For one matchup: every rotation player's PTS / REB / AST / 3PM, scored on recent form, hit rate vs an estimated line,
// and how the opposing defense treats his position. Each pick is backed by his last 5 games.
const PICK_STATS = [   // key, label, game-log field, defense-by-position field, min season avg, scale
  { k: 'PTS', f: g => g.pts, d: 'pts', min: 8, scale: 6 },
  { k: 'REB', f: g => g.reb, d: 'reb', min: 3.5, scale: 3 },
  { k: 'AST', f: g => g.ast, d: 'ast', min: 2.5, scale: 2.5 },
  { k: '3PM', f: g => g.tpm, d: 'tpm', min: 1.2, scale: 1.2 },
];
const pickLineKey = (pid, k) => `${pid}|${k}`;
function scorePick(p, st, games, factor, lineOverride) {
  const season = games, l5 = games.slice(0, 5), l10 = games.slice(0, 10);
  const s = avg(season, st.f), a5 = avg(l5, st.f), a10 = avg(l10, st.f);
  const line = lineOverride ?? Math.max(0.5, Math.floor(s) + 0.5);   // nearest half-point, like a book's line: 1.2 -> 1.5, 21.7 -> 21.5
  const proj = (0.5 * a5 + 0.3 * a10 + 0.2 * s) * factor;
  const side = proj >= line ? 'over' : 'under';
  const hit = g => side === 'over' ? st.f(g) > line : st.f(g) < line;
  const h5 = l5.filter(hit).length, h10 = l10.filter(hit).length;
  const e = Math.min(1, Math.abs(proj - line) / st.scale);
  const score = Math.round(40 * e + 35 * (h10 / l10.length) + 25 * (h5 / l5.length));
  return { p, st, s, a5, a10, line, proj, side, h5, h10, n5: l5.length, n10: l10.length, factor, score,
    custom: lineOverride != null };
}
const pickTier = sc => sc >= 72 ? ['strong', 'Strong'] : sc >= 60 ? ['good', 'Good'] : ['lean', 'Lean'];

async function buildPicks(A, H) {
  const view = $('#pk-view');
  const key = `${A.id}-${H.id}`;
  S.pk = { key, A, H, picks: null };
  view.innerHTML = loading(`Loading ${esc(A.name)} and ${esc(H.name)}…`);
  let ra, rh;
  try { [ra, rh] = await Promise.all([loadRoster(A.id), loadRoster(H.id)]); } catch (e) { view.innerHTML = errBox(e); return; }
  const players = [...ra.players.map(p => ({ p, T: A, O: H, side: 'a' })), ...rh.players.map(p => ({ p, T: H, O: A, side: 'b' }))]
    .filter(x => !isOut(x.p) && !/doubtful/i.test(String(x.p.injury?.status || x.p.injury || '')));
  let done = 0;
  const progress = () => { if (S.pk?.key === key) view.innerHTML = `<div class="spots-progress"><div style="width:${Math.round(done / (players.length + 1) * 100)}%"></div></div>
    <p class="muted">Checking ${done} of ${players.length} players and both defenses…</p>`; };
  progress();
  const defP = Promise.all([loadTeamBox(A.id), loadTeamBox(H.id), loadLeagueBaseline().catch(() => null)])
    .then(([bA, bH, base]) => defenseVsPosition(bA, bH, base)).catch(() => null);
  await pool(players, 6, async x => { await loadGamelog(x.p.id).catch(() => { }); done++; progress(); });
  const dvp = await defP;
  if (S.pk?.key !== key) return;
  S.pk.dvp = dvp; S.pk.players = players;
  computePicks();
}
function computePicks() {
  const P = S.pk; if (!P?.players) return;
  S.pkLines ||= {};
  const out = [];
  for (const x of P.players) {
    const games = (S.gamelogs[x.p.id] || []).filter(g => g.min > 0);
    if (games.length < 8) continue;
    const l5min = avg(games.slice(0, 5), g => g.min);
    if (l5min < 15) continue;   // fringe rotation: too random
    const pos = pos3(x.p.espnPos || x.p.pos);
    for (const st of PICK_STATS) {
      if (!(avg(games, st.f) >= st.min)) continue;
      const defSide = x.side === 'a' ? 'b' : 'a';
      const factor = P.dvp && pos ? matchupFactor(P.dvp, defSide, pos, st.d) : 1;
      const r = scorePick(x.p, st, games, factor, S.pkLines[pickLineKey(x.p.id, st.k)]);
      Object.assign(r, { T: x.T, O: x.O, pos, games, l5min, smin: avg(games, g => g.min) });
      out.push(r);
    }
  }
  P.picks = out.sort((a, b) => b.score - a.score);
  renderPicks();
}

function pickReasons(r) {
  const out = [], { st, games, side } = r, l5 = games.slice(0, 5);
  const word = side === 'over' ? 'over' : 'under';
  const d5 = r.a5 - r.s;
  out.push(whyLi(Math.sign(d5) === (side === 'over' ? 1 : -1) ? '▲' : '•', `Averaging <b>${fmt1(r.a5)}</b> ${st.k} in his last 5 and ${fmt1(r.a10)} in his last 10, vs <b>${fmt1(r.s)}</b> for the season.`));
  out.push(whyLi(r.h10 / r.n10 >= 0.6 ? '▲' : '⚠', `Went ${word} ${r.line} in <b>${r.h5} of ${r.n5}</b> recent games and ${r.h10} of ${r.n10} over the last 10.`));
  if (r.pos && Math.abs(r.factor - 1) >= 0.03) {
    const good = (r.factor > 1) === (side === 'over');
    out.push(whyLi(good ? '▲' : '⚠', `${esc(r.O.abbr)} give up ${Math.abs(Math.round((r.factor - 1) * 100))}% ${r.factor > 1 ? 'more' : 'less'} ${st.k} than average to ${POS_NAMES[r.pos].toLowerCase()}.`));
  } else if (r.pos) out.push(whyLi('•', `${esc(r.O.abbr)} are about average defending ${POS_NAMES[r.pos].toLowerCase()} on ${st.k}.`));
  const dm = r.l5min - r.smin;
  if (Math.abs(dm) >= 3) out.push(whyLi((dm > 0) === (side === 'over') ? '▲' : '⚠', `Minutes ${dm > 0 ? 'up' : 'down'}: ${fmt1(r.l5min)} a game lately vs ${fmt1(r.smin)} for the season.`));
  const vs = games.filter(g => g.opp === r.O.abbr);
  if (vs.length) out.push(whyLi('•', `Against ${esc(r.O.abbr)} this season: ${vs.map(g => st.f(g)).join(', ')} ${st.k}.`));
  const spread = Math.max(...l5.map(st.f)) - Math.min(...l5.map(st.f));
  if (spread >= r.st.scale * 2.5) out.push(whyLi('⚠', `Up-and-down lately (${l5.map(st.f).join(', ')}), so this one carries more risk.`));
  out.push(whyLi('•', `Projection ${fmt1(r.proj)} = recent form weighted toward the last 5${Math.abs(r.factor - 1) >= 0.01 ? `, × ${r.factor.toFixed(2)} for the matchup` : ''}.`));
  return `<ul class="why-list">${out.join('')}</ul>`;
}

function renderPicks() {
  const P = S.pk, view = $('#pk-view');
  if (!P?.picks) return;
  const f = S.pkFilter ||= { stat: 'ALL', side: 'both', perPlayer: true };
  let list = P.picks.filter(r => (f.stat === 'ALL' || r.st.k === f.stat) && (f.side === 'both' || r.side === f.side));
  if (f.perPlayer && f.stat === 'ALL') { const seen = new Set(); list = list.filter(r => !seen.has(r.p.id) && seen.add(r.p.id)); }
  const shown = list.slice(0, S.pkMore ? 60 : 12);
  S.pkOpen ||= new Set();
  const card = r => {
    const k = pickLineKey(r.p.id, r.st.k), open = S.pkOpen.has(k), [tc, tl] = pickTier(r.score), l5 = r.games.slice(0, 5);
    const val = g => r.st.f(g), hit = g => r.side === 'over' ? val(g) > r.line : val(g) < r.line;
    return `<div class="pk-card ${r.side} ${open ? 'open' : ''}" data-k="${k}">
      <div class="pk-top">
        <img src="${r.p.headshot}" alt="" onerror="this.style.visibility='hidden'">
        <div class="pk-who"><div>${r.pos ? `<span class="pos-tag pos-${r.pos}">${r.pos}</span>` : ''}<b>${esc(r.p.name)}</b> ${banMark(r.p.id, r.p.name)}${injBadge(r.p.injury)}</div>
          <div class="muted">${esc(r.T.abbr)} ${r.T === P.H ? 'vs' : '@'} ${esc(r.O.abbr)}</div></div>
        <div class="pk-call"><span class="pk-side">${r.side === 'over' ? 'Over' : 'Under'}</span> <b>${r.line}</b> ${r.st.k}
          <div class="pk-tier ${tc}">${tl} · ${r.score}</div></div>
      </div>
      <div class="pk-strip">
        ${l5.map(g => `<span class="${hit(g) ? 'hit' : 'miss'}" title="${fmtDate(g.date)} ${g.atVs} ${esc(g.opp)}">${val(g)}</span>`).join('')}
        <span class="pk-sum">${r.h5}/${r.n5} last 5 · ${r.h10}/${r.n10} last 10 · proj ${fmt1(r.proj)}</span>
      </div>
      ${open ? `<div class="pk-more">
        <div class="pk-why">${pickReasons(r)}</div>
        <table class="mini"><thead><tr><th class="l">Date</th><th class="l">Opp</th><th>MIN</th><th>${r.st.k}</th><th>vs ${r.line}</th><th>PTS</th><th>REB</th><th>AST</th><th>3PM</th></tr></thead>
          <tbody>${l5.map(g => `<tr><td class="l">${fmtDate(g.date)}</td><td class="l">${g.atVs} ${esc(g.opp)} <span class="${g.result === 'W' ? 'win' : 'loss'}">${esc(g.result || '')}</span></td>
            <td>${g.min}</td><td><b>${val(g)}</b></td><td class="${hit(g) ? 'win' : 'loss'}">${hit(g) ? '✓' : '✗'}</td><td>${g.pts}</td><td>${g.reb}</td><td>${g.ast}</td><td>${g.tpm}</td></tr>`).join('')}</tbody></table>
        <div class="pk-actions">
          <label>Your book's line <input type="number" step="0.5" min="0" value="${r.line}" data-line="${k}" inputmode="decimal"></label>
          ${r.custom ? `<button class="btn ghost sm" data-reset="${k}">Use estimate</button>` : ''}
          <button class="btn sm" data-slip="${k}">+ ${r.side === 'over' ? 'Over' : 'Under'} ${r.line} to slip</button>
          <button class="btn ghost sm" data-player="${r.p.id}" data-team="${r.T.id}">Player page →</button>
        </div></div>` : ''}
    </div>`;
  };
  const chip = (grp, v, label) => `<button class="chip ${f[grp] === v ? 'on' : ''}" data-f="${grp}" data-v="${v}">${label}</button>`;
  view.innerHTML = `
    <div class="pk-head"><img src="${P.A.logo}" alt=""><b>${esc(P.A.name)}</b><span class="muted">at</span><b>${esc(P.H.name)}</b><img src="${P.H.logo}" alt=""></div>
    <div class="pk-filters">
      <div class="chips">${chip('stat', 'ALL', 'All stats')}${chip('stat', 'PTS', 'Points')}${chip('stat', 'REB', 'Rebounds')}${chip('stat', 'AST', 'Assists')}${chip('stat', '3PM', '3-pointers')}</div>
      <div class="chips">${chip('side', 'both', 'Overs + unders')}${chip('side', 'over', 'Overs')}${chip('side', 'under', 'Unders')}</div>
    </div>
    ${shown.length ? `<div class="pk-list">${shown.map(card).join('')}</div>` : '<p class="empty">No picks match these filters.</p>'}
    ${list.length > shown.length ? `<button class="btn ghost" id="pk-more">Show ${Math.min(60, list.length) - shown.length} more</button>` : ''}
    <p class="muted gp-note">How picks are made: the line is <b>estimated</b> from each player's season average (type your book's real line on any pick to re-check it).
      Projection = last 5 (50%), last 10 (30%) and season (20%), adjusted for how ${esc(P.A.abbr)} and ${esc(P.H.abbr)} defend each position.
      Score (0–100) mixes how far the projection clears the line with how often he's cleared it in the last 5 and 10 games.
      Players listed Out or Doubtful and anyone under 15 minutes lately are left out. For research only; nothing here is a sure thing.</p>`;
  $$('#pk-view [data-f]').forEach(b => b.onclick = () => { f[b.dataset.f] = b.dataset.v; S.pkMore = false; renderPicks(); });
  $('#pk-more')?.addEventListener('click', () => { S.pkMore = true; renderPicks(); });
  $$('#pk-view .pk-card').forEach(c => c.onclick = e => {
    if (e.target.closest('.pk-actions, a')) return;
    const k = c.dataset.k; S.pkOpen.has(k) ? S.pkOpen.delete(k) : S.pkOpen.add(k); renderPicks();
  });
  $$('#pk-view [data-line]').forEach(inp => inp.onchange = () => {
    const v = parseFloat(inp.value);
    if (Number.isFinite(v) && v >= 0) S.pkLines[inp.dataset.line] = v; else delete S.pkLines[inp.dataset.line];
    computePicks();
  });
  $$('#pk-view [data-reset]').forEach(b => b.onclick = () => { delete S.pkLines[b.dataset.reset]; computePicks(); });
  $$('#pk-view [data-slip]').forEach(b => b.onclick = () => {
    const r = P.picks.find(x => pickLineKey(x.p.id, x.st.k) === b.dataset.slip);
    Slip.add({ playerId: r.p.id, name: r.p.name, teamId: r.T.id, team: r.T.abbr, stat: r.st.k, line: r.line, side: r.side });
  });
  $$('#pk-view [data-player]').forEach(b => b.onclick = () => openPlayer(b.dataset.team, b.dataset.player));
}

async function initPicksTab() {
  const box = $('#pk-games');
  if (!box) return;   // tab not on this version of the site (kept on the beta/game-picks branch)
  if (!S.games) { try { S.games = (await getJSON(`${ESPN}/scoreboard`)).events || []; } catch (e) { box.innerHTML = errBox(e); } }
  const games = S.games || [];
  box.innerHTML = games.length ? games.map(ev => {
    const cs = ev.competitions[0].competitors, a = cs.find(c => c.homeAway === 'away'), h = cs.find(c => c.homeAway === 'home');
    const A = S.teamById[a.team.id], H = S.teamById[h.team.id];
    const st = ev.competitions[0].status?.type;
    const when = st?.state === 'pre' ? new Date(ev.date).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : st?.shortDetail || '';
    return `<button class="pk-game ${S.pk?.key === `${A?.id}-${H?.id}` ? 'sel' : ''}" data-a="${a.team.id}" data-h="${h.team.id}">
      <img src="${A?.logo || ''}" alt="">${esc(A?.abbr || a.team.abbreviation)} <span class="muted">@</span> ${esc(H?.abbr || h.team.abbreviation)}<img src="${H?.logo || ''}" alt="">
      <small>${esc(when)}</small></button>`;
  }).join('') : '<p class="muted">No games today. Pick any two teams below.</p>';
  $$('#pk-games .pk-game').forEach(b => b.onclick = () => {
    $$('#pk-games .pk-game').forEach(x => x.classList.toggle('sel', x === b));
    buildPicks(S.teamById[b.dataset.a], S.teamById[b.dataset.h]);
  });
  if (!$('#pk-a').options.length) {
    const opts = S.teams.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
    $('#pk-a').innerHTML = `<option value="">Away team…</option>${opts}`;
    $('#pk-h').innerHTML = `<option value="">Home team…</option>${opts}`;
    $('#pk-go').onclick = () => {
      const a = $('#pk-a').value, h = $('#pk-h').value;
      if (!a || !h || a === h) { $('#pk-msg').textContent = 'Pick two different teams.'; return; }
      $('#pk-msg').textContent = '';
      $$('#pk-games .pk-game').forEach(x => x.classList.remove('sel'));
      buildPicks(S.teamById[a], S.teamById[h]);
    };
  }
}

// ---------------------------------------------------------------- THEMES (footer picker, saved per browser)
const THEME_KEY = 'courtside-edge.theme';
const THEMES = [
  { id: 'midnight', name: 'Midnight', bg: '#0d1117', card: '#1a222d' },
  { id: 'navy', name: 'Arena navy', bg: '#0b1730', card: '#13234a' },
  { id: 'hardwood', name: 'Hardwood night', bg: '#15100b', card: '#2b2015' },
  { id: 'charcoal', name: 'Courtside charcoal', bg: '#111111', card: '#252525' },
  { id: 'maple', name: 'Maple court (light)', bg: '#f4ecdf', card: '#fffaf2' },
];
function currentTheme() { try { return localStorage.getItem(THEME_KEY) || 'midnight'; } catch { return 'midnight'; } }
function applyTheme(id) {
  if (id === 'midnight') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = id;
  try { localStorage.setItem(THEME_KEY, id); } catch { }
  $$('#theme-pick .theme-btn').forEach(b => { const on = b.dataset.theme === id; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
}
function initThemes() {
  const box = $('#theme-pick'); if (!box) return;
  box.insertAdjacentHTML('beforeend', THEMES.map(t => `<button class="theme-btn" role="radio" data-theme="${t.id}">
    <span class="theme-sw" style="--sw-bg:${t.bg};--sw-card:${t.card}"></span>${esc(t.name)}</button>`).join(''));
  $$('.theme-btn', box).forEach(b => b.onclick = () => applyTheme(b.dataset.theme));
  applyTheme(currentTheme());
}

function initBell() {
  $('#bell').onclick = e => {
    e.stopPropagation();
    const p = $('#bell-panel'); p.hidden = !p.hidden;
    $('#bell').setAttribute('aria-expanded', String(!p.hidden));
    renderBell();
  };
  document.addEventListener('click', e => { if (!$('#bell-panel').hidden && !e.target.closest('#bell-panel')) closeBell(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeBell(); });
  renderBell();
  setTimeout(checkInjuryChanges, 3000);
  setInterval(() => { if (!document.hidden) checkInjuryChanges(); }, BELL_CHECK_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkInjuryChanges(); });
}
// Returns { byKey: Map(key -> {kind:'new'|'changed', from}), removed: [rows], pending: Set(team) first filed in this report, counts }
function injDiff() {
  const P = S.injPrev, cur = S.injOfficial;
  if (!P?.rows || !Array.isArray(cur)) return null;
  return diffReports(P.rows, cur);
}
function diffReports(prevRows, cur) {
  const P = { rows: prevRows };
  const real = rows => rows.filter(r => r.status !== 'Not yet submitted' && r.player);
  const wasPending = new Set(P.rows.filter(r => r.status === 'Not yet submitted').map(r => r.team));
  const prevMap = new Map(real(P.rows).map(r => [injKey(r), r]));
  const curMap = new Map(real(cur).map(r => [injKey(r), r]));
  const byKey = new Map(), firstFiled = new Set();
  for (const [k, r] of curMap) {
    const p = prevMap.get(k);
    if (!p) { if (wasPending.has(r.team)) firstFiled.add(r.team); else byKey.set(k, { kind: 'new' }); }
    else if (p.status !== r.status) byKey.set(k, { kind: 'changed', from: p.status, to: r.status });
  }
  const curPending = new Set(cur.filter(r => r.status === 'Not yet submitted').map(r => r.team));
  const removed = [...prevMap.entries()].filter(([k, r]) => !curMap.has(k) && !curPending.has(r.team)).map(([, r]) => r);
  const n = kind => [...byKey.values()].filter(v => v.kind === kind).length;
  return { byKey, curMap, removed, firstFiled, counts: { changed: n('changed'), new: n('new'), removed: removed.length, filed: firstFiled.size } };
}
const STATUS_RANK = { Available: 0, Probable: 1, Questionable: 2, Doubtful: 3, Out: 4 };
function changeBadge(ch) {
  if (!ch) return '';
  if (ch.kind === 'new') return `<span class="chg chg-new">New</span>`;
  const worse = (STATUS_RANK[ch.to] ?? 2) > (STATUS_RANK[ch.from] ?? 2);
  return `<span class="chg ${worse ? 'chg-worse' : 'chg-better'}" title="Was ${esc(ch.from)} in the previous report">${esc(ch.from)} → ${esc(ch.to)}</span>`;
}

function renderReportPicker() {
  const el = $('#inj-reports');
  const L = S.injList;
  if (!L) return;
  if (L instanceof Error) { el.innerHTML = errBox(L); return; }
  const reps = L.reports || [];
  const latest = reps[reps.length - 1];
  const checked = new Date(L.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  el.innerHTML = `
    <div class="rp-head">
      <button class="btn ghost" id="rp-prev">‹ Previous day</button>
      <div class="rp-title"><div class="rp-day">${esc(L.label)}</div>
        <div class="muted">${esc(L.weekday)}${L.isToday ? ' · today' : ''} · ${reps.length} report${reps.length === 1 ? '' : 's'} · times are Eastern</div></div>
      <button class="btn ghost" id="rp-next" ${L.isToday ? 'disabled' : ''}>Next day ›</button>
      ${L.isToday ? '' : '<button class="btn ghost" id="rp-today">Today</button>'}
    </div>
    ${reps.length ? `<div class="rp-grid">${reps.map(r => `
      <button class="rp-btn ${S.injReport?.url === r.url ? 'on' : ''}" data-url="${esc(r.url)}">${esc(r.label)} ET report${r === latest && L.isToday ? '<span class="rp-new">LATEST</span>' : ''}</button>`).join('')}</div>`
      : `<p class="empty">No official reports posted for this day${L.isToday ? ' yet' : ''}. Teams file game-day reports between 11 a.m. and 1 p.m. local time (8–10 a.m. for early tip-offs).</p>`}
    <div class="rp-foot muted">${L.isToday ? `New reports appear every 15 minutes. This list re-checks every 5 minutes (last check ${checked}).` : 'Past day: reports no longer change.'}
      Click any report to see who was listed at that time.</div>`;
  $('#rp-prev').onclick = () => changeInjDay(shiftDate(L.date, -1));
  if (!L.isToday) $('#rp-next').onclick = () => changeInjDay(shiftDate(L.date, 1));
  $('#rp-today')?.addEventListener('click', () => changeInjDay(L.todayET));
  $$('#inj-reports .rp-btn').forEach(b => b.onclick = () => {
    const rep = reps.find(r => r.url === b.dataset.url);
    S.injFollowLatest = L.isToday && rep === latest;
    selectReport(rep);
    $('#inj-showing').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

async function changeInjDay(date) {
  S.injDate = date;
  S.injFollowLatest = true;
  S.injReport = null;
  $('#inj-reports').innerHTML = loading(`Checking which reports the NBA posted on ${date}…`);
  await loadReportList();
  const reps = S.injList?.reports || [];
  if (reps.length) await selectReport(reps[reps.length - 1]);
  else { S.injOfficial = []; renderInjuries(); }
}

// Position lookup for injury rows: the official PDF only has names, so match them against every team's roster.
const normName = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[.'’]/g, '').replace(/\b(jr|sr|ii|iii|iv|v)\b/g, '').replace(/[^a-z]+/g, ' ').trim();
function injPosLookup() {
  if (!S.injPos && S.teams.length) {
    S.injPos = { byTeam: {}, byName: {} };
    loadPlayerIndex().then(all => {
      for (const p of all) {
        const t = S.teamById[p.teamId]?.name, n = normName(p.name);
        S.injPos.byTeam[`${t}|${n}`] = p.pos;
        S.injPos.byName[n] = S.injPos.byName[n] === undefined ? p.pos : (S.injPos.byName[n] === p.pos ? p.pos : null);   // null = ambiguous
      }
      S.injPos.ready = true;
      renderInjuries();
      renderBell();
    });
  }
  return S.injPos;
}
function posTag(teamName, player, known) {
  const L = S.injPos;
  const raw = known || (L?.ready ? (L.byTeam[`${teamName}|${normName(player)}`] ?? L.byName[normName(player)]) : '');
  const k = pos3(raw);
  return k ? `<span class="pos-tag pos-${k}" title="${esc(raw)}">${k}</span>` : '';
}

function renderInjuries() {
  injPosLookup();
  const team = $('#inj-team').value, q = $('#inj-search').value.trim().toLowerCase();
  const rep = S.injReport;
  $('#inj-showing').innerHTML = rep
    ? `Official NBA injury report · <span class="accent">${esc(rep.label)} ET, ${esc(S.injList?.label || '')}</span>
       <a class="pdf-link" href="${esc(rep.url)}" target="_blank" rel="noopener">Open the original PDF ↗</a>`
    : 'Official NBA injury report';

  // Official
  const off = $('#inj-official');
  if (S.injOfficial instanceof Error) off.innerHTML = errBox(S.injOfficial) + (rep ? `<p><a href="${esc(rep.url)}" target="_blank" rel="noopener">Open the PDF directly ↗</a></p>` : '');
  else if (S.injOfficial && !rep) off.innerHTML = '<p class="empty">No report to show for this day.</p>';
  else if (S.injOfficial) {
    const diff = injDiff();
    const only = diff && S.injChangesOnly;
    const rows = S.injOfficial.filter(r => (!team || r.team === team) && (!q || r.player.toLowerCase().includes(q))
      && (r.status === 'Not yet submitted' ? !q && !only : S.injStatus.has(r.status))
      && (!only || diff.byKey.has(injKey(r)) || diff.firstFiled.has(r.team)));
    const prevLbl = S.injPrev?.rep ? `${esc(S.injPrev.rep.label)} ET` : '';
    let diffBox = '';
    if (S.injPrev?.rep && !diff) diffBox = `<div class="chg-box muted">Comparing with the ${prevLbl} report…</div>`;
    else if (diff) {
      const c = diff.counts, total = c.changed + c.new + c.removed + c.filed;
      const removed = diff.removed.filter(r => !team || r.team === team);
      diffBox = `<div class="chg-box">
        <div class="chg-head"><b>Since the ${prevLbl} report:</b>
          ${total ? `<span class="chg chg-worse">${c.changed} status change${c.changed === 1 ? '' : 's'}</span>
          <span class="chg chg-new">${c.new} new</span>
          ${c.removed ? `<span class="chg chg-gone">${c.removed} off the report</span>` : ''}
          ${c.filed ? `<span class="muted">· ${c.filed} team${c.filed === 1 ? '' : 's'} filed for the first time</span>` : ''}` : '<span class="muted">no changes</span>'}
          ${total ? `<button class="chip ${S.injChangesOnly ? 'on' : ''}" id="inj-chg-only">Changes only</button>` : ''}</div>
        ${removed.length ? `<div class="chg-removed">Off the report: ${removed.map(r => `<span><b>${esc(r.player)}</b> <span class="muted">(${esc(r.team)}, was ${esc(r.status)})</span></span>`).join(' · ')}</div>` : ''}
      </div>`;
    } else if (rep && (S.injList?.reports || [])[0]?.url === rep.url) diffBox = `<div class="chg-box muted">This is the first report of the day, so there's nothing to compare yet.</div>`;
    // One section per team, in the report's game order (the away team comes first in each game).
    const groups = new Map();
    rows.forEach(r => { const k = `${r.date}|${r.time}|${r.matchup}|${r.team}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
    const counts = INJ_STATUSES.map(s => `${s}: ${S.injOfficial.filter(r => r.status === s && (!team || r.team === team)).length}`).join(' · ');
    const NBA_ABBR = { NY: 'NYK', GS: 'GSW', NO: 'NOP', SA: 'SAS', UTAH: 'UTA', WSH: 'WAS' };   // ESPN → NBA report abbreviations
    off.innerHTML = `<p class="muted">${counts}</p>` + diffBox + ([...groups.entries()].map(([k, list]) => {
      const [d, t, m, teamName] = k.split('|');
      const tm = S.teams.find(x => x.name === teamName);
      const [away, home] = m.split('@');
      const mine = tm ? (NBA_ABBR[tm.abbr] || tm.abbr) : '';
      const opp = mine === away ? `@ ${home}` : mine === home ? `vs ${away}` : m.replace('@', ' @ ');
      return `<div class="game-group"><h4 class="team-head">${tm ? `<img src="${tm.logo}" alt="">` : ''}${esc(teamName)}
          <span class="muted">· ${esc(opp)} · ${esc(t)} · ${esc(d)}</span>${diff?.firstFiled.has(teamName) ? '<span class="chg chg-new">First report filed</span>' : ''}</h4>
        <div class="table-wrap"><table><thead><tr><th class="l">Player</th><th class="l">Status</th><th class="l">Reason</th></tr></thead>
        <tbody>${list.map(r => { const ch = diff?.byKey.get(injKey(r)); return `<tr class="${ch ? 'chg-row' : ''}" data-ik="${esc(injKey(r))}"><td class="l">${posTag(teamName, r.player)}<b>${esc(r.player) || '—'}</b>${ch ? `<div class="chg-line">${changeBadge(ch)}</div>` : ''}</td><td class="l">${injBadge(r.status)}</td>
          <td class="l wrap">${esc(r.reason.trim())}</td></tr>`; }).join('')}</tbody></table></div></div>`;
    }).join('') || `<p class="empty">${only ? 'No changes match these filters.' : 'Nobody on the official report matches these filters.'}</p>`);
    $('#inj-chg-only')?.addEventListener('click', () => { S.injChangesOnly = !S.injChangesOnly; renderInjuries(); });
  }

  // ESPN notes
  const notes = $('#inj-notes');
  if (S.injNotes instanceof Error) notes.innerHTML = errBox(S.injNotes);
  else if (S.injNotes) {
    const list = S.injNotes.filter(r => (!team || r.team === team) && (!q || (r.player || '').toLowerCase().includes(q)))
      .sort((x, y) => x.team.localeCompare(y.team) || (y.date - x.date));
    notes.innerHTML = list.length ? `<div class="table-wrap"><table><thead><tr><th class="l">Team</th><th class="l">Player</th><th class="l">Status</th>
      <th class="l">Injury</th><th class="l">Est. return</th><th class="l">Updated</th><th class="l">Latest note</th></tr></thead><tbody>
      ${list.map(r => `<tr><td class="l">${esc(r.team)}</td><td class="l">${posTag(r.team, r.player, r.pos)}<b>${esc(r.player)}</b></td><td class="l">${injBadge(r.status)}</td>
        <td class="l">${esc(r.type) || '—'}</td><td class="l">${r.ret ? esc(new Date(r.ret + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })) : '—'}</td>
        <td class="l">${r.date ? fmtDate(r.date) : ''}</td><td class="l wrap" title="${esc(r.long || '')}">${esc(r.short || '')}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="empty">No injury notes match these filters.</p>';
  }
}

function initInjuryTab() {
  $('#inj-team').innerHTML = `<option value="">All teams</option>${S.teams.map(t => `<option>${esc(t.name)}</option>`).join('')}`;
  $('#inj-status').innerHTML = INJ_STATUSES.map(s => `<button class="chip on" data-s="${s}">${s}</button>`).join('');
  $$('#inj-status .chip').forEach(c => c.onclick = () => {
    S.injStatus.has(c.dataset.s) ? S.injStatus.delete(c.dataset.s) : S.injStatus.add(c.dataset.s);
    c.classList.toggle('on'); renderInjuries();
  });
  $('#inj-team').onchange = renderInjuries;
  $('#inj-search').oninput = renderInjuries;
  $('#inj-refresh').onclick = () => loadInjuries(true);
  // Every 5 minutes, re-check today's list. If you're on the newest report, jump to any newer one automatically.
  setInterval(() => {
    if (S.injLoadedAt && S.injList?.isToday && Date.now() - S.injLoadedAt >= INJ_REFRESH_MS) loadInjuries();
  }, 30 * 1000);
}

// ---------------------------------------------------------------- BANNED LIST tab (MJ's grudge list)
// Saved in this browser's localStorage. Each entry: { id, playerId, name, team, by, reason, bannedAt, redeemedAt }.
const BAN_KEY = 'courtside-edge.banned.v1';
const Ban = {
  all() { try { return JSON.parse(localStorage.getItem(BAN_KEY)) || []; } catch { return []; } },
  save(list) { localStorage.setItem(BAN_KEY, JSON.stringify(list)); },
  active(playerId, name) {
    return this.all().find(b => !b.redeemedAt && ((playerId && b.playerId === String(playerId)) || (!b.playerId && name && b.name.toLowerCase() === name.toLowerCase())));
  },
};
const banMark = (playerId, name) => Ban.active(playerId, name) ? '<span class="ban-mark" title="On your banned list">🚫</span>' : '';
S.banView = 'active';

// A searchable list of every player in the league (rosters only, cached by the server for 6 h).
function loadPlayerIndex() {
  if (!S.teams.length) return Promise.resolve([]);
  S.playerIndex ||=Promise.all(S.teams.map(t => getJSON(`${ESPN}/teams/${t.id}/roster`)
    .then(r => (r.athletes || []).map(a => ({ id: String(a.id), name: a.displayName, teamId: t.id, abbr: t.abbr, pos: a.position?.abbreviation || '' })))
    .catch(() => [])))
    .then(lists => {
      const all = lists.flat().sort((a, b) => a.name.localeCompare(b.name));
      $('#ban-players').innerHTML = all.map(p => `<option value="${esc(p.name)} (${p.abbr})"></option>`).join('');
      return all;
    });
  return S.playerIndex;
}

async function addBan() {
  const raw = $('#ban-player').value.trim();
  const by = $('#ban-by').value.trim();
  const reason = $('#ban-reason').value.trim();
  if (!raw) { $('#ban-player').focus(); return; }
  if (!reason) { $('#ban-reason').placeholder = 'Give a reason. Every ban needs one.'; $('#ban-reason').focus(); return; }
  const m = raw.match(/^(.*?)\s*\(([A-Z]{2,4})\)$/);
  const name = (m ? m[1] : raw).trim();
  let hit = S.banPrefill && raw === S.banPrefill.label ? S.banPrefill : null;   // came from a player page: already known
  if (!hit) {
    const btn = $('#ban-add');
    btn.disabled = true; btn.textContent = 'Banning…';
    const idx = await loadPlayerIndex();
    btn.disabled = false; btn.textContent = '🚫 Ban him';
    hit = idx.find(p => p.name.toLowerCase() === name.toLowerCase() && (!m || p.abbr === m[2]))
      || idx.find(p => p.name.toLowerCase() === name.toLowerCase());
  }
  if (Ban.active(hit?.id, hit?.name || name)) { alert(`${hit?.name || name} is already banned.`); return; }
  const list = Ban.all();
  list.unshift({ id: crypto.randomUUID(), playerId: hit?.id || null, name: hit?.name || name, team: hit?.abbr || '', teamId: hit?.teamId || '',
    by: by || 'Anonymous', reason, bannedAt: new Date().toISOString(), redeemedAt: null });
  Ban.save(list);
  localStorage.setItem('courtside-edge.banned-by', by);
  $('#ban-player').value = ''; $('#ban-reason').value = '';
  S.banView = 'active';
  S.banPrefill = null;
  $$('#ban-view button').forEach(b => b.classList.toggle('on', b.dataset.v === 'active'));
  renderBanned();
  refreshBanMarks();
}

function updateBan(id, patch) {
  Ban.save(Ban.all().map(b => b.id === id ? { ...b, ...patch } : b));
  renderBanned();
  refreshBanMarks();
}

// Redraw the other tabs' views so 🚫 marks appear or disappear right away.
function refreshBanMarks() {
  if (S.openTeam && !$('#roster-view').classList.contains('hidden')) openRoster(S.openTeam);
  if ($('#pl-team').value && $('#pl-player').value) {
    const keep = $('#pl-player').value;
    fillPlayerSelect($('#pl-team').value).then(() => { $('#pl-player').value = keep; renderPlayer(); });
  }
  if (S.h2h) renderH2H();
}

function renderBanned() {
  const all = Ban.all();
  const active = all.filter(b => !b.redeemedAt), redeemed = all.filter(b => b.redeemedAt);
  $('#ban-count').textContent = `${active.length} in the doghouse · ${redeemed.length} redeemed`;
  const list = S.banView === 'active' ? active : redeemed;
  const days = b => Math.max(0, Math.floor((Date.now() - new Date(b.bannedAt)) / 86400000));
  const when = iso => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  $('#ban-list').innerHTML = list.length ? `<div class="ban-grid">${list.map(b => `
    <div class="ban-card ${b.redeemedAt ? 'redeemed' : ''}">
      <div class="ban-top">
        ${b.playerId ? `<img src="${headshot(b.playerId)}" alt="" onerror="this.style.visibility='hidden'">` : '<div class="ban-noimg">?</div>'}
        <div class="ban-who"><div class="ban-name">${esc(b.name)}</div><div class="muted">${esc(b.team || 'Team unknown')}</div></div>
        <div class="ban-stamp">${b.redeemedAt ? 'REDEEMED' : 'BANNED'}</div>
      </div>
      <blockquote class="ban-reason-text">“${esc(b.reason)}”</blockquote>
      <div class="muted ban-meta">Banned ${when(b.bannedAt)} by <b>${esc(b.by)}</b>
        ${b.redeemedAt ? ` · let back in ${when(b.redeemedAt)}` : ` · ${days(b)} day${days(b) === 1 ? '' : 's'} in the doghouse`}</div>
      <div class="ban-track" data-ban="${b.id}">${b.playerId ? '<span class="muted">Checking his games since the ban…</span>' : '<span class="muted">Not matched to an NBA player, so no stats to track.</span>'}</div>
      <div class="ban-actions">
        ${b.playerId && b.teamId ? `<button class="btn ghost" data-act="form" data-id="${b.id}">View form</button>` : ''}
        ${b.redeemedAt ? `<button class="btn ghost" data-act="reban" data-id="${b.id}">🚫 Ban again</button>`
          : `<button class="btn ghost" data-act="redeem" data-id="${b.id}">✅ He's redeemed</button>`}
        <button class="btn ghost danger" data-act="delete" data-id="${b.id}">Delete</button>
      </div>
    </div>`).join('')}</div>`
    : `<p class="empty">${S.banView === 'active' ? 'Nobody is banned yet. Lucky them.' : 'Nobody has earned their way back yet.'}</p>`;

  $$('#ban-list [data-act]').forEach(btn => btn.onclick = () => {
    const b = Ban.all().find(x => x.id === btn.dataset.id);
    if (!b) return;
    if (btn.dataset.act === 'form') openPlayer(b.teamId, b.playerId);
    if (btn.dataset.act === 'redeem') updateBan(b.id, { redeemedAt: new Date().toISOString() });
    if (btn.dataset.act === 'reban') updateBan(b.id, { redeemedAt: null, bannedAt: new Date().toISOString() });
    if (btn.dataset.act === 'delete' && confirm(`Remove ${b.name} from the list completely?`)) {
      Ban.save(Ban.all().filter(x => x.id !== b.id)); renderBanned(); refreshBanMarks();
    }
  });
  list.filter(b => b.playerId).forEach(fillRedemption);
}

// Redemption watch: his games since the ban vs. his season averages.
async function fillRedemption(b) {
  const el = () => document.querySelector(`.ban-track[data-ban="${b.id}"]`);
  let games;
  try { games = await loadGamelog(b.playerId); } catch { if (el()) el().innerHTML = '<span class="muted">Couldn\'t load his games right now.</span>'; return; }
  if (!el()) return;
  const end = b.redeemedAt ? new Date(b.redeemedAt) : new Date(8.64e15);
  const since = games.filter(g => g.date > new Date(b.bannedAt) && g.date <= end);
  const pra = STAT_DEFS.PRA;
  if (!since.length) { el().innerHTML = '<span class="muted">No games since the ban yet.</span>'; return; }
  const a = avg(since, pra), s = avg(games, pra);
  const verdict = since.length < 3 ? ['watch', `Too early to tell (${since.length} game${since.length > 1 ? 's' : ''})`]
    : a >= s * 1.05 ? ['good', 'Showing signs of redemption 📈'] : a >= s * 0.95 ? ['watch', 'Back to normal, not redeemed yet']
    : ['bad', 'Still in the doghouse 📉'];
  el().innerHTML = `<div class="ban-since"><b>Since the ban:</b> ${since.length} game${since.length > 1 ? 's' : ''} ·
    ${fmt1(avg(since, g => g.pts))} PTS / ${fmt1(avg(since, g => g.reb))} REB / ${fmt1(avg(since, g => g.ast))} AST
    <span class="muted">(season ${fmt1(avg(games, g => g.pts))} / ${fmt1(avg(games, g => g.reb))} / ${fmt1(avg(games, g => g.ast))})</span></div>
    <div class="ban-verdict ${verdict[0]}">${verdict[1]} · PRA ${fmt1(a)} vs ${fmt1(s)} season</div>`;
}

function initBannedTab() {
  $('#ban-by').value = localStorage.getItem('courtside-edge.banned-by') || '';
  $('#ban-add').onclick = addBan;
  $('#ban-reason').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) addBan(); });
  $$('#ban-view button').forEach(b => b.onclick = () => {
    S.banView = b.dataset.v;
    $$('#ban-view button').forEach(x => x.classList.toggle('on', x === b));
    renderBanned();
  });
}

// Used by the "Ban him" button on a player's page.
function banFromPlayerPage(pl, team) {
  showTab('banned');
  S.banPrefill = { id: pl.id, name: pl.name, abbr: team.abbr, teamId: team.id, label: `${pl.name} (${team.abbr})` };
  $('#ban-player').value = S.banPrefill.label;
  $('#ban-reason').focus();
}

// ---------------------------------------------------------------- HOME: today's games + latest news
const NEWS_FILTERS = [
  ['all', 'All', () => true],
  ['headlines', 'Headlines', a => a.type === 'HeadlineNews'],
  ['moves', 'Trades & signings', a => /\b(trade[sd]?|trading|sign(s|ed|ing)?|waive[sd]?|acquir|deal|extension|free agen|buyout|release[sd]?|claim(s|ed)? off)\b/i.test(a.headline + ' ' + a.description)],
  ['coaching', 'Coaches & front office', a => /\b(fired|fires|firing|hire[sd]?|hiring|coach|coaching|GM|general manager|president|front office|dismiss|interim|owner|expansion)\b/i.test(a.headline + ' ' + a.description)],
  ['injuries', 'Injuries', a => /\b(injur|out |ruled out|sprain|strain|surgery|torn|tear|fracture|contusion|rehab|sidelined|questionable|return)/i.test(a.headline + ' ' + a.description)],
  ['previews', 'Previews & recaps', a => a.type === 'Preview' || a.type === 'Recap'],
  ['stories', 'Features', a => a.type === 'Story'],
];
const ago = iso => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  if (m < 60) return `${m || 1}m ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};
const newsImg = a => (a.images || []).find(i => i.type === 'header' || i.width >= 500)?.url || a.images?.[0]?.url || '';
const newsKind = a => ({ HeadlineNews: 'Headline', Story: 'Feature', Preview: 'Preview', Recap: 'Recap', Media: 'Video' }[a.type] || 'News');

async function loadHome() {
  S.homeAt = Date.now();
  $('#hero-date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  if (!S.news) $('#home-news').innerHTML = loading('Loading the latest NBA news…');
  if (!S.games) $('#home-games').innerHTML = $('#game-list').innerHTML = loading("Loading today's games…");
  await Promise.all([
    getJSON(`${ESPN}/scoreboard`).then(d => { S.games = d.events || []; renderGames(); })
      .catch(e => { $('#home-games').innerHTML = $('#game-list').innerHTML = errBox(e); }),
    getJSON(`${ESPN}/news?limit=50`).then(d => {
      S.news = (d.articles || []).filter(a => a.headline).sort((a, b) => new Date(b.published) - new Date(a.published));
      renderNews();
    }).catch(e => { $('#home-news').innerHTML = errBox(e); }),
  ]);
}

function renderGames() {
  const g = S.games;
  $('#games-sub').textContent = g.length ? `${g.length} game${g.length > 1 ? 's' : ''} · click one for matchups & last 5` : '';
  if (!g.length) { $('#home-games').innerHTML = $('#game-list').innerHTML = '<p class="empty">No NBA games today.</p>'; return; }
  const html = g.map(ev => {
    const c = ev.competitions[0], st = c.status?.type || ev.status?.type || {};
    const side = ha => c.competitors.find(x => x.homeAway === ha);
    const away = side('away'), home = side('home');
    const live = st.state === 'in', done = st.state === 'post';
    const when = st.state === 'pre'
      ? new Date(ev.date).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
      : esc(st.shortDetail || st.detail || '');
    const odds = c.odds?.[0];
    const row = t => {
      const won = done && t.winner;
      return `<div class="gs-team ${done && !t.winner ? 'lost' : ''}"><img src="${t.team.logo}" alt=""><b>${esc(t.team.abbreviation)}</b>
        <span class="muted">${esc(t.records?.[0]?.summary || '')}</span>
        <span class="gs-score ${won ? 'won' : ''}">${st.state === 'pre' ? '' : esc(t.score)}</span></div>`;
    };
    return `<button class="game-card ${live ? 'live' : ''} ${String(S.game?.id) === String(ev.id) ? 'sel' : ''}" data-ev="${ev.id}">
      <div class="gs-when">${live ? '<span class="live-dot"></span>' : ''}${when}</div>
      ${row(away)}${row(home)}
      ${odds?.details ? `<div class="gs-odds muted">${esc(odds.details)}${odds.overUnder ? ` · O/U ${esc(odds.overUnder)}` : ''}</div>` : ''}
    </button>`;
  }).join('');
  $('#home-games').innerHTML = $('#game-list').innerHTML = html;
  $$('#home-games .game-card, #game-list .game-card').forEach(b => b.onclick = () => openGame(b.dataset.ev));
}

// ---------------------------------------------------------------- GAME PREVIEW (from today's games)
const SLOTS = ['PG', 'SG', 'SF', 'PF', 'C'];
const isOut = p => /^out/i.test(p.injury || '');

// Run async jobs a few at a time so one game preview doesn't flood ESPN.
async function pool(items, n, fn) {
  const q = [...items];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) await fn(q.shift()).catch(() => { }); }));
}

// Projected starting five: first healthy player listed at each depth-chart slot.
function projectedFive(roster) {
  const byId = Object.fromEntries(roster.players.map(p => [p.id, p]));
  const used = new Set(), five = {};
  for (const s of SLOTS) {
    const id = (roster.slots?.[s] || []).find(x => byId[x] && !used.has(x) && !isOut(byId[x]));
    if (id) { five[s] = byId[id]; used.add(id); }
  }
  // Fill any gap with who started the last game, then anyone healthy.
  for (const s of SLOTS) {
    if (five[s]) continue;
    const pick = roster.players.find(p => !used.has(p.id) && !isOut(p) && p.startedLast)
      || roster.players.find(p => !used.has(p.id) && !isOut(p));
    if (pick) { five[s] = pick; used.add(pick.id); }
  }
  return five;
}

function last5(pid) {
  const g = S.gamelogs[pid];
  if (!g) return null;
  return g.slice(0, 5);
}
const statLine = games => games?.length
  ? `<b>${fmt1(avg(games, g => g.pts))}</b> pts · ${fmt1(avg(games, g => g.reb))} reb · ${fmt1(avg(games, g => g.ast))} ast · ${fmt1(avg(games, g => g.tpm))} 3pm`
  : games ? '<span class="muted">No games logged</span>' : '<span class="muted">loading…</span>';

async function openGame(evId) {
  const ev = S.games?.find(e => String(e.id) === String(evId));
  if (!ev) return;
  S.game = ev;
  if (!$('#tab-game').classList.contains('active')) showTab('game');
  $$('#game-list .game-card').forEach(b => b.classList.toggle('sel', b.dataset.ev === String(ev.id)));
  const c = ev.competitions[0];
  const away = c.competitors.find(x => x.homeAway === 'away'), home = c.competitors.find(x => x.homeAway === 'home');
  const A = S.teamById[away.team.id], H = S.teamById[home.team.id];
  const st = c.status?.type || {};
  const odds = c.odds?.[0];
  const when = st.state === 'pre' ? new Date(ev.date).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : (st.shortDetail || st.detail || '');
  const view = $('#game-view');
  view.innerHTML = `
    <div class="gp-head">
      <div class="gp-teams">
        <div class="gp-team" style="--tc:${A.color}"><img src="${A.logo}" alt=""><div><b>${esc(A.name)}</b><span class="muted">${esc(away.records?.[0]?.summary || '')} · Away</span></div>
          ${st.state !== 'pre' ? `<span class="gp-score">${esc(away.score)}</span>` : ''}</div>
        <div class="gp-at">@<small>${esc(when)}</small>${odds?.details ? `<small class="muted">${esc(odds.details)}${odds.overUnder ? ` · O/U ${esc(odds.overUnder)}` : ''}</small>` : ''}</div>
        <div class="gp-team right" style="--tc:${H.color}">${st.state !== 'pre' ? `<span class="gp-score">${esc(home.score)}</span>` : ''}
          <div><b>${esc(H.name)}</b><span class="muted">${esc(home.records?.[0]?.summary || '')} · Home</span></div><img src="${H.logo}" alt=""></div>
      </div>
      <button class="btn ghost" id="gp-h2h">Past meetings (Head-to-Head) →</button>
      <button class="btn ghost" id="gp-pvt">Players vs this opponent, past seasons →</button>
    </div>
    <h3 class="section-title">Team ratings &amp; defense by position</h3>
    <div id="gp-ratings">${loading('Working out both teams\' ratings from this season\'s box scores…')}</div>
    <h3 class="section-title">Projected matchups <span class="muted">· who's likely guarding who</span></h3>
    <div id="gp-matchups">${loading('Loading both rosters…')}</div>
    <p class="muted gp-note">Projected from each team's depth chart: starters are paired by position (PG vs PG, SG vs SG…), skipping anyone listed Out.
      Coaches switch assignments during games, so treat this as the most likely starting matchup, not a guarantee.</p>
    <h3 class="section-title">Every player, last 5 games <span class="muted">· click a row for each game</span></h3>
    <div class="gp-filter" id="gp-filter"></div>
    <div class="gp-rosters" id="gp-rosters"></div>`;
  view.scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('#gp-h2h').onclick = () => { $('#h2h-a').value = A.id; $('#h2h-b').value = H.id; showTab('h2h'); $('#h2h-go').click(); };
  $('#gp-pvt').onclick = () => pvtPick(A.id, H.id);

  let ra, rh;
  try { [ra, rh] = await Promise.all([loadRoster(A.id), loadRoster(H.id)]); }
  catch (e) { $('#gp-matchups').innerHTML = errBox(e); return; }
  if (S.game !== ev) return;
  const fa = projectedFive(ra), fh = projectedFive(rh);
  S.gpR = null; S.rtOpen = null; S.gpMu = null;
  const draw = () => {
    if (S.game !== ev) return;
    renderGpFilter(draw);
    renderMatchups(A, H, fa, fh);
    renderGameRoster(A, H, ra, 'a');
    renderGameRoster(H, A, rh, 'h');
  };
  draw();
  // Ratings load alongside the game logs; redraw once they're in.
  Promise.all([loadLeague(), loadTeamBox(A.id), loadTeamBox(H.id), loadLeagueBaseline().catch(() => null)]).then(([lg, bA, bH, base]) => {
    if (S.game !== ev) return;
    S.gpR = { lg, boxA: bA, boxH: bH, dvp: defenseVsPosition(bA, bH, base), A, H };
    renderRatings();
    draw();
  }).catch(e => { if (S.game === ev) $('#gp-ratings').innerHTML = errBox(e); });
  // Starters first, then everyone else; redraw as logs arrive (at most ~3 times a second).
  const starters = [...Object.values(fa), ...Object.values(fh)].map(p => p.id);
  const rest = [...ra.players, ...rh.players].map(p => p.id).filter(id => !starters.includes(id));
  let pending = null;
  const soon = () => { pending ||= setTimeout(() => { pending = null; draw(); }, 300); };
  await pool([...starters, ...rest], 6, async id => { if (!S.gamelogs[id]) { await loadGamelog(id); soon(); } });
  draw();
}

// ---------------------------------------------------------------- RATINGS (computed from ESPN data)
// Team offensive / defensive rating = points scored / allowed per 100 possessions (season totals).
// Defense vs position = what a team allows per game to opposing guards, forwards and centers (from its box scores).
const pos3 = p => { p = String(p || '').toUpperCase(); return p.startsWith('C') ? 'C' : p.includes('G') ? 'G' : p.includes('F') ? 'F' : null; };
const POS_STATS = ['pts', 'reb', 'ast', 'tpm'];
const ord = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

function loadLeague() {
  return S.leagueP ||= (async () => {
    const st = await getJSON('https://site.api.espn.com/apis/v2/sports/basketball/nba/standings');
    const rows = {};
    for (const ch of st.children || []) for (const e of ch.standings?.entries || []) {
      const v = Object.fromEntries((e.stats || []).map(s => [s.name, s.value]));
      rows[String(e.team.id)] = { pf: v.pointsFor, pa: v.pointsAgainst, gp: (v.wins || 0) + (v.losses || 0) };
    }
    await pool(Object.keys(rows), 6, async id => {
      // site.api.espn.com (the "core" stats host blocks Cloudflare). Possessions = FGA + 0.44*FTA - OREB + TO.
      const d = await getJSON(`${ESPN}/teams/${id}/statistics`);
      const off = d.results?.stats?.categories?.find(c => c.name === 'offensive')?.stats || [];
      const get = n => +off.find(s => s.name === n)?.value || 0;
      const poss = get('fieldGoalsAttempted') + 0.44 * get('freeThrowsAttempted') - get('offensiveRebounds') + get('turnovers');
      if (poss > 0) rows[id].poss = poss;
    });
    const list = Object.entries(rows).filter(([, r]) => r.poss && r.gp);
    list.forEach(([, r]) => { r.ortg = r.pf / r.poss * 100; r.drtg = r.pa / r.poss * 100; r.pace = r.poss / r.gp; r.paPg = r.pa / r.gp; });
    [...list].sort((a, b) => a[1].drtg - b[1].drtg).forEach(([, r], i) => r.drRank = i + 1);   // 1st = best defense
    [...list].sort((a, b) => b[1].ortg - a[1].ortg).forEach(([, r], i) => r.orRank = i + 1);   // 1st = best offense
    [...list].sort((a, b) => b[1].pace - a[1].pace).forEach(([, r], i) => r.paceRank = i + 1); // 1st = fastest
    const lg = { drtg: avg(list, ([, r]) => r.drtg), ortg: avg(list, ([, r]) => r.ortg), pace: avg(list, ([, r]) => r.pace),
      paPg: avg(list, ([, r]) => r.paPg), n: list.length };
    return { teams: rows, lg };
  })().catch(e => { S.leagueP = null; throw e; });
}

// Every finished game's box score for one team: its players ("mine") and the opponent's ("theirs").
function loadTeamBox(teamId) {
  S.teamBox ||= {};
  return S.teamBox[teamId] ||= (async () => {
    const sch = await getJSON(`${ESPN}/teams/${teamId}/schedule`);
    const evs = (sch.events || []).filter(e => e.competitions?.[0]?.status?.type?.completed);
    const games = [];
    await pool(evs, 6, async e => {
      const sum = await getJSON(`${ESPN}/summary?event=${e.id}`);
      const opp = e.competitions[0].competitors.find(c => String(c.team.id) !== String(teamId));
      const mine = boxPlayers(sum, String(teamId)).filter(p => !p.dnp), theirs = boxPlayers(sum, String(opp.team.id)).filter(p => !p.dnp);
      if (mine.length && theirs.length) games.push({ id: e.id, date: new Date(e.date), oppId: String(opp.team.id), mine, theirs });
    });
    return games.sort((a, b) => b.date - a.date);
  })().catch(e => { delete S.teamBox[teamId]; throw e; });
}

const posTotals = players => {
  const t = { G: {}, F: {}, C: {} };
  for (const p of players) { const k = pos3(p.pos); if (!k) continue; for (const s of POS_STATS) t[k][s] = (t[k][s] || 0) + p.g[s]; }
  return t;
};
const avgPos = sides => {
  const out = { G: {}, F: {}, C: {} };
  for (const k of POSITIONS) for (const s of POS_STATS) out[k][s] = avg(sides, side => posTotals(side)[k][s] || 0);
  return out;
};

// League baseline: what an average team produces by position, from every game in the last 10 days (loaded once, shared by all previews).
function loadLeagueBaseline() {
  return S.baseP ||= (async () => {
    const days = [...Array(10)].map((_, i) => { const d = new Date(Date.now() - (i + 1) * 864e5); return d.toISOString().slice(0, 10).replace(/-/g, ''); });
    const ids = new Set();
    await pool(days, 5, async d => {
      const sb = await getJSON(`${ESPN}/scoreboard?dates=${d}`);
      (sb.events || []).filter(e => e.status?.type?.completed).forEach(e => ids.add(e.id));
    });
    const sides = [];
    await pool([...ids], 6, async id => {
      const sum = await getJSON(`${ESPN}/summary?event=${id}`);
      for (const t of sum.boxscore?.players || []) { const ps = boxPlayers(sum, String(t.team.id)).filter(p => !p.dnp); if (ps.length) sides.push(ps); }
    });
    if (sides.length < 20) throw new Error('not enough games');
    return { base: avgPos(sides), games: sides.length / 2 };
  })().catch(e => { S.baseP = null; throw e; });
}

// What each of the two teams allows by position, against the league baseline (falls back to both teams' games if that can't load).
function defenseVsPosition(gamesA, gamesB, league) {
  const base = league?.base || avgPos([...gamesA, ...gamesB].flatMap(g => [g.mine, g.theirs]));
  return { a: avgPos(gamesA.map(g => g.theirs)), b: avgPos(gamesB.map(g => g.theirs)), base, nA: gamesA.length, nB: gamesB.length, baseGames: league?.games };
}
// Multiplier for a stat vs. this defense, pulled toward 1 when the defense has few games.
function matchupFactor(dvp, side, pos, stat) {
  const allowed = dvp[side]?.[pos]?.[stat], base = dvp.base?.[pos]?.[stat], n = side === 'a' ? dvp.nA : dvp.nB;
  if (!allowed || !base) return 1;
  return 1 + (allowed / base - 1) * Math.min(1, n / 15);
}
const softness = f => f >= 1.06 ? ['soft', 'soft'] : f <= 0.94 ? ['tough', 'tough'] : ['avg', 'average'];

// A player's season profile from his team's box scores (works for bench players too).
function playerProfile(games, pid) {
  const gs = games.map(g => g.mine.find(p => p.id === pid)?.g).filter(Boolean).filter(g => g.min > 0);
  if (!gs.length) return null;
  const sum = k => gs.reduce((s, g) => s + g[k], 0);
  const min = sum('min');
  const per36 = k => min ? sum(k) / min * 36 : 0;
  const tsa = 2 * (sum('fga') + 0.44 * sum('fta'));
  return { n: gs.length, min: min / gs.length, stl: sum('stl') / gs.length, blk: sum('blk') / gs.length, dreb: sum('dreb') / gs.length,
    pm: sum('pm') / gs.length, pm36: per36('pm'), stocks36: per36('stl') + per36('blk'), pts36: per36('pts'), ts: tsa ? sum('pts') / tsa : NaN };
}

function vsOpp(pid, oppAbbr) {
  const g = (S.gamelogs[pid] || []).filter(x => x.opp === oppAbbr);
  return g.length ? g : null;
}

// ---- "Why" explanations for the ratings (shown when a number is tapped)
const sgn = v => (v >= 0 ? '+' : '') + fmt1(v);
const whyLi = (icon, text) => `<li><span class="why-ic">${icon}</span><span>${text}</span></li>`;
function teamTrend(games, key) {   // points per game in the last 10 vs the whole season, from box scores
  const pts = g => g[key].reduce((s, p) => s + p.g.pts, 0);
  const all = avg(games, pts), last = avg(games.slice(0, 10), pts);
  return { all, last, n10: Math.min(10, games.length) };
}
function topScorersVs(games, pos, k = 3) {   // opposing players at a position who scored most against this team
  const by = {};
  for (const g of games) for (const p of g.theirs) if (pos3(p.pos) === pos) {
    const o = by[p.id] ||= { name: p.name, pts: 0, n: 0 }; o.pts += p.g.pts; o.n++;
  }
  return Object.values(by).map(o => ({ ...o, avg: o.pts / o.n })).sort((a, b) => b.pts - a.pts).slice(0, k);
}
function ratingWhy(key) {
  const R = S.gpR; if (!R) return '';
  const [kind, side, a1, a2] = key.split(':');
  const T = side === 'a' ? R.A : R.H, r = R.lg.teams[T.id], L = R.lg.lg, games = side === 'a' ? R.boxA : R.boxH;
  const n = L.n, out = [];
  if (kind === 'drtg') {
    out.push(whyLi('ℹ', `${esc(T.abbr)} allow <b>${fmt1(r.paPg)}</b> points a game on about <b>${fmt1(r.pace)}</b> possessions, which works out to <b>${fmt1(r.drtg)}</b> per 100 possessions.`));
    const d = r.drtg - L.drtg;
    out.push(whyLi(d <= 0 ? '▲' : '▼', `That's ${fmt1(Math.abs(d))} ${d <= 0 ? 'better' : 'worse'} than the league average (${fmt1(L.drtg)}), ${ord(r.drRank)} of ${n}.`));
    if (r.pace < L.pace - 1.5) out.push(whyLi('•', `They play slow (${ord(r.paceRank)} in pace), so their points allowed per game look better than the rating alone.`));
    else if (r.pace > L.pace + 1.5) out.push(whyLi('•', `They play fast (${ord(r.paceRank)} in pace), so they give up more points a game than the rating alone suggests.`));
    const t = teamTrend(games, 'theirs');
    if (t.n10 >= 5 && Math.abs(t.last - t.all) >= 2) out.push(whyLi(t.last > t.all ? '⚠' : '▲', `Trend: ${t.last > t.all ? 'getting worse' : 'tightening up'}. They've allowed ${fmt1(t.last)} a game over the last ${t.n10}, vs ${fmt1(t.all)} for the season.`));
    const weak = POSITIONS.map(p => [p, matchupFactor(R.dvp, side, p, 'pts')]).sort((x, y) => y[1] - x[1])[0];
    if (weak[1] >= 1.04) out.push(whyLi('•', `Weak spot: ${POS_NAMES[weak[0]].toLowerCase()} score ${Math.round((weak[1] - 1) * 100)}% more than average against them.`));
  } else if (kind === 'ortg') {
    out.push(whyLi('ℹ', `${esc(T.abbr)} score <b>${fmt1(r.pf / r.gp)}</b> points a game on about <b>${fmt1(r.pace)}</b> possessions, which works out to <b>${fmt1(r.ortg)}</b> per 100.`));
    const d = r.ortg - L.ortg;
    out.push(whyLi(d >= 0 ? '▲' : '▼', `That's ${fmt1(Math.abs(d))} ${d >= 0 ? 'better' : 'worse'} than the league average (${fmt1(L.ortg)}), ${ord(r.orRank)} of ${n}.`));
    const t = teamTrend(games, 'mine');
    if (t.n10 >= 5 && Math.abs(t.last - t.all) >= 2) out.push(whyLi(t.last > t.all ? '▲' : '▼', `Trend: scoring ${fmt1(t.last)} a game over the last ${t.n10}, vs ${fmt1(t.all)} for the season.`));
  } else if (kind === 'pace') {
    out.push(whyLi('ℹ', `Pace is possessions per game. ${esc(T.abbr)} average <b>${fmt1(r.pace)}</b>; the league average is ${fmt1(L.pace)}.`));
    out.push(whyLi('•', r.pace >= L.pace ? `A faster game means more shots for everyone, which helps overs on both sides.` : `A slower game means fewer shots for everyone, which can drag down overs on both sides.`));
  } else if (kind === 'pa') {
    const d = r.paPg - L.paPg;
    out.push(whyLi(d <= 0 ? '▲' : '▼', `${esc(T.abbr)} allow ${fmt1(r.paPg)} points a game, ${fmt1(Math.abs(d))} ${d <= 0 ? 'fewer' : 'more'} than the league average (${fmt1(L.paPg)}).`));
    out.push(whyLi('•', `This mixes defense and pace together; the defensive rating takes pace out.`));
  } else if (kind === 'dvp') {
    const pos = a1, stat = a2, lab = { pts: 'points', reb: 'rebounds', ast: 'assists', tpm: '3s' }[stat];
    const allowed = R.dvp[side][pos][stat], base = R.dvp.base[pos][stat], ng = side === 'a' ? R.dvp.nA : R.dvp.nB, f = matchupFactor(R.dvp, side, pos, stat);
    out.push(whyLi('ℹ', `Opposing ${POS_NAMES[pos].toLowerCase()} combine for <b>${fmt1(allowed)}</b> ${lab} a game against ${esc(T.abbr)}; a league-average team gives up ${fmt1(base)}.`));
    const raw = Math.round((allowed / base - 1) * 100), shown = Math.round((f - 1) * 100);
    if (raw !== shown) out.push(whyLi('•', `The raw gap is ${raw >= 0 ? '+' : ''}${raw}%; it's shown as ${shown >= 0 ? '+' : ''}${shown}% because only ${ng} games are in (pulled toward average until 15 games).`));
    if (stat === 'pts') {
      const top = topScorersVs(games, pos);
      if (top.length) out.push(whyLi('•', `Who did it: ${top.map(o => `${esc(o.name)} ${fmt1(o.avg)}${o.n > 1 ? ` (${o.n}g)` : ''}`).join(' · ')}.`));
    }
    out.push(whyLi('⚠', `ESPN only tags players G, F or C, so wings and stretch bigs can land in different groups. Read it as a lean, not a rule.`));
  } else if (kind === 'proj') {
    const pid = a1, p = (S.rosters[T.id]?.players || []).find(x => x.id === pid);
    const defSide = side === 'a' ? 'b' : 'a', Opp = side === 'a' ? R.H : R.A;
    const mp = p && matchupProj(p, defSide);
    if (!mp) return '';
    const g = last5(pid);
    out.push(whyLi('ℹ', `${esc(p.name)} averages <b>${fmt1(mp.base)}</b> points in his last ${g.length} (${g.map(x => x.pts).join(', ')}).`));
    out.push(whyLi(mp.f >= 1 ? '▲' : '▼', `${esc(Opp.abbr)} give up ${Math.abs(Math.round((mp.f - 1) * 100))}% ${mp.f >= 1 ? 'more' : 'less'} than average to ${POS_NAMES[mp.pos].toLowerCase()}, so ${fmt1(mp.base)} × ${mp.f.toFixed(2)} = <b>${fmt1(mp.proj)}</b>.`));
    const vs = vsOpp(pid, Opp.abbr);
    if (vs?.length) out.push(whyLi('•', `Against ${esc(Opp.abbr)} this season: ${vs.map(x => x.pts).join(', ')} pts.`));
    out.push(whyLi('⚠', `Doesn't account for minutes changes, injuries or who's actually guarding him.`));
  }
  return out.length ? `<ul class="why-list">${out.join('')}</ul>` : '';
}
const whyBox = key => S.rtOpen === key ? `<div class="rt-why">${ratingWhy(key)}</div>` : '';
function toggleWhy(key) { S.rtOpen = S.rtOpen === key ? null : key; renderRatings(); S.gpMu?.(); }   // one box open at a time

// Team ratings + defense vs position for the game being previewed.
function renderRatings() {
  const R = S.gpR; if (!R) return;
  const { lg, dvp, A, H } = R;
  const n = lg.lg.n;
  const card = (T, side) => {
    const r = lg.teams[T.id];
    if (!r?.drtg) return `<div class="rt-card muted">No season totals yet for ${esc(T.name)}.</div>`;
    const tier = (rank) => rank <= 10 ? 'good' : rank > n - 10 ? 'bad' : 'mid';
    const rows = POSITIONS.map(pos => `<tr><td class="l"><b>${pos}</b> <span class="muted">${POS_NAMES[pos]}</span></td>${POS_STATS.map(s => {
      const f = matchupFactor(dvp, side, pos, s), [cls] = softness(f);
      const k = `dvp:${side}:${pos}:${s}`;
      return `<td class="dvp-${cls} why-able ${S.rtOpen === k ? 'on' : ''}" data-why="${k}">${fmt1(dvp[side][pos][s])}
        <small>${f >= 1 ? '+' : ''}${Math.round((f - 1) * 100)}%</small></td>`;
    }).join('')}</tr>`).join('');
    const tile = (kind, cls, label, val, sub) => { const k = `${kind}:${side}`;
      return `<div class="rt-n ${cls} why-able ${S.rtOpen === k ? 'on' : ''}" data-why="${k}"><span>${label} <i class="why-q">?</i></span><b>${val}</b><small>${sub}</small></div>`; };
    const openHere = S.rtOpen && S.rtOpen.split(':')[1] === side && !S.rtOpen.startsWith('proj');
    return `<div class="rt-card">
      <div class="rt-head"><img src="${T.logo}" alt=""><b>${esc(T.name)}</b> <span class="muted">· ${side === 'a' ? dvp.nA : dvp.nB} games</span></div>
      <div class="rt-nums">
        ${tile('drtg', tier(r.drRank), 'Defensive rating', fmt1(r.drtg), `${ord(r.drRank)} of ${n}`)}
        ${tile('ortg', tier(r.orRank), 'Offensive rating', fmt1(r.ortg), `${ord(r.orRank)} of ${n}`)}
        ${tile('pace', '', 'Pace', fmt1(r.pace), `${ord(r.paceRank)} fastest`)}
        ${tile('pa', '', 'Allows / game', fmt1(r.paPg), 'points')}
      </div>
      ${openHere && !S.rtOpen.startsWith('dvp') ? whyBox(S.rtOpen) : ''}
      <div class="table-wrap"><table class="dvp"><thead><tr><th class="l">Allows to…</th><th>PTS</th><th>REB</th><th>AST</th><th>3PM</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${openHere && S.rtOpen.startsWith('dvp') ? whyBox(S.rtOpen) : ''}
    </div>`;
  };
  $('#gp-ratings').innerHTML = `<div class="rt-grid">${card(A, 'a')}${card(H, 'b')}</div>
    <p class="muted gp-note">Ratings are points scored / allowed per 100 possessions this season (lower defensive rating = better defense; 1st = best).
      "Allows to" = what each defense gives up per game to all opposing guards, forwards or centers combined; the % compares it with ${dvp.baseGames ? `the league average (${Math.round(dvp.baseGames)} games, last 10 days)` : 'the average across both teams\' games'}.
      <span class="dvp-soft">Green = soft</span> (good for overs), <span class="dvp-tough">red = tough</span>. Tap any number to see why. Computed from ESPN box scores.</p>`;
  $$('#gp-ratings [data-why]').forEach(el => el.onclick = () => toggleWhy(el.dataset.why));
}

// Matchup-adjusted projection: his last-5 average scaled by how much the opposing defense allows to his position.
function matchupProj(p, defSide, stat = 'pts') {
  const R = S.gpR, g = last5(p.id), pos = pos3(p.espnPos || p.pos);
  if (!R || !g?.length || !pos) return null;
  const f = matchupFactor(R.dvp, defSide, pos, stat);
  const base = avg(g, x => x[stat]);
  return { proj: base * f, base, f, pos };
}
const profileOf = (p, teamSide) => S.gpR ? playerProfile(teamSide === 'a' ? S.gpR.boxA : S.gpR.boxH, p.id) : null;

function renderMatchups(A, H, fa, fh) {
  const side = (p, team, opp, right) => {
    if (!p) return `<div class="mu-p ${right ? 'right' : ''} muted">No healthy player listed</div>`;
    const g = last5(p.id), vs = vsOpp(p.id, opp.abbr);
    const mySide = team === A ? 'a' : 'b', defSide = mySide === 'a' ? 'b' : 'a';
    const mp = matchupProj(p, defSide), pr = profileOf(p, mySide);
    return `<div class="mu-p ${right ? 'right' : ''}" data-team="${team.id}" data-player="${p.id}">
      <img src="${p.headshot}" alt="" onerror="this.style.visibility='hidden'">
      <div><div class="mu-name">${starterMark(p)}${esc(p.name)} ${banMark(p.id, p.name)}${injBadge(p.injury)}</div>
        <div class="mu-stats">L5: ${statLine(g)}</div>
        ${mp ? `<div class="mu-proj why-able ${S.rtOpen === `proj:${mySide}:${p.id}` ? 'on' : ''}" data-why="proj:${mySide}:${p.id}">Vs ${esc(opp.abbr)} D: <b>${fmt1(mp.proj)} pts</b> projected <span class="dvp-${softness(mp.f)[0]}">(${mp.f >= 1 ? '+' : ''}${Math.round((mp.f - 1) * 100)}%, ${softness(mp.f)[1]} vs ${POS_NAMES[mp.pos].toLowerCase()})</span> <i class="why-q">?</i></div>
          ${whyBox(`proj:${mySide}:${p.id}`)}` : ''}
        ${pr ? `<div class="mu-def">Def: ${fmt1(pr.stl)} stl · ${fmt1(pr.blk)} blk · ${fmt1(pr.dreb)} dreb · <span class="${pr.pm >= 0 ? 'win' : 'loss'}">${pr.pm >= 0 ? '+' : ''}${fmt1(pr.pm)} +/-</span></div>` : ''}
        ${vs ? `<div class="mu-vs">vs ${esc(opp.abbr)} this season (${vs.length}g): ${fmt1(avg(vs, x => x.pts))} pts · ${fmt1(avg(vs, x => x.reb))} reb · ${fmt1(avg(vs, x => x.ast))} ast</div>` : ''}
      </div></div>`;
  };
  $('#gp-matchups').innerHTML = `<div class="mu-grid">
    <div class="mu-hd"><img src="${A.logo}" alt="">${esc(A.abbr)}</div><div></div><div class="mu-hd right">${esc(H.abbr)}<img src="${H.logo}" alt=""></div>
    ${SLOTS.map(s => `${side(fa[s], A, H, false)}<div class="mu-slot">${s}</div>${side(fh[s], H, A, true)}`).join('')}
  </div>`;
  $$('#gp-matchups .mu-p[data-player]').forEach(el => el.onclick = () => openPlayer(el.dataset.team, el.dataset.player));
  S.gpMu = () => renderMatchups(A, H, fa, fh);
  $$('#gp-matchups [data-why]').forEach(el => el.onclick = e => { e.stopPropagation(); toggleWhy(el.dataset.why); });
  $$('#gp-matchups .rt-why').forEach(el => el.onclick = e => e.stopPropagation());
}

// Position check boxes and a sort for both teams' player tables (kept while switching games).
const GP_SORTS = [['min', 'Minutes', g => g.min], ['pts', 'Points', g => g.pts], ['reb', 'Rebounds', g => g.reb], ['ast', 'Assists', g => g.ast],
  ['tpm', '3-pointers', g => g.tpm], ['pra', 'PRA', g => g.pts + g.reb + g.ast]];
function renderGpFilter(redraw) {
  S.gpPos ||= new Set(POSITIONS);
  S.gpSort ||= 'min';
  const box = $('#gp-filter');
  if (!box) return;
  box.innerHTML = `<span class="muted">Show:</span>
    ${POSITIONS.map(p => `<label class="chip gp-pos ${S.gpPos.has(p) ? 'on' : ''}"><input type="checkbox" data-pos="${p}" ${S.gpPos.has(p) ? 'checked' : ''}> ${POS_NAMES[p]}</label>`).join('')}
    <span class="muted gp-sortlbl">Sort by:</span>
    <select id="gp-sort" aria-label="Sort players by">${GP_SORTS.map(([k, l]) => `<option value="${k}" ${k === S.gpSort ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  $$('#gp-filter [data-pos]').forEach(c => c.onchange = () => {
    c.checked ? S.gpPos.add(c.dataset.pos) : S.gpPos.delete(c.dataset.pos);
    if (!S.gpPos.size) S.gpPos = new Set(POSITIONS);   // unticking everything shows everyone again
    redraw();
  });
  $('#gp-sort').onchange = () => { S.gpSort = $('#gp-sort').value; redraw(); };
}

function renderGameRoster(T, Opp, roster, key) {
  const open = S.gpOpen || (S.gpOpen = new Set());
  const pos = S.gpPos || new Set(POSITIONS), all = pos.size === POSITIONS.length;
  const sortF = (GP_SORTS.find(s => s[0] === S.gpSort) || GP_SORTS[0])[2];
  const rows = roster.players.filter(p => all || pos.has(p.pos)).map(p => ({ p, g: last5(p.id) }))
    .sort((x, y) => isOut(x.p) - isOut(y.p) || (avg(y.g || [], sortF) || 0) - (avg(x.g || [], sortF) || 0));
  // Group totals for the players shown (not out, with games): makes the two teams easy to compare.
  const live = rows.filter(r => !isOut(r.p) && r.g?.length);
  const tot = f => fmt1(live.reduce((s, r) => s + avg(r.g, f), 0));
  const groupName = all ? 'Whole team' : POSITIONS.filter(p => pos.has(p)).map(p => POS_NAMES[p]).join(' + ');
  const A = (g, f) => g?.length ? fmt1(avg(g, f)) : g ? '–' : '…';
  const mySide = key === 'a' ? 'a' : 'b', defSide = mySide === 'a' ? 'b' : 'a';
  const rated = !!S.gpR;
  const body = rows.map(({ p, g }) => {
    const vs = vsOpp(p.id, Opp.abbr);
    const mp = matchupProj(p, defSide), pr = profileOf(p, mySide);
    const ratingCells = `<td data-l="Proj PTS" class="proj ${mp ? 'dvp-' + softness(mp.f)[0] : ''}" title="${mp ? `Last-5 ${fmt1(mp.base)} × ${Opp.abbr} defense vs ${POS_NAMES[mp.pos].toLowerCase()} (${mp.f >= 1 ? '+' : ''}${Math.round((mp.f - 1) * 100)}%)` : ''}">${mp ? fmt1(mp.proj) : rated ? '–' : '…'}</td>
      <td data-l="STL">${pr ? fmt1(pr.stl) : rated ? '–' : '…'}</td><td data-l="BLK">${pr ? fmt1(pr.blk) : rated ? '–' : '…'}</td><td data-l="DREB">${pr ? fmt1(pr.dreb) : rated ? '–' : '…'}</td>
      <td data-l="+/-" class="${pr ? (pr.pm >= 0 ? 'win' : 'loss') : ''}">${pr ? (pr.pm >= 0 ? '+' : '') + fmt1(pr.pm) : rated ? '–' : '…'}</td>`;
    const detail = open.has(p.id) && g?.length ? `<tr class="gp-detail"><td colspan="14">
        ${mp ? `<div class="rt-why"><b>Why ${fmt1(mp.proj)} projected points</b>${ratingWhy(`proj:${mySide}:${p.id}`)}</div>` : ''}
        ${pr ?`<div class="mu-def">Season profile (${pr.n} games): ${fmt1(pr.min)} min · ${fmt1(pr.pts36)} pts per 36 · ${Number.isFinite(pr.ts) ? Math.round(pr.ts * 100) + '% TS' : ''} ·
          ${fmt1(pr.stocks36)} steals+blocks per 36 · ${pr.pm36 >= 0 ? '+' : ''}${fmt1(pr.pm36)} +/- per 36</div>` : ''}
        <table class="mini">
        <thead><tr><th class="l">Date</th><th class="l">Opp</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>3PM</th><th>PRA</th><th>FG</th></tr></thead>
        <tbody>${g.map(x => `<tr><td class="l">${fmtDate(x.date)}</td><td class="l">${x.atVs} ${esc(x.opp)} <span class="${x.result === 'W' ? 'win' : 'loss'}">${esc(x.result)}</span></td>
          <td>${x.min}</td><td>${x.pts}</td><td>${x.reb}</td><td>${x.ast}</td><td>${x.tpm}</td><td>${x.pts + x.reb + x.ast}</td><td>${x.fgm}-${x.fga}</td></tr>`).join('')}</tbody></table>
        ${vs ? `<div class="mu-vs">vs ${esc(Opp.abbr)} this season: ${vs.map(x => `${fmtDate(x.date)} ${x.pts}/${x.reb}/${x.ast}`).join(' · ')} <span class="muted">(pts/reb/ast)</span></div>` : ''}
        <button class="btn ghost sm" data-full="${p.id}">Full player page →</button></td></tr>` : '';
    return `<tr class="gp-row ${isOut(p) ? 'out' : ''} ${open.has(p.id) ? 'open' : ''}" data-pid="${p.id}">
      <td class="l"><span class="caret">${open.has(p.id) ? '▾' : '▸'}</span> ${starterMark(p)}<b>${esc(p.name)}</b> ${banMark(p.id, p.name)}${injBadge(p.injury)}</td>
      <td class="l muted pos-cell">${esc(p.espnPos || '')}</td>
      <td data-l="MIN">${A(g, x => x.min)}</td><td data-l="PTS"><b>${A(g, x => x.pts)}</b></td><td data-l="REB">${A(g, x => x.reb)}</td><td data-l="AST">${A(g, x => x.ast)}</td>
      <td data-l="3PM">${A(g, x => x.tpm)}</td><td data-l="PRA">${A(g, x => x.pts + x.reb + x.ast)}</td>
      ${ratingCells}
      <td data-l="vs ${esc(Opp.abbr)}" class="muted">${vs ? fmt1(avg(vs, x => x.pts)) : '–'}</td></tr>${detail}`;
  }).join('');
  const box = document.getElementById(`gp-r-${key}`) || (() => {
    const d = document.createElement('div'); d.id = `gp-r-${key}`; d.className = 'gp-roster'; $('#gp-rosters').appendChild(d); return d;
  })();
  box.innerHTML = `<h4 style="--tc:${T.color}"><img src="${T.logo}" alt="">${esc(T.name)}</h4>
    <div class="table-wrap"><table><thead>
      <tr class="grp"><th colspan="8" class="l">Last 5 games</th><th>Tonight</th><th colspan="4">Defense · season per game</th><th></th></tr>
      <tr><th class="l">Player</th><th class="l">Pos</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>3PM</th><th>PRA</th>
      <th title="Last-5 points adjusted for how much ${esc(Opp.name)} allows to his position">Proj PTS</th>
      <th>STL</th><th>BLK</th><th>DREB</th><th title="Average plus/minus: team points minus opponent points while he's on the floor">+/-</th>
      <th title="Points per game against ${esc(Opp.name)} this season">vs ${esc(Opp.abbr)}</th></tr></thead><tbody>${body ||
        `<tr><td class="l muted" colspan="14">No ${esc(groupName.toLowerCase())} listed.</td></tr>`}</tbody>
      ${live.length ? `<tfoot><tr class="gp-total"><td class="l" colspan="2">${esc(groupName)} total <span class="muted">(${live.length} playing${rows.some(r => !isOut(r.p) && !r.g) ? ', still loading…' : ''})</span></td>
        <td></td><td data-l="PTS"><b>${tot(x => x.pts)}</b></td><td data-l="REB">${tot(x => x.reb)}</td><td data-l="AST">${tot(x => x.ast)}</td><td data-l="3PM">${tot(x => x.tpm)}</td>
        <td data-l="PRA">${tot(x => x.pts + x.reb + x.ast)}</td><td colspan="6"></td></tr></tfoot>` : ''}</table></div>`;
  $$('.gp-row', box).forEach(r => r.onclick = () => {
    open.has(r.dataset.pid) ? open.delete(r.dataset.pid) : open.add(r.dataset.pid);
    renderGameRoster(T, Opp, roster, key);
  });
  $$('[data-full]', box).forEach(b => b.onclick = e => { e.stopPropagation(); openPlayer(T.id, b.dataset.full); });
}

function renderNews() {
  const f = NEWS_FILTERS.find(x => x[0] === (S.newsFilter || 'all'));
  $('#news-filter').innerHTML = NEWS_FILTERS.map(([k, label, fn]) => {
    const n = S.news.filter(fn).length;
    return n || k === 'all' ? `<button class="chip ${k === f[0] ? 'on' : ''}" data-k="${k}">${esc(label)} <span class="muted">${n}</span></button>` : '';
  }).join('');
  $$('#news-filter .chip').forEach(c => c.onclick = () => { S.newsFilter = c.dataset.k; renderNews(); });
  const list = S.news.filter(f[2]);
  if (!list.length) { $('#home-news').innerHTML = '<p class="empty">No stories in this category right now.</p>'; return; }
  const [top, ...rest] = list;
  const card = (a, big) => `<button class="news-card ${big ? 'big' : ''}" data-id="${a.id}">
      ${newsImg(a) ? `<div class="news-img" style="background-image:url('${esc(newsImg(a))}')"></div>` : '<div class="news-img none"></div>'}
      <div class="news-body">
        <div class="news-meta"><span class="kind k-${esc(a.type)}">${newsKind(a)}</span> ${ago(a.published)}${a.byline ? ` · ${esc(a.byline)}` : ''}</div>
        <h3>${esc(a.headline)}</h3>
        ${big || a.description ? `<p>${esc(a.description || '')}</p>` : ''}
      </div></button>`;
  $('#home-news').innerHTML = card(top, true) + `<div class="news-grid">${rest.map(a => card(a, false)).join('')}</div>`
    + `<p class="muted news-foot">News from ESPN · updates every few minutes while this page is open.</p>`;
  $$('#home-news .news-card').forEach(b => b.onclick = () => openArticle(b.dataset.id));
}

// Keep only simple, safe formatting from article HTML.
function cleanStory(html) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const KEEP = new Set(['P', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'B', 'STRONG', 'EM', 'I', 'BLOCKQUOTE', 'BR']);
  const walk = node => {
    [...node.childNodes].forEach(ch => {
      if (ch.nodeType === 3) return;
      if (ch.nodeType !== 1) { ch.remove(); return; }
      walk(ch);
      if (ch.tagName === 'A') {
        const href = ch.getAttribute('href') || '';
        [...ch.attributes].forEach(at => ch.removeAttribute(at.name));
        if (/^https?:\/\//.test(href)) { ch.setAttribute('href', href); ch.setAttribute('target', '_blank'); ch.setAttribute('rel', 'noopener'); }
      } else if (KEEP.has(ch.tagName)) {
        [...ch.attributes].forEach(at => ch.removeAttribute(at.name));
      } else if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED'].includes(ch.tagName)) {
        ch.remove();
      } else {
        ch.replaceWith(...ch.childNodes);   // unknown tag (e.g. ESPN photo/video placeholders): keep its text only
      }
    });
  };
  const root = doc.body.firstChild; walk(root);
  return root.innerHTML;
}

async function openArticle(id) {
  const a = typeof id === 'object' ? id : S.news.find(x => String(x.id) === String(id));
  id = a?.id;
  if (!a) return;
  const web = a.links?.web?.href;
  const head = `<div class="reader-meta"><span class="kind k-${esc(a.type)}">${newsKind(a)}</span>
      ${new Date(a.published).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
      ${a.byline ? ` · ${esc(a.byline)}` : ''}</div>
    <h2>${esc(a.headline)}</h2>
    ${newsImg(a) ? `<img class="reader-img" src="${esc(newsImg(a))}" alt="">` : ''}`;
  const foot = web ? `<p class="reader-foot"><a class="btn ghost" href="${esc(web)}" target="_blank" rel="noopener">Open on ESPN.com ↗</a></p>` : '';
  $('#reader-body').innerHTML = head + loading('Loading the story…') + foot;
  $('#reader').classList.remove('hidden');
  document.body.classList.add('no-scroll');
  let story = '';
  try {
    const d = await getJSON(`${ESPN_ARTICLE}/${encodeURIComponent(id)}`);
    story = d.headlines?.[0]?.story || '';
  } catch { }
  if ($('#reader').classList.contains('hidden')) return;
  $('#reader-body').innerHTML = head
    + `<div class="reader-story">${story ? cleanStory(story) : `<p>${esc(a.description || '')}</p>
        <p class="muted">${a.type === 'Media' ? 'This one is a video.' : 'The full story isn’t available here.'} Open it on ESPN.com to ${a.type === 'Media' ? 'watch' : 'read'} it.</p>`}</div>` + foot;
  $('#reader .modal-card').scrollTop = 0;
}
function closeArticle() { $('#reader').classList.add('hidden'); document.body.classList.remove('no-scroll'); }
$('#reader-close').onclick = closeArticle;
$('#reader').onclick = e => { if (e.target.id === 'reader') closeArticle(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeArticle(); });
setInterval(() => { if ($('#tab-home').classList.contains('active') && !document.hidden) loadHome(); }, HOME_REFRESH_MS);

// ---------------------------------------------------------------- MJ'S SLATE TOOLS: best spots, parlay slip, shared banned lists
const SPOT_STATS = [   // [label, stat fn, smallest season average worth flagging, scale used for ranking]
  ['PTS', g => g.pts, 8, 15], ['REB', g => g.reb, 4, 6], ['AST', g => g.ast, 3, 5], ['3PM', g => g.tpm, 1.5, 3], ['PRA', STAT_DEFS.PRA, 15, 25],
];
const halfLine = v => Math.max(0.5, Math.round(v) - 0.5);   // e.g. season 21.3 -> line 20.5

async function scanSlate() {
  const games = (S.games || []).filter(e => e.competitions[0].status?.type?.state !== 'post');
  const box = $('#home-spots');
  if (!games.length) { box.innerHTML = '<p class="empty">No games left to scan today.</p>'; return; }
  // Each team's points / rebounds / assists leaders (from ESPN's scoreboard), with tonight's opponent.
  const people = new Map();
  for (const ev of games) {
    const cs = ev.competitions[0].competitors;
    for (const c of cs) {
      const opp = cs.find(x => x !== c);
      for (const cat of c.leaders || []) {
        if (cat.name === 'rating') continue;
        const a = cat.leaders?.[0]?.athlete;
        if (a && !people.has(String(a.id))) people.set(String(a.id), { id: String(a.id), name: a.displayName, teamId: String(c.team.id),
          team: c.team.abbreviation, opp: opp.team.abbreviation, home: c.homeAway === 'home', head: a.headshot || headshot(a.id), ev: ev.id });
      }
    }
  }
  const list = [...people.values()];
  let done = 0;
  const progress = () => { box.innerHTML = `<div class="spots-progress"><div style="width:${Math.round(done / list.length * 100)}%"></div></div>
    <p class="muted">Checking ${done} of ${list.length} players…</p>`; };
  progress();
  await pool(list, 6, async p => { await loadGamelog(p.id).catch(() => { }); done++; progress(); });

  const rows = [];
  for (const p of list) {
    const all = S.gamelogs[p.id] || [];
    if (all.length < 8) continue;
    const l5 = all.slice(0, 5);
    for (const [label, f, min, scale] of SPOT_STATS) {
      const s = avg(all, f), a = avg(l5, f);
      if (!(s >= min)) continue;
      const line = halfLine(s);
      // diff = % change shown; rank = same change measured against a stat-sized floor, so 1 → 2 threes doesn't outrank 20 → 28 points.
      rows.push({ p, label, s, a, diff: (a - s) / s, rank: (a - s) / Math.max(s, scale), line,
        overs: l5.filter(g => f(g) > line).length, unders: l5.filter(g => f(g) < line).length, n: l5.length });
    }
  }
  // Best stat per player only, so one player doesn't fill the list.
  const best = (cmp) => { const seen = new Set(); return rows.sort(cmp).filter(r => !seen.has(r.p.id) && seen.add(r.p.id)); };
  S.spots = { hot: best((x, y) => y.rank - x.rank).filter(r => r.diff >= 0.12).slice(0, 8),
    cold: best((x, y) => x.rank - y.rank).filter(r => r.diff <= -0.12).slice(0, 8), at: new Date(), count: list.length };
  renderSpots();
}

// The "why" box under a hot / cold player: what's behind the change, from his own game log.
function spotWhy(r, side) {
  const all = S.gamelogs[r.p.id] || [], l5 = all.slice(0, 5);
  const f = SPOT_STATS.find(s => s[0] === r.label)[1];
  const A = (g, fn) => avg(g, fn);
  const hot = side === 'hot';
  const reasons = [];

  // 1. Role: minutes.
  const m5 = A(l5, g => g.min), mS = A(all, g => g.min), dm = m5 - mS;
  if (Math.abs(dm) >= 3) reasons.push([dm > 0 ? 'up' : 'down', `<b>${dm > 0 ? 'Bigger' : 'Smaller'} role:</b> ${fmt1(m5)} minutes a game lately vs ${fmt1(mS)} on the season.`
    + (dm > 0 === hot ? ' Minutes changes tend to stick more than shooting streaks.' : '')]);
  else reasons.push(['flat', `<b>Same role:</b> ${fmt1(m5)} minutes vs ${fmt1(mS)} season, so the change isn't from playing time.`]);

  // 2. Production per minute.
  const pm5 = A(l5, g => g.min ? f(g) / g.min : 0) * 36, pmS = A(all, g => g.min ? f(g) / g.min : 0) * 36;
  if (pmS > 0 && Math.abs(pm5 - pmS) / pmS >= 0.12)
    reasons.push([pm5 > pmS ? 'up' : 'down', `<b>Per 36 minutes:</b> ${fmt1(pm5)} ${r.label} lately vs ${fmt1(pmS)} season. He's ${pm5 > pmS ? 'doing more' : 'doing less'} with his time on the floor.`]);

  // 3. Shooting: volume vs. accuracy (for scoring stats).
  if (['PTS', '3PM', 'PRA'].includes(r.label)) {
    const sum = (g, k) => g.reduce((s, x) => s + x[k], 0);
    const fga5 = A(l5, g => g.fga), fgaS = A(all, g => g.fga), tpa5 = A(l5, g => g.tpa), tpaS = A(all, g => g.tpa);
    const fg5 = sum(l5, 'fgm') / (sum(l5, 'fga') || 1), fgS = sum(all, 'fgm') / (sum(all, 'fga') || 1);
    const tp5 = sum(l5, 'tpm') / (sum(l5, 'tpa') || 1), tpS = sum(all, 'tpm') / (sum(all, 'tpa') || 1);
    const three = r.label === '3PM';
    const [vol5, volS, acc5, accS, what] = three ? [tpa5, tpaS, tp5, tpS, '3-pointers'] : [fga5, fgaS, fg5, fgS, 'shots'];
    const volUp = (vol5 - volS) / (volS || 1), accDiff = acc5 - accS;
    if (Math.abs(volUp) >= 0.12) reasons.push([volUp > 0 ? 'up' : 'down', `<b>${volUp > 0 ? 'More' : 'Fewer'} ${what}:</b> ${fmt1(vol5)} attempts a game vs ${fmt1(volS)} season.`
      + (volUp > 0 === hot ? (volUp > 0 ? ' Getting more shots is a real change, not just luck.' : ' Getting fewer shots is a real change in his role, not just a slump.') : '')]);
    if (Math.abs(accDiff) >= 0.05) reasons.push([accDiff > 0 ? 'up' : 'down', `<b>${accDiff > 0 ? 'Shooting hot' : 'Shooting cold'}:</b> ${Math.round(acc5 * 100)}% on ${what} lately vs ${Math.round(accS * 100)}% season.`
      + (Math.abs(volUp) < 0.12 ? ` On about the same number of attempts, so this part often ${accDiff > 0 ? 'cools off' : 'bounces back'}.` : '')]);
  }

  // 4. One game doing the work?
  const vals = l5.map(f), ext = hot ? Math.max(...vals) : Math.min(...vals);
  const without = (vals.reduce((s, v) => s + v, 0) - ext) / Math.max(1, vals.length - 1);
  if (vals.length >= 4 && (hot ? without < r.s * 1.05 : without > r.s * 0.95))
    reasons.push(['warn', `<b>One game drives it:</b> a ${ext} ${r.label} night. Without it he's at ${fmt1(without)}, close to his ${fmt1(r.s)} average.`]);
  else if (vals.length >= 4) reasons.push([hot ? 'up' : 'down', `<b>Steady, not one fluke:</b> even leaving out his ${hot ? 'best' : 'worst'} game he's at ${fmt1(without)} vs ${fmt1(r.s)} season.`]);

  // 5. Tonight's setting: home / away, and this opponent.
  const where = all.filter(g => (g.atVs === '@') !== r.p.home);
  if (where.length >= 3) reasons.push(['info', `<b>${r.p.home ? 'At home' : 'On the road'} tonight:</b> he averages ${fmt1(A(where, f))} ${r.label} ${r.p.home ? 'at home' : 'away'} this season (${where.length} games).`]);
  const vs = all.filter(g => g.opp === r.p.opp);
  if (vs.length) reasons.push(['info', `<b>Vs ${esc(r.p.opp)} this season:</b> ${vs.map(g => `${f(g)} on ${fmtDate(g.date)}`).join(', ')}.`]);

  const icon = { up: '▲', down: '▼', flat: '•', warn: '⚠', info: 'ℹ' };
  return `<div class="spot-why ${side}">
    <div class="why-games">${l5.map(g => `<span class="${f(g) > r.line ? 'over' : f(g) < r.line ? 'under' : ''}" title="${fmtDate(g.date)} ${g.atVs} ${esc(g.opp)}">
      <b>${f(g)}</b><small>${g.atVs === '@' ? '@' : ''}${esc(g.opp)}</small></span>`).join('')}<em>line ${r.line}</em></div>
    <ul>${reasons.map(([k, t]) => `<li class="why-${k}"><span>${icon[k]}</span><div>${t}</div></li>`).join('')}</ul>
    <p class="muted">Last 5 games, newest first. Based on his game log only. It can't see injuries to teammates or lineup news.</p>
  </div>`;
}

function renderSpots() {
  const { hot, cold, at, count } = S.spots;
  const item = (r, side) => {
    const ban = Ban.active(r.p.id, r.p.name);
    return `<div class="spot ${side}" data-why="${r.p.id}" title="Click for why">
      <img src="${esc(r.p.head)}" alt="" onerror="this.style.visibility='hidden'">
      <div class="spot-main">
        <div class="spot-name">${esc(r.p.name)} ${ban ? '<span class="ban-mark" title="On your banned list">🚫</span>' : ''}
          <span class="muted">${esc(r.p.team)} ${r.p.home ? 'vs' : '@'} ${esc(r.p.opp)}</span></div>
        <div class="spot-stat"><b>${r.label}</b> ${fmt1(r.a)} last 5 vs ${fmt1(r.s)} season
          <span class="spot-diff">${r.diff > 0 ? '+' : ''}${Math.round(r.diff * 100)}%</span></div>
        <div class="muted spot-hits">${side === 'hot' ? `Over ${r.line} in ${r.overs}` : `Under ${r.line} in ${r.unders}`} of ${r.n}${ban ? ' · on your banned list' : ''}</div>
      </div>
      <div class="spot-act">
        <button class="btn ghost sm" data-spot="${r.p.id}" data-stat="${r.label}" data-line="${r.line}" data-side="${side === 'hot' ? 'over' : 'under'}">+ ${side === 'hot' ? 'Over' : 'Under'} ${r.line}</button>
        <button class="btn ghost sm" data-view="${r.p.id}" data-team="${r.p.teamId}">Form →</button>
      </div></div>
      ${S.spotOpen === r.p.id ? spotWhy(r, side) : ''}`;
  };
  $('#home-spots').innerHTML = `<div class="spots-grid">
      <div><h3 class="spots-h hot">🔥 Running hot</h3>${hot.map(r => item(r, 'hot')).join('') || '<p class="muted">Nobody well above their average.</p>'}</div>
      <div><h3 class="spots-h cold">🧊 Cooling off</h3>${cold.map(r => item(r, 'cold')).join('') || '<p class="muted">Nobody well below their average.</p>'}</div>
    </div>
    <p class="muted spots-foot">Scanned ${count} players at ${at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} ·
      each player's biggest change (12%+) shown · line = season average rounded to the nearest .5 ·
      <button class="linkish" id="spots-rescan">Scan again</button></p>`;
  $('#spots-rescan').onclick = scanSlate;
  $$('#home-spots [data-why]').forEach(el => el.onclick = e => {
    if (e.target.closest('button')) return;
    S.spotOpen = S.spotOpen === el.dataset.why ? null : el.dataset.why;
    renderSpots();
  });
  $$('#home-spots [data-view]').forEach(b => b.onclick = () => openPlayer(b.dataset.team, b.dataset.view));
  $$('#home-spots [data-spot]').forEach(b => b.onclick = () => {
    const p = [...hot, ...cold].find(r => r.p.id === b.dataset.spot).p;
    Slip.add({ playerId: p.id, name: p.name, teamId: p.teamId, team: p.team, stat: b.dataset.stat, line: +b.dataset.line, side: b.dataset.side });
  });
}

// Parlay slip: saved in this browser. Each leg: { id, playerId, name, teamId, team, stat, line, side }.
const SLIP_KEY = 'courtside-edge.slip.v1';
const Slip = {
  all() { try { return JSON.parse(localStorage.getItem(SLIP_KEY)) || []; } catch { return []; } },
  save(list) { try { localStorage.setItem(SLIP_KEY, JSON.stringify(list)); } catch { } updateSlipButton(); },
  add(leg) {
    const list = Slip.all();
    const same = list.find(l => l.playerId === leg.playerId && l.stat === leg.stat);
    if (same) Object.assign(same, { line: leg.line, side: leg.side });
    else list.push({ id: crypto.randomUUID(), ...leg });
    Slip.save(list);
    flashSlip(`${leg.name} ${leg.side === 'over' ? 'over' : 'under'} ${leg.line} ${leg.stat}`);
  },
};
function updateSlipButton() {
  const n = Slip.all().length;
  $('#slip-n').textContent = n;
  $('#slip-open').classList.toggle('hidden', !n);
  // Phones: the slip lives in the bottom bar (the floating button would cover the page).
  const bn = $('#bnav-slip-n');
  if (bn) { bn.textContent = n; bn.hidden = !n; }
}
function flashSlip(text) {
  const b = $('#slip-open');
  b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
  const bb = $('#bnav-slip');
  if (bb) { bb.classList.remove('pop'); void bb.offsetWidth; bb.classList.add('pop'); }
  b.title = `Added: ${text}`;
}

async function renderSlip() {
  const legs = Slip.all();
  const body = $('#slip-body');
  if (!legs.length) { body.innerHTML = '<h2>Your slip</h2><p class="empty">No legs yet. Add one from a player page or Tonight\'s best spots.</p>'; return; }
  body.innerHTML = '<h2>Your slip</h2>' + loading('Checking each leg…');
  await pool(legs, 4, l => l.sport === 'nfl' ? nflSlip.load(l.playerId) : loadGamelog(l.playerId));
  if ($('#slip').classList.contains('hidden')) return;
  const fOf = l => l.sport === 'nfl' ? nflSlip.f(l.stat) : STAT_DEFS[l.stat];
  const rate = (games, l) => {
    const f = fOf(l);
    const hits = games.filter(g => l.side === 'over' ? f(g) > l.line : f(g) < l.line).length;
    return { hits, n: games.length, p: games.length ? hits / games.length : NaN };
  };
  let combined = 1;
  const rows = legs.map(l => {
    const all = (l.sport === 'nfl' ? nflSlip.games(l.playerId) : S.gamelogs[l.playerId]) || [], f = fOf(l);
    const r5 = rate(all.slice(0, 5), l), r10 = rate(all.slice(0, 10), l), rs = rate(all, l);
    combined *= Number.isFinite(r10.p) ? r10.p : 0;
    const ban = Ban.active(l.playerId, l.name);
    const cls = p => p >= 0.7 ? 'win' : p <= 0.4 ? 'loss' : '';
    return `<tr>
      <td class="l"><b>${esc(l.name)}</b> ${ban ? '<span class="ban-mark" title="On your banned list">🚫</span>' : ''}<div class="muted">${esc(l.team)}</div></td>
      <td class="l"><select data-side="${l.id}"><option value="over" ${l.side === 'over' ? 'selected' : ''}>Over</option><option value="under" ${l.side === 'under' ? 'selected' : ''}>Under</option></select>
        <input data-line="${l.id}" type="number" step="0.5" min="0" value="${l.line}"> <b>${esc(l.sport === 'nfl' ? nflSlip.short(l.stat) : l.stat)}</b>${l.sport === 'nfl' ? ' <span class="muted">NFL</span>' : ''}</td>
      <td class="${cls(r5.p)}">${r5.hits}/${r5.n}</td><td class="${cls(r10.p)}">${r10.hits}/${r10.n}</td>
      <td class="muted">${Number.isFinite(rs.p) ? Math.round(rs.p * 100) + '%' : '–'}</td>
      <td>${fmt1(avg(all.slice(0, 5), f))}</td>
      <td><button class="btn ghost sm danger" data-del="${l.id}" title="Remove">✕</button></td></tr>`;
  }).join('');
  const banned = legs.filter(l => Ban.active(l.playerId, l.name));
  body.innerHTML = `<h2>Your slip <span class="muted">· ${legs.length} leg${legs.length > 1 ? 's' : ''}</span></h2>
    <div class="table-wrap"><table>
      <thead><tr><th class="l">Player</th><th class="l">Leg</th><th>Last 5</th><th>Last 10</th><th>Season</th><th>L5 avg</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${banned.length ? `<div class="ban-note">🚫 ${banned.map(l => esc(l.name)).join(', ')} ${banned.length > 1 ? 'are' : 'is'} on your banned list. Are you sure?</div>` : ''}
    <div class="slip-sum">Rough chance every leg hits: <b>${legs.length > 1 ? (combined * 100).toFixed(1) + '%' : '–'}</b>
      <span class="muted">(last-10 hit rates multiplied together, as if the legs were independent. Real odds differ.)</span></div>
    <div class="slip-actions">
      <button class="btn ghost" id="slip-copy">Copy slip</button>
      <button class="btn ghost danger" id="slip-clear">Clear slip</button>
    </div>
    <p class="muted">Saved in this browser only. For research, not betting advice. Bet responsibly. 21+.</p>`;
  const edit = (id, patch) => { Slip.save(Slip.all().map(l => l.id === id ? { ...l, ...patch } : l)); renderSlip(); };
  $$('#slip-body [data-side]').forEach(s => s.onchange = () => edit(s.dataset.side, { side: s.value }));
  $$('#slip-body [data-line]').forEach(i => i.onchange = () => edit(i.dataset.line, { line: Math.max(0, parseFloat(i.value) || 0) }));
  $$('#slip-body [data-del]').forEach(b => b.onclick = () => { Slip.save(Slip.all().filter(l => l.id !== b.dataset.del)); renderSlip(); });
  $('#slip-clear').onclick = () => { if (confirm('Remove every leg from your slip?')) { Slip.save([]); renderSlip(); } };
  $('#slip-copy').onclick = async () => {
    const text = Slip.all().map(l => `${l.name} (${l.team}) ${l.side === 'over' ? 'Over' : 'Under'} ${l.line} ${l.stat}`).join('\n');
    try { await navigator.clipboard.writeText(text); $('#slip-copy').textContent = 'Copied ✓'; } catch { $('#slip-copy').textContent = 'Copy failed'; }
  };
}
function initSlip() {
  updateSlipButton();
  const open = () => { $('#slip').classList.remove('hidden'); document.body.classList.add('no-scroll'); renderSlip(); };
  const close = () => { $('#slip').classList.add('hidden'); document.body.classList.remove('no-scroll'); };
  $('#slip-open').onclick = open;
  $('#slip-close').onclick = close;
  $('#slip').onclick = e => { if (e.target.id === 'slip') close(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  window.addEventListener('storage', e => { if (e.key === SLIP_KEY) updateSlipButton(); });
  $('#spots-scan').onclick = scanSlate;
}

// Shared banned lists: the list travels inside the link itself (no server storage), read-only for whoever opens it.
const b64url = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = s => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
function shareBanned() {
  const active = Ban.all().filter(b => !b.redeemedAt).slice(0, 40);
  const box = $('#ban-share-box');
  box.classList.remove('hidden');
  if (!active.length) { box.innerHTML = '<p class="muted">Ban somebody first, then share the list.</p>'; return; }
  const by = (localStorage.getItem('courtside-edge.banned-by') || '').slice(0, 40);
  const data = { v: 1, by, l: active.map(b => ({ n: b.name, p: b.playerId, t: b.team, ti: b.teamId, r: (b.reason || '').slice(0, 300), b: b.by, d: b.bannedAt })) };
  const url = `${location.origin}/?bl=${b64url(JSON.stringify(data))}#banned`;
  box.innerHTML = `<div class="share-row"><input id="ban-share-url" readonly value="${esc(url)}">
      <button class="btn" id="ban-share-copy">Copy link</button></div>
    <p class="muted">Anyone with this link sees your ${active.length} banned player${active.length > 1 ? 's' : ''} and your reasons (read-only). It's a snapshot: share a new link after you change your list.</p>`;
  $('#ban-share-url').onclick = e => e.target.select();
  $('#ban-share-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(url); $('#ban-share-copy').textContent = 'Copied ✓'; }
    catch { $('#ban-share-url').select(); $('#ban-share-copy').textContent = 'Press Ctrl+C'; }
  };
}

function showSharedBanned() {
  const raw = new URLSearchParams(location.search).get('bl');
  if (!raw) return false;
  let data;
  try { data = JSON.parse(unb64url(raw)); if (!Array.isArray(data.l)) throw 0; } catch { return false; }
  const list = data.l.slice(0, 40).map(x => ({ name: String(x.n || '').slice(0, 60), playerId: /^\d+$/.test(x.p) ? x.p : null, team: String(x.t || '').slice(0, 4),
    teamId: /^\d+$/.test(x.ti) ? x.ti : '', reason: String(x.r || '').slice(0, 300), by: String(x.b || '').slice(0, 40), bannedAt: x.d }));
  const box = $('#ban-shared');
  box.classList.remove('hidden');
  const when = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
  box.innerHTML = `<div class="shared-head"><h3>📬 ${esc(String(data.by || 'A friend').slice(0, 40))}'s banned list <span class="muted">· ${list.length} player${list.length === 1 ? '' : 's'} · read-only</span></h3>
      <button class="btn ghost" id="ban-shared-close">Close</button></div>
    <div class="ban-grid">${list.map((b, i) => `<div class="ban-card shared">
      <div class="ban-top">${b.playerId ? `<img src="${headshot(b.playerId)}" alt="" onerror="this.style.visibility='hidden'">` : '<div class="ban-noimg">?</div>'}
        <div class="ban-who"><div class="ban-name">${esc(b.name)}</div><div class="muted">${esc(b.team)}</div></div><div class="ban-stamp">BANNED</div></div>
      <blockquote class="ban-reason-text">“${esc(b.reason)}”</blockquote>
      <div class="muted ban-meta">Banned ${esc(when(b.bannedAt))} by <b>${esc(b.by || 'Anonymous')}</b></div>
      <div class="ban-actions">${Ban.active(b.playerId, b.name) ? '<span class="muted">Already on your list</span>'
        : `<button class="btn ghost" data-adopt="${i}">🚫 Add to my list</button>`}</div></div>`).join('')}</div>`;
  $('#ban-shared-close').onclick = () => { box.classList.add('hidden'); history.replaceState(null, '', location.pathname + '#banned'); };
  $$('#ban-shared [data-adopt]').forEach(btn => btn.onclick = () => {
    const b = list[+btn.dataset.adopt];
    const all = Ban.all();
    all.unshift({ id: crypto.randomUUID(), playerId: b.playerId, name: b.name, team: b.team, teamId: b.teamId,
      by: localStorage.getItem('courtside-edge.banned-by') || 'Anonymous', reason: `${b.reason} (from ${data.by || 'a friend'}'s list)`.slice(0, 300),
      bannedAt: new Date().toISOString(), redeemedAt: null });
    Ban.save(all);
    btn.outerHTML = '<span class="muted">Added ✓</span>';
    renderBanned(); refreshBanMarks();
  });
  return true;
}

// ---------------------------------------------------------------- PLAYER VS TEAM tab (Kobe + Bird)
// How every player on both current rosters has done against tonight's opponent, this season and past seasons,
// from each player's own ESPN game logs (so games with a former team count too).
const PVT_STATS = ['PTS', 'REB', 'AST', '3PM', 'PRA', 'STL', 'BLK', 'MIN'];
const PVT_TREND = [['PTS', 'points'], ['REB', 'rebounds'], ['AST', 'assists'], ['3PM', 'threes'], ['MIN', 'minutes']];
const seasonEnd = () => { const n = new Date(); return n.getMonth() >= 8 ? n.getFullYear() + 1 : n.getFullYear(); };   // ESPN names a season by its end year
const seasonKey = g => String(g.season || '').slice(0, 7);   // "2025-26"
const pastLogs = {};

async function loadSeasonLog(pid, yr) {
  if (yr === seasonEnd()) return loadGamelog(pid);
  const k = `${pid}:${yr}`;
  if (!pastLogs[k]) pastLogs[k] = getJSON(`${ESPN_WEB}/common/v3/sports/basketball/nba/athletes/${pid}/gamelog?season=${yr}`)
    .then(parseGamelog).catch(() => []);   // rookies / players who didn't play that season
  return pastLogs[k];
}

// All of a player's games in the chosen seasons, newest first.
async function playerWindow(pid, nSeasons) {
  const yrs = Array.from({ length: nSeasons }, (_, i) => seasonEnd() - i);
  const logs = await Promise.all(yrs.map(y => loadSeasonLog(pid, y).catch(() => [])));
  const seen = new Set();
  // Finished games only (a game in progress has no W/L yet and partial stats).
  return logs.flat().filter(g => g.min > 0 && /^[WL]$/.test(g.result || '') && !seen.has(g.id) && seen.add(g.id))
    .sort((a, b) => b.date - a.date);
}

// vs = games against the opponent. "Usual" = his average in the same season as each of those games, so a
// player whose role grew isn't judged on old numbers.
function pvtProfile(games, oppId) {
  const vs = games.filter(g => g.oppId === oppId);
  const bySeason = {};
  games.forEach(g => (bySeason[seasonKey(g)] ||= []).push(g));
  const usual = f => vs.length ? avg(vs, g => avg(bySeason[seasonKey(g)], f)) : NaN;
  const pctOf = (list, m, a) => { const A = list.reduce((s, g) => s + a(g), 0); return A ? list.reduce((s, g) => s + m(g), 0) / A * 100 : NaN; };
  const fgVs = pctOf(vs, g => g.fgm, g => g.fga);
  const fgUsual = vs.length ? avg(vs, g => pctOf(bySeason[seasonKey(g)], x => x.fgm, x => x.fga)) : NaN;
  return { vs, usual, fgVs, fgUsual, total: games.length };
}

const pvtDiff = (v, u) => (Number.isFinite(v) && Number.isFinite(u) && u > 0 ? (v - u) / u * 100 : NaN);

// Plain-English tendencies for one player against this opponent.
function pvtTendencies(pr, oppAbbr) {
  const out = [], n = pr.vs.length;
  if (!n) return out;
  for (const [k, word] of PVT_TREND) {
    const f = STAT_DEFS[k], v = avg(pr.vs, f), u = pr.usual(f), d = pvtDiff(v, u);
    const minGap = { PTS: 2, REB: 1, AST: 1, '3PM': 0.5, MIN: 2.5 }[k];
    if (!Number.isFinite(d) || Math.abs(d) < 12 || Math.abs(v - u) < minGap) continue;
    out.push(`${d > 0 ? 'More' : 'Fewer'} ${word} vs ${oppAbbr}: <b>${fmt1(v)}</b> vs his usual ${fmt1(u)} (${d > 0 ? '+' : ''}${d.toFixed(0)}%)`);
  }
  if (Number.isFinite(pr.fgVs) && Number.isFinite(pr.fgUsual) && Math.abs(pr.fgVs - pr.fgUsual) >= 5)
    out.push(`Shoots ${pr.fgVs > pr.fgUsual ? 'better' : 'worse'} vs ${oppAbbr}: <b>${pr.fgVs.toFixed(1)}%</b> FG vs ${pr.fgUsual.toFixed(1)}% usually`);
  const f = STAT_DEFS[S.pvt.stat];
  const home = pr.vs.filter(g => g.atVs === 'vs'), away = pr.vs.filter(g => g.atVs === '@');
  if (home.length && away.length) {
    const h = avg(home, f), a = avg(away, f);
    if (Math.abs(h - a) >= Math.max(1, 0.15 * Math.max(h, a)))
      out.push(`${S.pvt.stat} at home vs ${oppAbbr}: <b>${fmt1(h)}</b> (${home.length} g) · away: <b>${fmt1(a)}</b> (${away.length} g)`);
  }
  const wins = pr.vs.filter(g => g.result === 'W').length;
  out.push(`His team went ${wins}-${n - wins} in these games`);
  if (n < 3) out.push(`Only ${n} game${n > 1 ? 's' : ''}: a small sample, so weigh it lightly`);
  return out;
}

async function runPvt() {
  const { a, b } = S.pvt;
  const view = $('#pvt-view');
  if (!a || !b || a === b) { view.innerHTML = '<p class="empty">Pick two different teams, or tap one of today\'s games.</p>'; return; }
  const run = (S.pvt.run = (S.pvt.run || 0) + 1);
  const A = S.teamById[a], B = S.teamById[b];
  view.innerHTML = loading(`Loading both rosters…`);
  try {
    const [ra, rb] = await Promise.all([loadRoster(a), loadRoster(b)]);
    const all = [...ra.players.map(p => [p, b]), ...rb.players.map(p => [p, a])];
    let done = 0;
    const prog = () => { if (run === S.pvt.run) view.innerHTML = loading(`Reading ${all.length} players' game logs (${S.pvt.seasons} season${S.pvt.seasons > 1 ? 's' : ''}): ${done} of ${all.length}…`); };
    prog();
    const data = {};
    await pool(all, 6, async ([p, opp]) => {
      data[p.id] = pvtProfile(await playerWindow(p.id, S.pvt.seasons), opp);
      done++; prog();
    });
    if (run !== S.pvt.run) return;
    S.pvt.data = { a, b, ra, rb, data };
    officeNote('pvt', { a: A.abbr, b: B.abbr, seasons: S.pvt.seasons });
    renderPvt();
  } catch (e) { if (run === S.pvt.run) view.innerHTML = errBox(e); }
}

function renderPvt() {
  const D = S.pvt.data;
  if (!D) return;
  const { a, b, ra, rb, data } = D;
  const A = S.teamById[a], B = S.teamById[b];
  const k = S.pvt.stat, f = STAT_DEFS[k];
  const yrs = S.pvt.seasons, first = seasonEnd() - yrs;
  const span = yrs === 1 ? 'this season' : `${first}-${String(first + 1).slice(2)} to now`;

  const rows = (roster, opp) => roster.players.map(p => ({ p, pr: data[p.id] })).filter(x => x.pr);
  const standouts = [...rows(ra, B).map(x => ({ ...x, opp: B, team: A })), ...rows(rb, A).map(x => ({ ...x, opp: A, team: B }))]
    .filter(x => x.pr.vs.length >= 3)
    .map(x => { const v = avg(x.pr.vs, f), u = x.pr.usual(f); return { ...x, v, u, d: pvtDiff(v, u) }; })
    .filter(x => Number.isFinite(x.d) && Math.abs(x.d) >= 12 && Math.abs(x.v - x.u) >= ({ PTS: 2, PRA: 3, MIN: 2.5 }[k] ?? 0.6))
    .sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).slice(0, 8);

  const card = x => `<button class="pvt-card ${x.d > 0 ? 'up' : 'down'}" data-pvt-open="${x.p.id}">
      <img src="${x.p.headshot}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
      <div><b>${esc(x.p.name)}</b> <span class="muted">${esc(x.team.abbr)} · ${esc(x.p.pos || '')}</span>
        <div class="pvt-big">${fmt1(x.v)} ${esc(k)} <span class="muted">vs ${esc(x.opp.abbr)}</span></div>
        <div class="muted">usually ${fmt1(x.u)} · <span class="${x.d > 0 ? 'good' : 'bad'}">${x.d > 0 ? '+' : ''}${x.d.toFixed(0)}%</span> · ${x.pr.vs.length} games</div></div></button>`;

  const table = (team, roster, opp) => {
    const list = rows(roster, opp);
    const played = list.filter(x => x.pr.vs.length).map(x => ({ ...x, v: avg(x.pr.vs, f), u: x.pr.usual(f) }))
      .sort((x, y) => y.v - x.v);
    const never = list.filter(x => !x.pr.vs.length);
    const body = played.map(({ p, pr, v, u }) => {
      const d = pvtDiff(v, u), open = S.pvt.open === p.id;
      const cls = !Number.isFinite(d) ? '' : d >= 12 ? 'good' : d <= -12 ? 'bad' : '';
      const other = pr.vs.filter(g => g.team && g.team !== team.abbr);
      const otherTxt = other.length ? `<div class="muted pvt-with">${other.length} with ${[...new Set(other.map(g => g.team))].map(esc).join(', ')}</div>` : '';
      const chips = pr.vs.slice(0, 8).map(g => `<span class="pvt-g" title="${esc(fmtDate(g.date))} ${esc(g.atVs)} ${esc(opp.abbr)}">${f(g)}</span>`).join('');
      const detail = open ? `<tr class="pvt-detail"><td colspan="7">
          <ul class="pvt-tend">${pvtTendencies(pr, opp.abbr).map(t => `<li>${t}</li>`).join('')}</ul>
          <div class="table-wrap"><table class="pvt-games"><thead><tr><th class="l">Date</th><th class="l">Game</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>3PM</th><th>FG</th><th>3PT</th><th>STL</th><th>BLK</th><th>TO</th></tr></thead><tbody>
          ${pr.vs.map(g => `<tr><td class="l">${esc(g.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }))}
              <span class="muted">${esc(seasonKey(g))}${/post/i.test(g.season) ? ' playoffs' : ''}</span></td>
            <td class="l">${g.team && g.team !== team.abbr ? `<span class="muted">(${esc(g.team)})</span> ` : ''}${esc(g.atVs)} ${esc(opp.abbr)}
              <span class="${g.result === 'W' ? 'good' : 'bad'}">${esc(g.result || '')}</span> <span class="muted">${esc(g.score || '')}</span></td>
            <td>${g.min}</td><td><b>${g.pts}</b></td><td>${g.reb}</td><td>${g.ast}</td><td>${g.tpm}</td>
            <td>${g.fgm}-${g.fga}</td><td>${g.tpm}-${g.tpa}</td><td>${g.stl}</td><td>${g.blk}</td><td>${g.to}</td></tr>`).join('')}
          </tbody></table></div>
          <button class="btn ghost sm" data-pvt-player="${p.id}" data-team="${team.id}">Open his Player Form →</button></td></tr>` : '';
      return `<tr class="pvt-row ${open ? 'open' : ''}" data-pvt-open="${p.id}">
          <td class="l">${starterMark(p)}${esc(p.name)} ${banMark(p.id, p.name)} <span class="muted">${esc(p.pos || '')}</span> ${injBadge(p.injury)}${otherTxt}</td>
          <td>${pr.vs.length}</td><td><b>${fmt1(v)}</b></td><td>${fmt1(u)}</td>
          <td class="${cls}">${Number.isFinite(d) ? `${d > 0 ? '+' : ''}${d.toFixed(0)}%` : '–'}</td>
          <td class="pvt-chips">${chips}</td><td class="pvt-arrow">${open ? '▲' : '▼'}</td></tr>${detail}`;
    }).join('');
    return `<h3 class="section-title"><img class="pvt-logo" src="${team.logo}" alt=""> ${esc(team.name)} players vs the ${esc(opp.name)}</h3>
      ${played.length ? `<div class="table-wrap"><table class="pvt-table"><thead><tr><th class="l">Player</th><th>Games</th><th>${esc(k)} vs ${esc(opp.abbr)}</th>
        <th>Usual</th><th>Diff</th><th class="l">Each game (newest first)</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`
        : `<p class="empty">No ${esc(team.abbr)} player has faced ${esc(opp.abbr)} in these seasons.</p>`}
      ${never.length ? `<p class="muted">No games vs ${esc(opp.abbr)} ${esc(span)}: ${never.map(x => esc(x.p.name)).join(', ')}</p>` : ''}`;
  };

  $('#pvt-view').innerHTML = `
    <div class="controls"><div class="chips" id="pvt-stat">${PVT_STATS.map(s => `<button class="chip ${s === k ? 'on' : ''}" data-k="${s}">${s}</button>`).join('')}</div></div>
    <h3 class="section-title">What stands out · ${esc(k)}, ${esc(span)}</h3>
    ${standouts.length ? `<div class="pvt-cards">${standouts.map(card).join('')}</div>`
      : '<p class="muted">Nobody with 3+ games is far from his usual numbers in this stat. Try another stat or more seasons.</p>'}
    ${table(A, ra, B)}${table(B, rb, A)}
    <p class="muted">Games from each player's ESPN game log, ${esc(span)}, regular season and playoffs, including games with a former team (shown in brackets).
      "Usual" is his average in the same seasons as those games, so a bigger role this year doesn't skew it. Green / red = 12%+ above / below usual.
      Tap a player for every game and his tendencies. Past results don't guarantee future performance.</p>`;
  $$('#pvt-stat .chip').forEach(c => c.onclick = () => { S.pvt.stat = c.dataset.k; renderPvt(); });
  $$('#pvt-view [data-pvt-open]').forEach(r => r.onclick = () => {
    const id = r.dataset.pvtOpen;
    S.pvt.open = S.pvt.open === id ? null : id;
    renderPvt();
    if (S.pvt.open) $(`#pvt-view tr[data-pvt-open="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  });
  $$('#pvt-view [data-pvt-player]').forEach(x => x.onclick = ev => { ev.stopPropagation(); openPlayer(x.dataset.team, x.dataset.pvtPlayer); });
}

async function renderPvtGames() {
  const box = $('#pvt-games');
  if (!S.games) { try { S.games = (await getJSON(`${ESPN}/scoreboard`)).events || []; } catch { S.games = []; } }
  const games = S.games || [];
  box.innerHTML = games.length ? `<span class="muted">Today:</span> ${games.map(ev => {
    const c = ev.competitions[0], aw = c.competitors.find(x => x.homeAway === 'away'), hm = c.competitors.find(x => x.homeAway === 'home');
    const on = S.pvt.a === String(aw.team.id) && S.pvt.b === String(hm.team.id);
    return `<button class="chip ${on ? 'on' : ''}" data-a="${aw.team.id}" data-b="${hm.team.id}">${esc(aw.team.abbreviation)} @ ${esc(hm.team.abbreviation)}</button>`;
  }).join('')}` : '<span class="muted">No games today. Pick any two teams.</span>';
  $$('#pvt-games .chip').forEach(c => c.onclick = () => pvtPick(c.dataset.a, c.dataset.b));
}

function pvtPick(a, b) {
  S.pvt.a = String(a); S.pvt.b = String(b); S.pvt.open = null;
  $('#pvt-a').value = a; $('#pvt-b').value = b;
  showTab('pvt');   // also redraws today's game chips
  runPvt();
}

function initPvtTab() {
  S.pvt = { a: '', b: '', seasons: 2, stat: 'PTS', open: null };
  $('#pvt-a').innerHTML = `<option value="">Select a team</option>${teamOptions()}`;
  $('#pvt-b').innerHTML = `<option value="">Select a team</option>${teamOptions()}`;
  $('#pvt-go').onclick = () => pvtPick($('#pvt-a').value, $('#pvt-b').value);
  $$('#pvt-seasons button').forEach(btn => btn.onclick = () => {
    S.pvt.seasons = +btn.dataset.n;
    $$('#pvt-seasons button').forEach(x => x.classList.toggle('on', x === btn));
    if (S.pvt.a && S.pvt.b) runPvt();
  });
}

// ---------------------------------------------------------------- ISLAND LUCK ODDS (Kambi feed)
// Island Luck's sportsbook runs on Kambi; this is Island Luck's own public odds feed (operator "islandluck", Bahamas market),
// so prices match their site at the moment they're read. Unofficial: it can change, and odds move. Cached 2 min by the proxy.
const IL_BASE = 'https://eu.offering-api.kambicdn.com/offering/v2018/islandluck';
const IL_Q = 'lang=en_US&market=BS&client_id=200&channel_id=1';
const IL_LADDER = [[/^(\d+)\+ Points Scored By The Player - Including/i, 'PTS'], [/^(\d+)\+ Rebounds By The Player - Including/i, 'REB'],
  [/^(\d+)\+ Assists By The Player - Including/i, 'AST'], [/^(\d+)\+ Three-Point Field Goals Made By The Player - Including/i, '3PM'],
  [/^(\d+)\+ Points, Rebounds & Assists By The Player - Including/i, 'PRA']];
const IL_OVER = [[/^Points scored by the player - Including/i, 'PTS'], [/^Rebounds by the player - Including/i, 'REB'],
  [/^Assists by the player - Including/i, 'AST'], [/^3-point field goals made by the player - Including/i, '3PM'],
  [/^Points, rebounds & assists by the player - Including/i, 'PRA']];
const IL_MARGIN = 1.045;   // rough bookmaker margin on one-sided ladder prices, removed to estimate the book's real view
const ilTeam = name => { const nick = String(name || '').replace(/^\S+\s+/, '').toLowerCase(); return S.teams.find(t => t.name.toLowerCase().endsWith(' ' + nick)); };

// For the given ESPN games: { at, games: { espnEventId: { ilId, players: { normName: { PTS: { 19.5: {dec, us} } } } } } }
async function loadIslandLuck(espnGames) {
  const list = await getJSON(`${IL_BASE}/listView/basketball/nba/all/all/matches.json?${IL_Q}&useCombined=true`);
  const out = { at: new Date(), games: {} };
  const want = espnGames.map(ev => {
    const c = ev.competitions[0];
    return { ev, home: String(c.competitors.find(x => x.homeAway === 'home').team.id), away: String(c.competitors.find(x => x.homeAway === 'away').team.id) };
  });
  const matches = [];
  for (const e of list.events || []) {
    const h = ilTeam(e.event.homeName)?.id, a = ilTeam(e.event.awayName)?.id;
    const w = want.find(x => (x.home === h && x.away === a) || (x.home === a && x.away === h));
    if (w) matches.push({ w, id: e.event.id });
  }
  await pool(matches, 4, async ({ w, id }) => {
    const d = await getJSON(`${IL_BASE}/betoffer/event/${id}.json?${IL_Q}&includeParticipants=true`);
    const players = {};
    const put = (name, stat, line, o) => {
      if (o.status !== 'OPEN' || !o.odds) return;
      const slot = ((players[normName(name)] ||= {})[stat] ||= {});
      slot[line] ||= { dec: o.odds / 1000, us: Number(o.oddsAmerican) > 0 ? `+${o.oddsAmerican}` : String(o.oddsAmerican) };
    };
    for (const b of d.betOffers || []) {
      const label = b.criterion?.label || '';
      const lad = IL_LADDER.find(([re]) => re.test(label));
      if (lad) { const n = +label.match(lad[0])[1]; for (const o of b.outcomes || []) if (o.type === 'OT_YES' && o.participant) put(o.participant, lad[1], n - 0.5, o); continue; }
      const ou = IL_OVER.find(([re]) => re.test(label));
      if (ou) for (const o of b.outcomes || []) if (o.type === 'OT_OVER' && o.participant && o.line) put(o.participant, ou[1], o.line / 1000, o);
    }
    out.games[w.ev.id] = { ilId: id, players };
  });
  return out;
}

// ---------------------------------------------------------------- PARLAY BUILDER tab (Jordan + Kobe)
// Builds parlays from tonight's slate at the rating the user picks. A leg's rating (0-97) is its estimated chance of hitting,
// from his last 5, last 10 and season hit rates at that line (with the opponent's points allowed folded in for PTS / PRA).
// For each player and stat it takes the HIGHEST line that still meets the rating: high rating = safe lines and short odds,
// low rating = big lines, long odds, slim chance.
const PB_CATS = { PTS: ['PTS'], REB: ['REB'], AST: ['AST'], PRA: ['PRA'], PR: ['PR'], PA: ['PA'], RA: ['RA'], MIX: ['PTS', 'REB', 'AST', 'PRA', '3PM'] };
const PB_STATS = ['PTS', 'REB', 'AST', 'PRA', 'PR', 'PA', 'RA', '3PM'];   // every stat the builder rates
const PB_CAT_NAMES = { PTS: 'Points', REB: 'Rebounds', AST: 'Assists', PRA: 'PRA', PR: 'Pts + Reb', PA: 'Pts + Ast', RA: 'Reb + Ast', MIX: 'Mix', LOTTO: 'Lotto ticket' };
const PB_MIN_LINE = { PTS: 9.5, REB: 2.5, AST: 1.5, PRA: 14.5, PR: 12.5, PA: 11.5, RA: 4.5, '3PM': 0.5 };   // nothing smaller than this is a real prop
// What each stat is made of, so one player never carries two legs that count the same thing (PRA with his PTS, PR with PA...).
const PB_PARTS = { PTS: ['p'], REB: ['r'], AST: ['a'], PRA: ['p', 'r', 'a'], PR: ['p', 'r'], PA: ['p', 'a'], RA: ['r', 'a'], '3PM': ['t'] };
const IL_HAS = new Set(['PTS', 'REB', 'AST', '3PM', 'PRA']);   // player markets Island Luck prices; the rest use our own odds
const pbStatName = s => ({ PR: 'Pts + Reb', PA: 'Pts + Ast', RA: 'Reb + Ast' }[s] || s);
const PB_MIN_SHARE = 0.45;   // books rarely offer alt lines below ~45% of a player's average
const PB_MIN_SHARE_LIGHT = 0.35;
const PB_N_PARLAYS = 5;
const PB_MAX_LEGS = 16;
const american = dec => dec >= 2 ? `+${Math.round((dec - 1) * 100)}` : `${Math.round(-100 / (dec - 1))}`;
const pbLabel = r => r >= 85 ? 'Safest: high chance, short odds' : r >= 70 ? 'Solid: good chance, fair odds'
  : r >= 55 ? 'Coin-flip-ish: bigger payouts' : r >= 40 ? 'Risky: long odds' : 'Longshot: huge odds, slim chance';
const pbClass = r => r >= 85 ? 'r-hi' : r >= 70 ? 'r-mid' : r >= 55 ? 'r-lo' : 'r-long';

// ---- Shared ticket pieces (redesign): face with initials fallback, rating ring, last-10 chart, verdict.
const initials = n => String(n || '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const avatar = (pid, name) => `<span class="av"><b>${esc(initials(name))}</b>${pid ? `<img src="${headshot(pid)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;
function ring(r) {
  const c = 2 * Math.PI * 18, known = Number.isFinite(r), v = known ? (Math.max(0, Math.min(100, r)) / 100) * c : 0;
  return `<svg class="ring ${known ? pbClass(r) : 'r-none'}" width="46" height="46" viewBox="0 0 44 44" role="img" aria-label="${known ? `Rating ${r}` : 'Not rated'}">
    <circle class="ring-track" cx="22" cy="22" r="18"/><circle class="ring-arc" cx="22" cy="22" r="18" style="--c:${c.toFixed(1)};--v:${v.toFixed(1)}" transform="rotate(-90 22 22)"/>
    <text x="22" y="27" text-anchor="middle">${known ? r : '?'}</text></svg>`;
}
// Last 10 games, oldest to newest; bars green when the leg would have hit, with the line drawn across.
function spark(games, f, line, side = 'over') {
  const gs = games.slice(0, 10).reverse();
  if (!gs.length) return '';
  const vals = gs.map(f), top = Math.max(line * 1.35, ...vals, 1), H = 28;
  const hits = vals.filter(v => side === 'over' ? v > line : v < line).length;
  return `<div class="spark" title="Last ${gs.length} games, oldest to newest: ${vals.join(', ')}. Line ${line}." role="img" aria-label="Hit ${hits} of the last ${gs.length}">
    <span class="spark-line" style="bottom:${(line / top * H).toFixed(1)}px"></span>
    ${vals.map((v, i) => `<i class="${(side === 'over' ? v > line : v < line) ? 'hit' : 'miss'}" style="height:${Math.max(2, Math.round(v / top * H))}px;animation-delay:${i * 30}ms"></i>`).join('')}</div>
    <div class="spark-cap">Last ${gs.length}: hit ${hits}, oldest → newest</div>`;
}
const parlayVerdict = c => c >= 0.35 ? ['good', 'Solid'] : c >= 0.15 ? ['mid', 'Reasonable'] : c >= 0.05 ? ['warn', 'Longshot'] : ['bad', 'Lottery ticket'];
const chancePct = c => c >= 0.1 ? (c * 100).toFixed(0) + '%' : c >= 0.001 ? (c * 100).toFixed(1) + '%' : 'under 0.1%';
// Share a ticket as text (phone share sheet, or copy where sharing isn't available).
async function shareTicket(btn, text) {
  try {
    if (navigator.share) { await navigator.share({ title: 'Courtside Edge parlay', text }); return; }
    await navigator.clipboard.writeText(text);
    btn.textContent = 'Copied ✓';
  } catch { }
}

function pbRate(games, f, line, factor) {
  const hits = games.filter(g => f(g) * factor > line).length;
  return { hits, n: games.length, p: (hits + 0.5) / (games.length + 1) };   // never 0% or 100% on a small sample
}

// Every line we could offer for one player + stat, with its rating.
// ilLines (Island Luck mode): { 19.5: { dec, us } } — then only those real lines are rated, and the rating blends
// our stats-based chance 50/50 with the chance Island Luck's price implies (its margin roughly removed).
function pbLines(pl, stat, games, factor, ilLines) {
  const f = STAT_DEFS[stat];
  const season = games, l10 = games.slice(0, 10), l5 = games.slice(0, 5);
  const top = Math.max(...l10.map(f), ...season.map(f)) * factor;
  const seasonAvg = avg(season, f), l5min = avg(l5, g => g.min), smin = avg(season, g => g.min);
  const out = [];
  let lines;
  if (ilLines) lines = Object.keys(ilLines).map(Number).sort((a, b) => a - b);
  else {
    // Light days (1-3 games) allow somewhat lower alt lines so one game can still fill a big parlay at a high rating.
    const start = Math.max(PB_MIN_LINE[stat], Math.floor(seasonAvg * (S.pb.light ? PB_MIN_SHARE_LIGHT : PB_MIN_SHARE)) + 0.5);
    lines = [];
    for (let line = start; line < top; line += 1) lines.push(line);
  }
  for (const line of lines) {
    // Shown hit counts are his real games; the rating uses the same games adjusted for tonight's opponent.
    const r5 = pbRate(l5, f, line, 1), r10 = pbRate(l10, f, line, 1), rs = pbRate(season, f, line, 1);
    // Each step is recorded (with the running chance after it) for the "What moved the rating" breakdown.
    const base = 0.25 * r5.p + 0.35 * r10.p + 0.4 * rs.p;
    const steps = [{ k: 'hit', after: base }];
    let p = 0.25 * pbRate(l5, f, line, factor).p + 0.35 * pbRate(l10, f, line, factor).p + 0.4 * pbRate(season, f, line, factor).p;
    if (factor !== 1) steps.push({ k: 'opp', after: p, factor });
    if (l5min < 0.85 * smin) { p -= 0.05; steps.push({ k: 'min', after: p, l5min, smin }); }   // minutes dropping lately
    if (pl.risk) { p *= 0.88; steps.push({ k: 'inj', after: p }); }                           // listed day-to-day / questionable
    const pModel = Math.max(0.01, Math.min(0.97, p));
    if (pModel !== p) steps.push({ k: 'cap', after: pModel });
    let il = null;
    if (ilLines) {
      const o = ilLines[line], implied = 1 / o.dec, fair = Math.min(0.99, implied / IL_MARGIN);
      p = 0.5 * pModel + 0.5 * fair;
      il = { ...o, implied, fair, edge: pModel - implied };
      steps.push({ k: 'il', after: p, fair, us: o.us });
    }
    const rating = Math.max(1, Math.min(97, Math.round(p * 100)));
    out.push({ line, rating, p: rating / 100, pModel, il, r5, r10, rs, seasonAvg, l5avg: avg(l5, f), steps });
  }
  return out;
}

async function pbLoad() {
  const view = $('#pb-view');
  if (!S.pb.slate) await renderPbGames();
  const games = (S.pb.slate || []).filter(ev => S.pb.games.has(String(ev.id)));
  if (!games.length) { view.innerHTML = '<p class="empty">Pick at least one game.</p>'; return; }
  const run = (S.pb.run = (S.pb.run || 0) + 1);
  if (S.pb.cat === 'ML') {   // moneylines: one summary per game, no game logs needed
    view.innerHTML = loading('Reading each matchup, injuries and Island Luck\'s moneylines…');
    try {
      const ml = await mlLoad({ sport: 'nba', events: games, getJSON, pool });
      if (run !== S.pb.run) return;
      S.pb.ml = ml; S.pb.mlKey = pbGamesKey();
      renderPb();
    } catch (e) { if (run === S.pb.run) view.innerHTML = errBox(e); }
    return;
  }
  view.innerHTML = loading('Loading rosters and team defenses…');
  try {
    const teams = games.flatMap(ev => {
      const c = ev.competitions[0], aw = c.competitors.find(x => x.homeAway === 'away'), hm = c.competitors.find(x => x.homeAway === 'home');
      return [{ id: String(aw.team.id), opp: String(hm.team.id), home: false, ev }, { id: String(hm.team.id), opp: String(aw.team.id), home: true, ev }];
    });
    const [league] = await Promise.all([loadLeague().catch(() => null), pool(teams, 4, t => loadRoster(t.id))]);
    // Each team's rotation: up to 9 healthy players, starters first (11, down to 15 min a game, on a light day of 1-3 games).
    const light = (S.pb.light = games.length <= 3);
    const players = teams.flatMap(t => (S.rosters[t.id]?.players || [])
      .filter(p => !/^(out|doubt)/i.test(p.injury || '')).slice(0, light ? 11 : 9)
      .map(p => ({ ...p, t, risk: /quest|day/i.test(p.injury || '') })));
    let done = 0;
    const prog = () => { if (run === S.pb.run) view.innerHTML = loading(`Reading ${players.length} players' game logs: ${done} of ${players.length}…`); };
    prog();
    // Island Luck's real odds for these games, read alongside the game logs (the builder still works without them).
    const ilP = loadIslandLuck(games).then(d => d, e => ({ error: e.message || String(e) }));
    await pool(players, 6, async p => { await loadGamelog(p.id); done++; prog(); });
    const il = await ilP;
    if (run !== S.pb.run) return;
    S.pb.il = il;
    const now = Date.now();
    const pool2 = [];
    for (const p of players) {
      const g = (S.gamelogs[p.id] || []).filter(x => x.min > 0 && /^[WL]$/.test(x.result || '') && /regular/i.test(x.season));
      if (g.length < 5 || now - g[0].date > 12 * 864e5 || avg(g.slice(0, 10), x => x.min) < (light ? 15 : 18)) continue;   // rotation players who are playing
      const o = league?.teams?.[p.t.opp], lg = league?.lg;
      const ratio = o?.paPg && lg?.paPg ? o.paPg / lg.paPg : 1;
      const factors = { PTS: 1 + (ratio - 1) * 0.5, PRA: 1 + (ratio - 1) * 0.35, PR: 1 + (ratio - 1) * 0.4, PA: 1 + (ratio - 1) * 0.4, RA: 1, REB: 1, AST: 1, '3PM': 1 };
      const lines = {};
      for (const st of PB_STATS) lines[st] = pbLines(p, st, g, factors[st]);
      pool2.push({ p, games: g, lines, ilLines: {}, factors, opp: S.teamById[p.t.opp], team: S.teamById[p.t.id], oppRank: o?.paPg ? Object.values(league.teams).filter(x => x.paPg > o.paPg).length + 1 : null, ev: p.t.ev });
    }
    S.pb.data = pool2;
    pbApplyIL();
    S.pb.nTeams = league ? Object.values(league.teams).filter(x => x.paPg).length : 30;
    officeNote('parlay', { players: pool2.length, games: games.length });
    renderPb();
  } catch (e) { if (run === S.pb.run) view.innerHTML = errBox(e); }
}

const pbUseIL = () => S.pb.ilOn && S.pb.il && !S.pb.il.error && Object.keys(S.pb.il.games || {}).length > 0;

// Island Luck lines + ratings for every player, from the latest odds read.
function pbApplyIL() {
  for (const x of S.pb.data || []) {
    const ilP = S.pb.il?.games?.[x.ev.id]?.players?.[normName(x.p.name)];
    x.ilId = S.pb.il?.games?.[x.ev.id]?.ilId;
    for (const st of PB_STATS) x.ilLines[st] = ilP?.[st] ? pbLines(x.p, st, x.games, x.factors[st], ilP[st]) : [];
  }
}

// Re-read only Island Luck's odds (a few seconds), keeping the players' stats.
async function pbRefreshIL() {
  const btn = $('#pb-il-refresh');
  if (btn) { btn.disabled = true; btn.textContent = 'Refreshing…'; }
  const ids = new Set((S.pb.data || []).map(x => String(x.ev.id)));
  const games = (S.pb.slate || []).filter(ev => ids.has(String(ev.id)));
  S.pb.il = await loadIslandLuck(games).then(d => d, e => ({ error: e.message || String(e) }));
  pbApplyIL();
  renderPb();
}

// Highest line per player + stat that meets the rating, then greedily fill parlays: one leg per player,
// at most 2 legs from the same game, no player in two parlays.
function pbBuild(cat, minRating, nLegs) {
  const legs = [];
  const useIL = pbUseIL();
  for (const x of S.pb.data || []) for (const st of PB_CATS[cat]) {
    // Stats Island Luck doesn't offer (Pts + Reb, Pts + Ast) use our own lines and odds even in Island Luck mode.
    const ilStat = useIL && IL_HAS.has(st);
    const ok = (ilStat ? x.ilLines : x.lines)[st].filter(l => l.rating >= minRating);
    if (!ok.length) continue;
    // Island Luck mode: among real lines meeting the rating, take the one with the best edge vs the book's price
    // (ties: the higher line). Otherwise: the highest line still at or above the rating.
    const best = ilStat ? ok.reduce((b, l) => (l.il.edge > b.il.edge + 0.02 || (Math.abs(l.il.edge - b.il.edge) <= 0.02 && l.line > b.line) ? l : b))
      : ok[ok.length - 1];
    // Prefer legs close to the chosen rating (not far safer than asked), lines high vs his average (better payout),
    // and with Island Luck odds, legs our stats like more than the book does.
    legs.push({ ...best, x, stat: st, value: 15 * Math.min(1.6, best.line / Math.max(1, best.seasonAvg)) - 0.6 * (best.rating - minRating)
      + (best.il ? 60 * best.il.edge : 0) });
  }
  legs.sort((a, b) => b.value - a.value);
  // Spread legs across games; with few games picked (e.g. a one-game night) allow same-game parlays.
  const nGames = new Set((S.pb.data || []).map(x => x.ev.id)).size || 1;
  const perGameCap = Math.max(2, Math.ceil(nLegs / nGames));
  // A player can carry more than one leg in different stats (books allow it in same-game parlays),
  // but never PRA together with his own PTS / REB / AST, which PRA already contains.
  const clash = (a, b) => a.x.p.id === b.x.p.id && PB_PARTS[a.stat].some(k => PB_PARTS[b.stat].includes(k));
  const key = l => `${l.x.p.id}:${l.stat}`;
  const tryBuild = (list, n) => {
    const used = new Set(), out = [];
    for (let k = 0; k < PB_N_PARLAYS; k++) {
      const pick = [], perGame = {};
      // Pass 1: one leg per player. Pass 2 (only if still short): another stat for players already in.
      for (const pass of [1, 2]) for (const l of list) {
        if (pick.length === n) break;
        if (used.has(key(l)) || (perGame[l.x.ev.id] || 0) >= perGameCap) continue;
        if (pass === 1 ? pick.some(q => q.x.p.id === l.x.p.id) : pick.some(q => clash(q, l))) continue;
        pick.push(l); perGame[l.x.ev.id] = (perGame[l.x.ev.id] || 0) + 1;
      }
      if (pick.length < n) break;
      pick.forEach(l => used.add(key(l)));
      out.push({ legs: pick, chance: pick.reduce((s, l) => s * l.p, 1), dec: pick.reduce((s, l) => s * (1 / l.p), 1),
        ilDec: pick.every(l => l.il) ? pick.reduce((s, l) => s * l.il.dec, 1) : null });
    }
    return out;
  };
  // Mix can also go without PRA, so a player carries separate PTS / REB / AST / 3PM legs (more legs from one game).
  const noPra = legs.filter(l => l.stat !== 'PRA');
  const build = n => { const a = tryBuild(legs, n); return a.length || cat !== 'MIX' ? a : tryBuild(noPra, n); };
  // Not enough for the size asked: step down to the biggest parlay this rating allows instead of showing nothing.
  const asked = nLegs;
  let parlays = build(nLegs);
  while (!parlays.length && nLegs > 2) parlays = build(--nLegs);
  const maxLegs = parlays.length ? nLegs : 0;
  return { parlays, nCandidates: legs.length, maxLegs, shrunk: nLegs < asked ? nLegs : 0 };
}

// Lotto tickets: every rated line from every stat, best one per player + stat, then stacked to about 8x-25x (lotto.js).
function pbLotto() {
  const useIL = pbUseIL(), cands = [];
  for (const x of S.pb.data || []) for (const st of PB_STATS) {
    if (useIL && !IL_HAS.has(st)) continue;   // with Island Luck on, every lotto leg is one they actually offer, at their price
    const ilStat = useIL;
    let best = null;
    for (const l of (ilStat ? x.ilLines : x.lines)[st] || []) {
      if (l.rating < LOTTO.minRating || l.rating > LOTTO.maxRating) continue;
      const score = (l.il ? 100 * l.il.edge : 0) + 10 * Math.min(1.6, l.line / Math.max(1, l.seasonAvg)) - 0.4 * Math.abs(l.rating - 68);
      if (!best || score > best.score) best = { ...l, x, stat: st, score, key: `${x.p.id}:${st}`, player: x.p.id, game: x.ev.id };
    }
    if (best) cands.push(best);
  }
  return { parlays: lottoBuild(cands), nCandidates: cands.length, maxLegs: 0, shrunk: 0 };
}

// The case file behind one NBA leg: what moved its rating, and the facts for and against it.
function pbCase(l) {
  const x = l.x, f = STAT_DEFS[l.stat], g = x.games, line = l.line, nT = S.pb.nTeams || 30;
  const pct = v => `${Math.round(v * 100)}%`, rec = r => `${r.hits}/${r.n}`;
  const label = s => ({
    hit: `His hit rate over ${line}: last 5 ${rec(l.r5)}, last 10 ${rec(l.r10)}, season ${rec(l.rs)} <span class="muted">(weighted 25 / 35 / 40)</span>`,
    opp: `${esc(x.opp.abbr)}'s defense${x.oppRank ? `: allows the ${x.oppRank <= nT / 2 ? `${ord(x.oppRank)} most` : `${ord(nT + 1 - x.oppRank)} fewest`} points` : ''}`,
    min: `Minutes down lately: ${fmt1(s.l5min)} a game in the last 5 vs ${fmt1(s.smin)} on the season`,
    inj: `Listed ${esc(x.p.injury || 'day-to-day')}: might sit or play less`,
    cap: 'Capped: nothing is a lock',
    il: `Island Luck's price ${esc(s.us || '')} (${pct(s.fair)} once the book's margin is taken out) counts for half`,
  }[s.k]);
  const facts = commonFacts({ line, vals: g.map(f), avgS: l.seasonAvg, avg5: l.l5avg, home: x.p.t.home,
    homeVals: g.filter(q => q.atVs !== '@').map(f), awayVals: g.filter(q => q.atVs === '@').map(f),
    vsVals: g.filter(q => q.oppId === String(x.p.t.opp)).map(f), oppAbbr: esc(x.opp.abbr),
    restDays: g[0] ? (new Date(x.ev.date) - g[0].date) / 864e5 : null,
    restNote: d => d < 1.6 ? { tone: 'bad', text: 'second night of a back-to-back: tired legs and sometimes fewer minutes.' }
      : d >= 3.5 ? { tone: 'even', text: `${Math.floor(d)} days since his last game: well rested.` } : null,
    il: l.il, pModel: l.pModel });
  // Minutes and shots: volume drives everything.
  const m5 = avg(g.slice(0, 5), q => q.min), ms = avg(g, q => q.min);
  facts.splice(1, 0, { tone: m5 > ms * 1.05 ? 'good' : m5 < ms * 0.9 ? 'bad' : 'even',
    html: `<b>Minutes:</b> ${fmt1(m5)} a game over the last 5 vs ${fmt1(ms)} on the season${m5 > ms * 1.05 ? ': a bigger role lately.' : m5 < ms * 0.9 ? ': playing less lately.' : '.'}` });
  if (['PTS', 'PRA', 'PR', 'PA', '3PM'].includes(l.stat)) {
    const k = l.stat === '3PM' ? 'tpa' : 'fga', w = l.stat === '3PM' ? 'three-point attempts' : 'shots';
    const a5 = avg(g.slice(0, 5), q => q[k]), as = avg(g, q => q[k]);
    facts.splice(2, 0, { tone: a5 > as * 1.08 ? 'good' : a5 < as * 0.9 ? 'bad' : 'even', html: `<b>Shots:</b> ${fmt1(a5)} ${w} a game over the last 5 vs ${fmt1(as)} on the season.` });
  }
  // Teammates out: their minutes and shots have to go somewhere.
  const outs = (S.rosters[x.p.t.id]?.players || []).filter(q => q.id !== x.p.id && /^(out|doubt)/i.test(q.injury || ''));
  const keyOut = outs.filter(q => q.startedLast || q.depthStarter);
  if (outs.length) facts.push({ tone: keyOut.length ? 'good' : 'even',
    html: `<b>${esc(x.team.abbr)} missing:</b> ${outs.slice(0, 5).map(q => `${esc(q.name)}${q.startedLast || q.depthStarter ? ' <b>(starter)</b>' : ''}`).join(', ')}.`
      + (keyOut.length ? ' More minutes and shots to go around.' : '') });
  if (x.p.risk) facts.push({ tone: 'bad', html: `<b>His status:</b> listed ${esc(x.p.injury)}. Check he's playing before tip-off.` });
  return breakdownHTML(l.steps, label, l.rating) + factsHTML(facts);
}

const pbGamesKey = () => [...(S.pb.games || [])].sort().join();
function renderPb() {
  const view = $('#pb-view');
  if (S.pb.cat === 'ML') {
    if (!S.pb.ml || S.pb.mlKey !== pbGamesKey()) { pbLoad(); return; }
    const d = S.pb.days?.[S.pb.day];
    mlRender(view, S.pb.ml, { rating: S.pb.rating, legs: S.pb.legs, title: d?.label === 'Today' ? 'Tonight' : (d?.long || 'NBA'), sportName: 'NBA' },
      { esc, ring, american, chancePct, parlayVerdict, shareTicket });
    view.querySelector('[data-ml-refresh]')?.addEventListener('click', () => { S.pb.ml = null; pbLoad(); });
    return;
  }
  if (!S.pb.data) {
    if (view.querySelector('.ml-leg, .ml-all')) view.innerHTML = '<p class="empty">Tap Build parlays for player props with these games.</p>';
    return;
  }
  const { cat, rating, legs: nLegs } = S.pb;
  const lotto = cat === 'LOTTO';
  $('#tab-parlay').classList.toggle('pb-lotto', lotto);   // the rating and legs controls don't apply to lotto tickets
  const { parlays, nCandidates, maxLegs, shrunk } = lotto ? pbLotto() : pbBuild(cat, rating, nLegs);
  const dayName = S.pb.days?.[S.pb.day]?.label === 'Today' ? 'tonight' : `on ${S.pb.days?.[S.pb.day]?.long || 'that day'}`;
  S.pb.built = parlays;
  const legRow = l => {
    const x = l.x, f = STAT_DEFS[l.stat];
    const last5 = x.games.slice(0, 5).map(g => { const v = f(g); return `<span class="pb-g ${v > l.line ? 'hit' : 'miss'}">${v}</span>`; }).join('');
    const nT = S.pb.nTeams || 30;
    const oppNote = ['PTS', 'PRA', 'PR', 'PA'].includes(l.stat) && x.oppRank
      ? `· <span class="muted">${esc(x.opp.abbr)} allows the ${x.oppRank <= nT / 2 ? `${ord(x.oppRank)} most` : `${ord(nT + 1 - x.oppRank)} fewest`} points</span>` : '';
    return `<details class="tk-leg-d"><summary class="tk-leg">
      ${avatar(x.p.id, x.p.name)}
      <div class="tk-main"><div class="tk-name"><b>${esc(x.p.name)}</b> <span class="muted">${esc(x.team.abbr)} ${x.p.t.home ? 'vs' : '@'} ${esc(x.opp.abbr)} · ${esc(x.p.pos || '')}</span>
        ${x.p.risk ? injBadge(x.p.injury) : ''} ${banMark(x.p.id, x.p.name)}</div>
        ${l.il ? `<div class="pb-line"><b>${Math.ceil(l.line)}+</b> ${esc(l.stat)} <span class="muted">(over ${l.line})</span> ·
            <span class="pb-il">Island Luck <b>${esc(l.il.us)}</b></span></div>
          <div class="muted pb-why">Book's chance ${Math.round(l.il.implied * 100)}% · our stats ${Math.round(l.pModel * 100)}% ·
            <span class="${l.il.edge >= 0.03 ? 'pb-edge-good' : l.il.edge <= -0.05 ? 'pb-edge-bad' : ''}">edge ${l.il.edge >= 0 ? '+' : ''}${Math.round(l.il.edge * 100)}</span></div>`
        : `<div class="pb-line">Over <b>${l.line}</b> ${esc(pbStatName(l.stat))} <span class="muted">(${Math.ceil(l.line)}+)</span> · est. ${american(1 / l.p)}</div>`}
        <div class="muted pb-why">Last 5 ${l.r5.hits}/${l.r5.n} · last 10 ${l.r10.hits}/${l.r10.n} · season ${l.rs.hits}/${l.rs.n} · avg ${fmt1(l.seasonAvg)} (last 5: ${fmt1(l.l5avg)}) ${oppNote}</div>
        ${spark(x.games, f, l.line, 'over')}
        <div class="ml-tap">Why this leg? <span aria-hidden="true">▾</span></div></div>
      ${ring(l.rating)}</summary><div class="pb-case">${pbCase(l)}</div></details>`;
  };
  const dayTitle = dayName === 'tonight' ? 'Tonight' : (S.pb.days?.[S.pb.day]?.long || 'That day');
  const card = (pz, i) => {
    const lo = Math.min(...pz.legs.map(l => l.rating));
    const chanceTxt = chancePct(pz.chance), v = parlayVerdict(pz.chance), dec = pz.ilDec || pz.dec;
    const games = [...new Set(pz.legs.map(l => l.x.ev.id))];
    const ilLinks = pz.ilDec ? games.map(id => { const x = pz.legs.find(l => l.x.ev.id === id).x;
      return `<a href="https://www.islandluck.com/sports#event/${x.ilId}" target="_blank" rel="noopener">${esc(x.p.t.home ? `${x.opp.abbr} @ ${x.team.abbr}` : `${x.team.abbr} @ ${x.opp.abbr}`)}</a>`; }).join(' · ') : '';
    return `<div class="pb-card tk">
      <div class="tk-head"><div><div class="tk-kicker">Parlay ${i + 1} · ${pz.legs.length} legs · ${esc(PB_CAT_NAMES[cat])}</div>
        <div class="tk-title">${esc(dayTitle)}</div></div>
        <span class="ck-verdict ${v[0]}">${lotto ? `🎟️ ${oneIn(pz.chance)}` : `${v[1]} · ${chanceTxt}`}</span></div>
      ${pz.legs.map(legRow).join('')}
      <div class="tk-tear"></div>
      <div class="tk-stats">
        <div><span>${pz.ilDec ? 'Island Luck odds' : 'Fair odds'}</span><b>${american(dec)}</b></div>
        <div><span>$10 pays</span><b>$${(10 * dec).toFixed(2)}</b></div>
        <div><span>Weakest leg</span><b>${lo}</b></div></div>
      <div class="tk-notes muted">
        ${pz.ilDec ? `${games.length < pz.legs.length ? '<div>Same-game legs: Island Luck prices the combined slip itself, often a little lower than this.</div>' : ''}
          <div>Open on Island Luck: ${ilLinks}</div>` : '<div>Fair odds from the ratings, with no sportsbook margin: your book will pay less.</div>'}</div>
      <div class="tk-actions">${followBtn({ sport: 'nba', type: 'props', title: dayTitle, label: lotto ? `Lotto ticket · ${oneIn(pz.chance)}` : `${PB_CAT_NAMES[cat]} · rating ${rating}+`, setting: lotto ? 'lotto' : rating,
          chance: pz.chance, dec, src: pz.ilDec ? 'Island Luck odds' : 'Fair odds',
          legs: pz.legs.map(l => ({ kind: 'prop', pid: l.x.p.id, name: l.x.p.name, team: l.x.team.abbr, opp: l.x.opp.abbr, home: l.x.p.t.home, stat: l.stat, statName: pbStatName(l.stat),
            line: l.line, side: 'over', ev: String(l.x.ev.id), date: l.x.ev.date, rating: l.rating, dec: l.il?.dec || 1 / l.p, us: l.il?.us || '' })) })}
        <button class="btn ghost sm" data-pb-slip="${i}">Add to slip</button><button class="btn ghost sm" data-pb-share="${i}">Share</button></div></div>`;
  };
  // Island Luck status + on/off switch.
  const il = S.pb.il, useIL = pbUseIL();
  const nIL = il?.games ? Object.keys(il.games).length : 0, nSel = new Set(S.pb.data.map(x => x.ev.id)).size;
  const ilBar = `<div class="pb-ilbar">
      <button class="chip ${S.pb.ilOn ? 'on' : ''}" id="pb-il-toggle" ${!nIL ? 'disabled' : ''}>Island Luck odds: ${S.pb.ilOn && nIL ? 'On' : 'Off'}</button>
      <button class="chip" id="pb-il-refresh">↻ Refresh odds</button>
      <span class="muted">${il?.error ? `Couldn't read Island Luck's odds (${esc(il.error)}), so these use estimated lines and fair odds.`
        : !nIL ? 'Island Luck has no odds posted for these games yet, so these use estimated lines and fair odds.'
        : `${nIL} of ${nSel} game${nSel === 1 ? '' : 's'} found on Island Luck · odds read at ${il.at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}${useIL ? ' · every leg is a real Island Luck line' : ''}${useIL && nIL < nSel ? ' (games not on Island Luck are left out)' : ''}`}</span></div>`;
  const noIL = useIL && !lotto && !PB_CATS[cat].some(s => IL_HAS.has(s))
    ? `<div class="pb-warn">Island Luck doesn't offer ${esc(PB_CAT_NAMES[cat])} props right now, so these legs use estimated lines and fair odds from our stats.</div>` : '';
  view.innerHTML = ilBar + noIL + (parlays.length ? `
    ${shrunk ? `<div class="pb-warn">You asked for ${nLegs} legs, but only <b>${shrunk} legs</b> rated ${rating}+ fit in one parlay with these games, so these are ${shrunk}-leg parlays.
      For more legs: add games, pick another day, or lower the rating.</div>` : ''}
    ${lotto ? lottoNote(useIL) : `<p class="muted">${nCandidates} legs rated ${rating}+ ${dayName} from ${S.pb.data.length} rotation players. Showing ${parlays.length} parlay${parlays.length > 1 ? 's' : ''}, no leg used twice.</p>`}
    <div class="pb-cards">${parlays.map(card).join('')}</div>
    ${useIL ? `<p class="muted">With Island Luck odds on, every leg is a line Island Luck is offering right now, at its price. Rating = half our stats
      (his hit rate at that line over the last 5, last 10 and season, adjusted for the opponent, minutes and injury status) and half the chance
      Island Luck's price implies, with its margin roughly taken out. "Edge" = our stats' chance minus the book's: positive means the price looks generous.
      Odds move, so check them on the slip before you bet. Island Luck works out its own price for same-game parlays. Capped at 97: nothing is a lock.
      For research, not betting advice. Bet responsibly. 21+.</p>`
    : `<p class="muted">Rating = estimated chance the leg hits: his hit rate at that line over the last 5 (25%), last 10 (35%) and season (40%),
      adjusted for how many points the opponent allows (PTS, PRA, Pts + Reb, Pts + Ast), minus a little if his minutes are dropping or he's day-to-day.
      Capped at 97: nothing is a lock. Odds shown are <b>fair odds</b> from that chance, with no sportsbook margin, so your book will pay less. Check real prices
      in the Odds Calculator. Legs are treated as independent; legs from the same game often aren't, and books price same-game parlays differently. For research, not betting advice. Bet responsibly. 21+.</p>`}`
    : lotto ? `<p class="empty">Not enough solid legs ${dayName} to stack into a lotto ticket (${nCandidates} qualified). Add more games or pick another day${useIL ? ', or turn Island Luck odds off' : ''}.</p>`
    : `<p class="empty">Not enough legs rated ${rating}+ for a ${nLegs}-leg ${esc(PB_CAT_NAMES[cat])} parlay with these games${useIL ? ' at Island Luck\'s lines' : ''}.
        Only ${nCandidates} leg${nCandidates === 1 ? '' : 's'} qualified.
        Try a lower rating, fewer legs${cat === 'MIX' ? ' or more games' : ', more games, or Mix'}${useIL ? ', or turn Island Luck odds off for estimated lines' : ''}.</p>`);
  $('#pb-il-toggle')?.addEventListener('click', () => { S.pb.ilOn = !S.pb.ilOn; renderPb(); });
  $('#pb-il-refresh')?.addEventListener('click', pbRefreshIL);
  $$('#pb-view [data-pb-slip]').forEach(b => b.onclick = () => {
    S.pb.built[+b.dataset.pbSlip].legs.forEach(l => Slip.add({ playerId: l.x.p.id, name: l.x.p.name, team: l.x.team.abbr, stat: l.stat, line: l.line, side: 'over' }));
    b.textContent = 'Added to your slip ✓';
  });
  $$('#pb-view [data-pb-share]').forEach(b => b.onclick = () => {
    const pz = S.pb.built[+b.dataset.pbShare], dec = pz.ilDec || pz.dec;
    shareTicket(b, `${pz.legs.length}-leg parlay (${dayTitle})\n` + pz.legs.map(l => `• ${l.x.p.name} ${Math.ceil(l.line)}+ ${l.stat}${l.il ? ` (${l.il.us})` : ''}`).join('\n')
      + `\nOdds ${american(dec)} · $10 pays $${(10 * dec).toFixed(2)} · chance ≈ ${chancePct(pz.chance)}\nBuilt with Courtside Edge`);
  });
}

// Today and the next two days by the NBA's clock (US Eastern). ESPN's default scoreboard keeps showing last night's
// games until late morning, so each day is asked for by date.
function pbDays() {
  const base = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
  return [0, 1, 2].map(i => {
    const d = new Date(base); d.setDate(d.getDate() + i);
    const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    return { ymd, label: i === 0 ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short' }),
      long: d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }) };
  });
}

function pbPickDay(i) {
  S.pb.day = i;
  S.pb.slate = S.pb.days[i].games;
  S.pb.games = new Set(S.pb.slate.filter(ev => ev.competitions[0].status?.type?.state !== 'post').map(ev => String(ev.id)));
  if (!S.pb.games.size) S.pb.games = new Set(S.pb.slate.map(ev => String(ev.id)));
  if (S.pb.data || S.pb.ml) { S.pb.data = null; S.pb.ml = null; $('#pb-view').innerHTML = `<p class="empty">Tap Build parlays for ${esc(S.pb.days[i].long)}.</p>`; }
}

async function renderPbGames() {
  const box = $('#pb-games');
  if (!S.pb.days) {
    box.innerHTML = '<span class="muted">Loading the schedule…</span>';
    const days = pbDays();
    await Promise.all(days.map(async d => { try { d.games = (await getJSON(`${ESPN}/scoreboard?dates=${d.ymd}`)).events || []; } catch { d.games = []; } }));
    S.pb.days = days;
    // Default: the first day that still has games to play (today, unless today's are all over or there are none).
    const i = days.findIndex(d => d.games.some(ev => ev.competitions[0].status?.type?.state !== 'post'));
    pbPickDay(i < 0 ? 0 : i);
  }
  const games = S.pb.slate;
  const allOn = games.length && games.every(ev => S.pb.games.has(String(ev.id)));
  const dayChips = `<div class="pb-days"><span class="muted">Day:</span> ${S.pb.days.map((d, i) =>
    `<button class="chip ${i === S.pb.day ? 'on' : ''}" data-day="${i}">${esc(d.label)} <span class="muted">· ${d.games.length} game${d.games.length === 1 ? '' : 's'}</span></button>`).join('')}</div>`
    + (() => {   // a light day: point to the next full slate
      const cur = S.pb.days[S.pb.day], next = S.pb.days.find((d, i) => i > S.pb.day && d.games.length > cur.games.length + 2);
      return cur.games.length <= 2 && next ? `<div class="muted pb-note">Only ${cur.games.length || 'no'} NBA game${cur.games.length === 1 ? '' : 's'} on ${esc(cur.long)}.
        Tap <b>${esc(next.label)}</b> for ${next.games.length} games and many more legs.</div>` : '';
    })();
  box.innerHTML = dayChips + (games.length ? `<span class="muted">Games:</span> ${games.map(ev => {
    const c = ev.competitions[0], aw = c.competitors.find(x => x.homeAway === 'away'), hm = c.competitors.find(x => x.homeAway === 'home');
    const st = c.status?.type?.state;
    return `<button class="chip ${S.pb.games.has(String(ev.id)) ? 'on' : ''}" data-ev="${ev.id}">${esc(aw.team.abbreviation)} @ ${esc(hm.team.abbreviation)}${st === 'in' ? ' · live' : st === 'post' ? ' · final' : ''}</button>`;
  }).join('')} <button class="chip" id="pb-all">${allOn ? 'Clear all' : 'Select all'}</button>` : '<span class="muted">No NBA games this day.</span>');
  $$('#pb-games [data-day]').forEach(c => c.onclick = () => { pbPickDay(+c.dataset.day); renderPbGames(); });
  $$('#pb-games [data-ev]').forEach(c => c.onclick = () => {
    const id = c.dataset.ev;
    S.pb.games.has(id) ? S.pb.games.delete(id) : S.pb.games.add(id);
    S.pb.dirty = true; renderPbGames(); pbStale();
  });
  $('#pb-all')?.addEventListener('click', () => { S.pb.games = new Set(allOn ? [] : games.map(ev => String(ev.id))); S.pb.dirty = true; renderPbGames(); pbStale(); });
}
const pbStale = () => { if (S.pb.data) $('#pb-go').textContent = 'Rebuild with these games'; };

function initPbTab() {
  S.pb = { cat: 'MIX', rating: 85, legs: 3, games: null, data: null, ilOn: true };
  const seg = (sel, key, conv) => $$(`${sel} button`).forEach(b => b.onclick = () => {
    S.pb[key] = conv(b.dataset.v);
    $$(`${sel} button`).forEach(x => x.classList.toggle('on', x === b));
    renderPb();
  });
  seg('#pb-cat', 'cat', String);
  // Moneyline favorites rarely rate above 85: switching to it moves a high rating down to 60.
  $('#pb-cat [data-v="ML"]').addEventListener('click', () => { if (S.pb.rating > 65) { $('#pb-rating').value = 60; $('#pb-rating').dispatchEvent(new Event('input')); } }, true);
  // Legs: 2 to 16 (some books allow 16-leg parlays).
  const legSel = $('#pb-legs-n');
  legSel.innerHTML = Array.from({ length: PB_MAX_LEGS - 1 }, (_, i) => i + 2).map(n => `<option value="${n}" ${n === S.pb.legs ? 'selected' : ''}>${n} legs</option>`).join('');
  const setLegs = n => { S.pb.legs = Math.max(2, Math.min(PB_MAX_LEGS, n)); legSel.value = S.pb.legs; renderPb(); };
  legSel.onchange = () => setLegs(+legSel.value);
  $$('#pb-legs [data-step]').forEach(b => b.onclick = () => setLegs(S.pb.legs + +b.dataset.step));
  const r = $('#pb-rating');
  const showR = () => { $('#pb-rating-v').textContent = r.value; $('#pb-rating-txt').textContent = pbLabel(+r.value);
    $('#pb-rating-v').className = `pb-rate ${pbClass(+r.value)}`; };
  r.oninput = () => { S.pb.rating = +r.value; showR(); renderPb(); };
  // − / + buttons: exact ratings one point at a time (easier than dragging on a phone).
  r.parentElement.querySelectorAll('[data-rstep]').forEach(b => b.onclick = () => {
    r.value = Math.max(+r.min, Math.min(+r.max, +r.value + +b.dataset.rstep)); r.dispatchEvent(new Event('input')); });
  showR();
  $('#pb-go').onclick = () => { $('#pb-go').textContent = 'Build parlays'; S.pb.dirty = false; pbLoad(); };
}

// ---------------------------------------------------------------- CHECK MY PARLAY tab (Jordan + Kobe)
// Paste or type a parlay from any sportsbook; each leg is read, then graded with the Parlay Builder's rating method.
const CK_ALIASES = { sga: 'Shai Gilgeous-Alexander', kat: 'Karl-Anthony Towns', jjj: 'Jaren Jackson Jr.', cp3: 'Chris Paul',
  lebron: 'LeBron James', giannis: 'Giannis Antetokounmpo', jokic: 'Nikola Jokic', luka: 'Luka Doncic', wemby: 'Victor Wembanyama',
  embiid: 'Joel Embiid', steph: 'Stephen Curry', kd: 'Kevin Durant', pg13: 'Paul George', spida: 'Donovan Mitchell', ja: 'Ja Morant' };
// Most specific first: combined stats before their parts, 3-pointers before points.
const CK_STATS = [
  ['PRA', /\bpra\b|\bp\s*\+\s*r\s*\+\s*a\b|pts\s*\+\s*rebs?\s*\+\s*asts?|points?,?\s*(?:\+|&|and)?\s*rebounds?,?\s*(?:\+|&|and)\s*assists?/],
  ['PR', /\bp\s*\+\s*r\b|\bpr\b|pts\s*\+\s*rebs?|points?\s*(?:\+|&|and)\s*rebounds?/],
  ['PA', /\bp\s*\+\s*a\b|\bpa\b|pts\s*\+\s*asts?|points?\s*(?:\+|&|and)\s*assists?/],
  ['RA', /\br\s*\+\s*a\b|\bra\b|rebs?\s*\+\s*asts?|rebounds?\s*(?:\+|&|and)\s*assists?/],
  ['3PM', /three|3[\s-]*p(?:oint|t|m)|\b3s\b|\btreys?\b/],
  ['PTS', /point|\bpts\b/], ['REB', /rebound|\brebs?\b|\bboards\b/], ['AST', /assist|\basts?\b|\bdimes\b/],
  ['STL', /steal|\bstls?\b/], ['BLK', /block|\bblks?\b/],
];
const CK_STAT_NAMES = { PTS: 'points', REB: 'rebounds', AST: 'assists', '3PM': '3-pointers', PRA: 'pts+reb+ast', PR: 'pts+reb', PA: 'pts+ast', RA: 'reb+ast', STL: 'steals', BLK: 'blocks' };

// Lowercase, accents and dots removed, everything else a single space; with a map back to the original text's positions.
function ckNorm(s) {
  let out = '', map = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (/[.'’]/.test(c)) continue;
    if (/^[a-z0-9]$/.test(c)) { out += c; map.push(i); }
    else if (out && !out.endsWith(' ')) { out += ' '; map.push(i); }
  }
  return { out, map };
}

// American (+150, -120, even) or decimal (2.5) odds → decimal.
function ckOdds(str) {
  const s = String(str || '').trim().toLowerCase().replace(/[−–]/g, '-');
  if (!s) return null;
  if (/^(even|evs?|ev)$/.test(s)) return 2;
  const m = s.match(/^([+-]?)(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const v = +m[2];
  if (m[1] === '-' && v >= 100) return 1 + 100 / v;
  if (v >= 100) return 1 + v / 100;
  if (!m[1] && v > 1 && v < 50) return v;
  return null;
}

// Player names anywhere in the text; each leg is the text from one name to the next.
function ckParse(text, index, readLeg = ckReadLeg, aliases = CK_ALIASES, statRes = CK_STATS) {
  text = text.replace(/[−–]/g, '-');
  const { out, map } = ckNorm(text);
  const hay = ` ${out} `, found = [], taken = [];
  const free = (a, b) => !taken.some(([x, y]) => a < y && b > x);
  const take = (key, player) => {
    let from = 0, i;
    while ((i = hay.indexOf(` ${key} `, from)) >= 0) {
      if (free(i, i + key.length)) { taken.push([i, i + key.length]); found.push({ at: i, end: i + key.length + 1, player }); }
      from = i + 1;
    }
  };
  const byKey = new Map(), byInit = new Map(), byLast = new Map();
  for (const p of index) {
    const k = normName(p.name);
    if (!k) continue;
    byKey.set(k, p);
    const parts = k.split(' '), last = parts.slice(1).join(' ');
    if (parts.length > 1) {
      const ik = `${parts[0][0]} ${last}`;
      byInit.set(ik, byInit.has(ik) ? null : p);
      if (last.length >= 4) byLast.set(last, byLast.has(last) ? null : p);
    }
  }
  [...byKey].sort((a, b) => b[0].length - a[0].length).forEach(([k, p]) => take(k, p));
  for (const [a, full] of Object.entries(aliases)) { const p = byKey.get(normName(full)); if (p) take(a, p); }
  for (const [k, p] of byInit) if (p) take(k, p);
  for (const [k, p] of byLast) if (p) take(k, p);
  found.sort((a, b) => a.at - b.at);
  const orig = i => map[Math.max(0, Math.min(map.length - 1, i - 1))] ?? 0;   // hay has a leading space
  if (!found.length) return { legs: [], unread: /[a-z]{3}/i.test(text) ? text.trim() : '' };
  const pos = found.map(f => ({ player: f.player, start: orig(f.at + 1), nameEnd: orig(f.end - 1) + 1 }));
  // Which text belongs to which name depends on the book's layout:
  // 1) legs separated by blank lines, one name each → each leg is its own block;
  // 2) the line and stat come BEFORE the name (details at the very top, nothing after the last name) → read backwards;
  // 3) otherwise (typed lists, most slips) → the text after each name, up to the next name.
  const hasInfo = s => { const r = readLeg(null, s, s); return !!(r.stat && r.line != null); };
  const blocks = [];
  { let a = 0; const re = /\n[ \t]*\n/g; let m; while ((m = re.exec(text))) { blocks.push([a, m.index]); a = m.index + m[0].length; } blocks.push([a, text.length]); }
  const bi = pos.map(p => blocks.findIndex(([a, b]) => p.start >= a && p.start < b));
  const useBlocks = blocks.length > 1 && new Set(bi).size === bi.length && bi.every((b, n) => b >= 0
    && hasInfo(text.slice(blocks[b][0], pos[n].start) + ' ' + text.slice(pos[n].nameEnd, blocks[b][1])));
  const prefix = text.slice(0, pos[0].start), suffix = text.slice(pos[pos.length - 1].nameEnd);
  const backwards = !useBlocks && hasInfo(prefix) && !hasInfo(suffix);
  const legs = pos.map((p, n) => {
    let a, b, seg;
    if (useBlocks) { [a, b] = blocks[bi[n]]; seg = text.slice(a, p.start) + ' ' + text.slice(p.nameEnd, b); }
    else if (backwards) { a = n ? pos[n - 1].nameEnd : 0; b = p.nameEnd; seg = text.slice(a, p.start); }
    else { a = p.start; b = n + 1 < pos.length ? pos[n + 1].start : text.length; seg = text.slice(p.nameEnd, b); }
    const leg = readLeg(p.player, text.slice(a, b).trim(), seg);
    if (backwards) {   // odds usually sit right under the name, before the next leg's line
      const lines = text.slice(p.nameEnd, n + 1 < pos.length ? pos[n + 1].start : text.length).split('\n');
      const cut = lines.findIndex((l, i) => i && statRes.some(([, re]) => re.test(' ' + l.toLowerCase() + ' ')));
      const after = (cut > 0 ? lines.slice(0, cut) : lines).join(' ');
      const om = readLeg(null, after, after);
      if (om.dec) { leg.dec = om.dec; leg.us = om.us; leg.raw = (leg.raw + ' ' + after.trim()).trim(); }
      else if (n && leg.dec) { leg.dec = leg.us = null; }
    }
    return leg;
  });
  let unread = '';
  if (useBlocks) unread = blocks.filter((_, i) => !bi.includes(i)).map(([a, b]) => text.slice(a, b).trim()).filter(s => /[a-z]{3}/i.test(s)).join(' · ');
  else { const rest = (backwards ? suffix : prefix).trim(); unread = /[a-z]{3}/i.test(rest) && !/^[\s\d+.\-−–]*$/.test(rest) ? rest : ''; }
  return { legs, unread };
}

// Stat, line, side and odds from one leg's text (the part after the player's name).
function ckReadLeg(player, raw, rest) {
  const low = ' ' + rest.toLowerCase().replace(/\b\d{1,2}:\d{2}\s*(am|pm)?/g, ' ').replace(/76ers|sixers/g, ' ') + ' ';
  const leg = { player, raw, stat: null, line: null, side: 'over', dec: null, us: null };
  if (/quarter|\bq[1-4]\b|1st half|first half|2nd half|\b1h\b/.test(low)) leg.error = 'Quarter and half props aren\'t graded, only full games.';
  leg.stat = (CK_STATS.find(([, re]) => re.test(low)) || [])[0] || null;
  const om = low.match(/(?:^|[\s(@,])([+-]\d{3,5})(?![\d.])/) || low.match(/(?:^|[\s(@])(even|evs)\b/);
  if (om) { leg.dec = ckOdds(om[1]); leg.us = om[1] === 'evs' || om[1] === 'even' ? '+100' : om[1]; }
  const ou = low.match(/\b(over|under|o|u)\s*(\d+(?:\.\d)?)/);
  const plus = low.match(/(?<![\d.+-])(\d{1,2}(?:\.5)?)\s*\+(?!\d)/);
  const half = low.match(/(?<![\d.+-])(\d{1,2}\.5)(?![\d+])/);
  const whole = low.match(/(?<![\d.+-])(\d{1,2})(?![\d.+:])/);
  if (ou) { leg.line = +ou[2]; leg.side = /^u/.test(ou[1]) ? 'under' : 'over'; }
  else if (plus) leg.line = Math.ceil(+plus[1]) - 0.5;
  else if (half) leg.line = +half[1];
  else if (whole) leg.line = +whole[1] - 0.5;   // "20 points" read as 20+
  if (/\bunder\b|less than|fewer than/.test(low)) leg.side = 'under';
  if (!leg.error && !leg.stat) leg.error = 'Couldn\'t tell which stat. Add points, rebounds, assists, threes, PRA and so on.';
  else if (!leg.error && leg.line == null) leg.error = 'Couldn\'t find the line. Write it like "over 19.5" or "20+".';
  return leg;
}

// This player's next game in the next three days (or today's, if it's already over).
async function ckSchedule() {
  if (S.ck.days) return S.ck.days;
  const days = S.pb?.days || pbDays();
  await Promise.all(days.map(async d => { if (!d.games) try { d.games = (await getJSON(`${ESPN}/scoreboard?dates=${d.ymd}`)).events || []; } catch { d.games = []; } }));
  return (S.ck.days = days);
}
function ckFindGame(teamId, days) {
  let done = null;
  for (const [i, d] of days.entries()) for (const ev of d.games || []) {
    const c = ev.competitions[0], me = c.competitors.find(x => String(x.team.id) === String(teamId));
    if (!me) continue;
    const opp = c.competitors.find(x => x !== me), state = c.status?.type?.state;
    const g = { ev, oppId: String(opp.team.id), home: me.homeAway === 'home', state, day: i, when: new Date(ev.date) };
    if (state !== 'post') return g;
    if (i === 0) done ||= g;
  }
  return done;
}

// One leg's chance from his game log, the same way the Parlay Builder rates legs; under = the other side.
function ckChance(games, stat, line, side, factor, risk, minDrop) {
  const f = STAT_DEFS[stat], l5 = games.slice(0, 5), l10 = games.slice(0, 10);
  const over = 0.25 * pbRate(l5, f, line, factor).p + 0.35 * pbRate(l10, f, line, factor).p + 0.4 * pbRate(games, f, line, factor).p;
  let p = side === 'under' ? 1 - over : over;
  if (side === 'over') { if (minDrop) p -= 0.05; if (risk) p *= 0.88; }
  else if (minDrop) p += 0.03;
  return Math.max(0.01, Math.min(0.97, p));
}

function ckGrade(leg, league, days, il) {
  const p = leg.player, g = { ...leg, flags: [] };
  const flag = (lvl, text) => g.flags.push({ lvl, text });
  const ro = S.rosters[p.teamId]?.players?.find(x => x.id === p.id);
  g.injury = ro?.injury || null;
  g.team = S.teamById[p.teamId];
  g.game = ckFindGame(p.teamId, days);
  g.opp = g.game ? S.teamById[g.game.oppId] : null;
  if (g.error) return g;
  const all = (S.gamelogs[p.id] || []).filter(x => x.min > 0);
  const reg = all.filter(x => /^[WL]$/.test(x.result || '') && /regular/i.test(x.season));
  const games = reg.length >= 5 ? reg : all;
  if (games.length < 3) { g.error = `Only ${games.length} game${games.length === 1 ? '' : 's'} played this season, too few to grade.`; return g; }
  const f = STAT_DEFS[g.stat], o = league?.teams?.[g.game?.oppId], lg = league?.lg;
  const ratio = o?.paPg && lg?.paPg ? o.paPg / lg.paPg : 1;
  const factor = { PTS: 1 + (ratio - 1) * 0.5, PRA: 1 + (ratio - 1) * 0.35, PR: 1 + (ratio - 1) * 0.4, PA: 1 + (ratio - 1) * 0.4 }[g.stat] || 1;
  g.oppRank = o?.paPg ? Object.values(league.teams).filter(x => x.paPg > o.paPg).length + 1 : null;
  const l5 = games.slice(0, 5), l10 = games.slice(0, 10);
  const hit = v => g.side === 'over' ? v > g.line : v < g.line;
  const count = arr => ({ hits: arr.filter(x => hit(f(x))).length, n: arr.length });
  Object.assign(g, { games, r5: count(l5), r10: count(l10), rs: count(games), avg: avg(games, f), l5avg: avg(l5, f) });
  const l5min = avg(l5, x => x.min), smin = avg(games, x => x.min), minDrop = l5min < 0.85 * smin;
  const risk = /quest|day/i.test(g.injury || '');
  g.pModel = ckChance(games, g.stat, g.line, g.side, factor, risk, minDrop);
  // Island Luck's price for this exact line, when they offer it (overs only).
  const ilo = g.side === 'over' && g.game ? il?.games?.[g.game.ev.id]?.players?.[normName(p.name)]?.[g.stat]?.[g.line] : null;
  if (ilo) g.il = ilo;
  const dec = g.dec || ilo?.dec;
  if (dec) { g.implied = 1 / dec; g.edge = g.pModel - g.implied; }
  // Rating: our stats, blended 50/50 with the price's chance (margin roughly removed) when there is a price.
  const pr = dec ? 0.5 * g.pModel + 0.5 * Math.min(0.99, g.implied / IL_MARGIN) : g.pModel;
  g.rating = Math.max(1, Math.min(97, Math.round(pr * 100)));
  g.p = g.rating / 100;
  // Red flags.
  if (/^(out|doubt)/i.test(g.injury || '')) flag('bad', `Listed ${g.injury}. Most books void a leg if the player doesn't play, but check your book's rules.`);
  else if (risk) flag('warn', `Listed ${g.injury}: he might not play, or might play less.`);
  if (!g.game) flag('bad', `No ${g.team?.abbr || ''} game found today or in the next two days.`);
  else if (g.game.state === 'post') flag('bad', 'His game today has already finished.');
  else if (g.game.state === 'in') flag('warn', 'His game has already started.');
  else if (g.game.day > 0) flag('warn', `His next game is ${g.game.when.toLocaleDateString(undefined, { weekday: 'long' })}, not today.`);
  if (minDrop) flag('warn', `Minutes down lately: ${fmt1(l5min)} a game over his last 5, ${fmt1(smin)} this season.`);
  if (g.side === 'over' && g.line - g.avg >= 2 && g.line > g.avg * 1.2) flag('warn', `Line is ${fmt1(g.line - g.avg)} above his season average (${fmt1(g.avg)}).`);
  if (g.side === 'under' && g.avg - g.line >= 2 && g.line < g.avg * 0.8) flag('warn', `Line is ${fmt1(g.avg - g.line)} below his season average (${fmt1(g.avg)}).`);
  if (g.r10.n >= 6 && g.r10.hits / g.r10.n < 0.5) flag('bad', `Hit only ${g.r10.hits} of his last ${g.r10.n} games.`);
  else if (g.r5.n >= 5 && g.r5.hits <= 2) flag('warn', `Cold lately: ${g.r5.hits} of his last 5.`);
  if (games.length < 10) flag('warn', `Only ${games.length} games this season, a small sample.`);
  if (g.edge != null && g.edge <= -0.05) flag('warn', `Price looks short: the odds say ${Math.round(g.implied * 100)}%, his stats say ${Math.round(g.pModel * 100)}%.`);
  if (g.edge != null && g.edge >= 0.05 && !/^(out|doubt)/i.test(g.injury || '')) flag('good', `Good price: his stats say ${Math.round(g.pModel * 100)}%, the odds only ${Math.round(g.implied * 100)}%.`);
  if (g.il && g.dec && Math.abs(g.il.dec - g.dec) > 0.02) flag(g.il.dec > g.dec ? 'warn' : 'good', `Island Luck has this at ${g.il.us} (${g.il.dec > g.dec ? 'better than' : 'worse than'} your ${g.us}).`);
  if (Ban.active(p.id, p.name)) flag('warn', 'On your banned list.');
  // A safer line on the same stat (rated 80+), for weak legs.
  if (g.rating < 75) {
    const step = g.side === 'over' ? -1 : 1;
    // Not absurdly far from his average: overs no lower than 60% of it, unders no higher than 140%.
    const ok = l => g.side === 'over' ? l > 0 && l >= g.avg * 0.6 : l <= g.avg * 1.4;
    for (let l = g.line + step, k = 0; k < 10 && ok(l); l += step, k++) {
      const pm = ckChance(games, g.stat, l, g.side, factor, risk, minDrop);
      if (pm >= 0.8) { g.safer = { line: l, rating: Math.round(pm * 100), il: g.side === 'over' && g.game ? il?.games?.[g.game.ev.id]?.players?.[normName(p.name)]?.[g.stat]?.[l] : null }; break; }
    }
  }
  return g;
}

async function ckRun() {
  const view = $('#ck-view'), text = $('#ck-text').value;
  if (!text.trim()) { view.innerHTML = '<p class="empty">Type or paste at least one leg first.</p>'; return; }
  const run = (S.ck.run = (S.ck.run || 0) + 1);
  view.innerHTML = loading('Reading your legs…');
  try {
    const index = await loadPlayerIndex();
    const { legs, unread } = ckParse(text, index);
    if (!legs.length) {
      view.innerHTML = `<p class="empty">Couldn't find any NBA player names in that. Write each leg like <b>Tyler Herro over 19.5 points -129</b>, one per line.</p>`;
      return;
    }
    view.innerHTML = loading(`Checking ${legs.length} leg${legs.length > 1 ? 's' : ''}: game logs, injuries and matchups…`);
    const teams = [...new Set(legs.map(l => l.player.teamId))];
    const [league, days] = await Promise.all([loadLeague().catch(() => null), ckSchedule(),
      pool(teams, 4, t => loadRoster(t)), pool(legs, 6, l => loadGamelog(l.player.id))]);
    // Island Luck prices for these games (optional: the check works without them).
    const evs = [...new Map(teams.map(t => ckFindGame(t, days)).filter(x => x && x.state !== 'post').map(x => [x.ev.id, x.ev])).values()];
    const il = evs.length ? await loadIslandLuck(evs).catch(() => null) : null;
    if (run !== S.ck.run) return;
    S.ck.graded = legs.map(l => ckGrade(l, league, days, il));
    S.ck.unread = unread;
    officeNote('check', { legs: legs.length });
    ckRender();
  } catch (e) { if (run === S.ck.run) view.innerHTML = errBox(e); }
}

const ckPct = c => c >= 0.1 ? (c * 100).toFixed(0) + '%' : c >= 0.001 ? (c * 100).toFixed(1) + '%' : 'under 0.1%';

function ckRender() {
  const view = $('#ck-view'), all = S.ck.graded || [];
  const ok = all.filter(g => !g.error), bad = all.filter(g => g.error);
  const nT = S.pb?.nTeams || 30;
  const legRow = g => {
    const name = `<div class="tk-name"><b>${esc(g.player.name)}</b> <span class="muted">${esc(g.team?.abbr || g.player.abbr || '')}${g.opp ? ` ${g.game.home ? 'vs' : '@'} ${esc(g.opp.abbr)}` : ''}${g.game && g.game.state === 'pre'
      ? ` · ${g.game.day ? g.game.when.toLocaleDateString(undefined, { weekday: 'short' }) + ' ' : ''}${g.game.when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : ''}</span>
      ${injBadge(g.injury)} ${banMark(g.player.id, g.player.name)}</div>`;
    if (g.error) return `<div class="tk-leg">${avatar(g.player.id, g.player.name)}<div class="tk-main">${name}
      <div class="muted pb-why">Read: “${esc(g.raw.slice(0, 120))}”</div><ul class="ck-flags"><li class="bad">${esc(g.error)}</li>
      ${g.flags.map(x => `<li class="${x.lvl}">${esc(x.text)}</li>`).join('')}</ul></div>${ring(NaN)}</div>`;
    const f = STAT_DEFS[g.stat];
    const price = g.dec ? `your odds <b>${esc(g.us)}</b>` : g.il ? `<span class="pb-il">Island Luck <b>${esc(g.il.us)}</b></span>` : '<span class="muted">no odds entered</span>';
    const oppNote = (g.stat === 'PTS' || g.stat === 'PRA') && g.oppRank && g.opp
      ? ` · ${esc(g.opp.abbr)} allows the ${g.oppRank <= nT / 2 ? `${ord(g.oppRank)} most` : `${ord(nT + 1 - g.oppRank)} fewest`} points` : '';
    return `<div class="tk-leg">${avatar(g.player.id, g.player.name)}<div class="tk-main">${name}
      <div class="pb-line">${g.side === 'over' ? 'Over' : 'Under'} <b>${g.line}</b> ${esc(CK_STAT_NAMES[g.stat])}
        <span class="muted">(${g.side === 'over' ? Math.ceil(g.line) + '+' : 'under ' + g.line})</span> · ${price}</div>
      <div class="muted pb-why">Last 5 ${g.r5.hits}/${g.r5.n} · last 10 ${g.r10.hits}/${g.r10.n} · season ${g.rs.hits}/${g.rs.n} · avg ${fmt1(g.avg)} (last 5: ${fmt1(g.l5avg)})${oppNote}</div>
      <div class="muted pb-why">His stats: ${Math.round(g.pModel * 100)}% (fair odds ${american(1 / g.pModel)})${g.implied ? ` · the odds: ${Math.round(g.implied * 100)}%` : ''}</div>
      <div class="muted pb-why ck-src">Read from: “${esc(g.raw.replace(/\s+/g, ' ').slice(0, 140))}”</div>
      ${spark(g.games, f, g.line, g.side)}
      ${g.flags.length ? `<ul class="ck-flags">${g.flags.map(x => `<li class="${x.lvl}">${esc(x.text)}</li>`).join('')}</ul>` : ''}
      ${g.safer ? `<div class="ck-safer">Safer: <b>${g.side === 'over' ? Math.ceil(g.safer.line) + '+' : 'under ' + g.safer.line} ${esc(CK_STAT_NAMES[g.stat])}</b> (his stats: ${g.safer.rating}%${g.safer.il ? `, Island Luck ${esc(g.safer.il.us)}` : ''})</div>` : ''}
      </div>${ring(g.rating)}</div>`;
  };
  if (!ok.length) {
    view.innerHTML = `<div class="pb-card tk">${all.map(legRow).join('')}</div>`;
    return;
  }
  // The whole parlay.
  const chance = ok.reduce((s, g) => s * g.p, 1);
  const total = ckOdds($('#ck-total').value);
  const legsDec = !total && ok.every(g => g.dec || g.il) ? ok.reduce((s, g) => s * (g.dec || g.il.dec), 1) : null;
  // The total covers every leg, so it can only be compared when every leg was graded.
  const bookDec = (total && !bad.length ? total : null) || legsDec, fairDec = 1 / chance;
  const weakest = [...ok].sort((a, b) => a.rating - b.rating).slice(0, Math.min(3, Math.max(1, Math.floor(ok.length / 3))));
  const nBad = ok.filter(g => g.flags.some(x => x.lvl === 'bad')).length;
  const verdict = bad.length || nBad ? ['bad', `Fix ${bad.length + nBad} leg${bad.length + nBad > 1 ? 's' : ''} first`] : parlayVerdict(chance);
  // Same game / same player legs.
  const notes = [];
  const byGame = {};
  ok.filter(g => g.game).forEach(g => (byGame[g.game.ev.id] ||= []).push(g));
  for (const gs of Object.values(byGame)) if (gs.length >= 3) {
    const ev = gs[0].game.ev.competitions[0], a = ev.competitors.find(x => x.homeAway === 'away').team.abbreviation, h = ev.competitors.find(x => x.homeAway === 'home').team.abbreviation;
    notes.push(`${gs.length} legs from ${esc(a)} @ ${esc(h)}. Legs from one game move together: a blowout where the starters sit can sink several at once.`);
  }
  const byPlayer = {};
  ok.forEach(g => (byPlayer[g.player.id] ||= []).push(g));
  for (const gs of Object.values(byPlayer)) if (gs.length >= 2) notes.push(`${gs.length} legs on ${esc(gs[0].player.name)}: if he has an off night, they likely all miss.`);
  const priceTxt = bookDec ? (() => {
    const short = (fairDec - bookDec) / (fairDec - 1);
    return `Book pays <b>${american(bookDec)}</b>${total ? '' : ' (legs multiplied)'}: $10 returns $${(10 * bookDec).toFixed(2)}.
      A fair price for this chance would be ${american(fairDec)} ($${(10 * fairDec).toFixed(2)}).
      ${short > 0.02 ? `You're being paid about <b>${Math.round(short * 100)}% less than fair</b>.` : short < -0.02 ? `That's <b>better than fair</b>: good value if the ratings are right.` : 'About a fair price.'}`;
  })() : total && bad.length ? 'Fix the legs that couldn\'t be graded to compare your total odds with the real chance.'
    : 'Add the odds to each leg, or the total parlay odds above, to see if the payout is worth it.';
  view.innerHTML = `
    <div class="ck-sum pb-card tk">
      <div class="tk-head"><div><div class="tk-kicker">Your parlay · ${all.length} leg${all.length > 1 ? 's' : ''}${bad.length ? ` · ${bad.length} couldn't be graded` : ''}</div>
        <div class="tk-title">Parlay check</div></div>
        <span class="ck-verdict ${verdict[0]}">${verdict[1]}</span></div>
      <div class="tk-stats four">
        <div><span>Chance all hit</span><b>${ckPct(chance)}</b></div>
        <div><span>Book odds</span><b>${bookDec ? american(bookDec) : '–'}</b></div>
        <div><span>$10 pays</span><b>${bookDec ? '$' + (10 * bookDec).toFixed(2) : '–'}</b></div>
        <div><span>Fair odds</span><b class="${bookDec ? (bookDec >= fairDec ? 'good' : 'bad') : ''}">${american(fairDec)}</b></div></div>
      <div class="tk-notes">
        <div class="ck-verify">Check each leg below matches your slip (each shows the text it was read from). If one's wrong, fix that line above and check again.</div>
        <div>${priceTxt}</div>
        ${weakest.length && ok.length > 1 ? `<div>Weakest leg${weakest.length > 1 ? 's' : ''}: ${weakest.map(g => {
          const without = chance / g.p;
          return `<b>${esc(g.player.name)}</b> ${g.side === 'over' ? Math.ceil(g.line) + '+' : 'under ' + g.line} ${esc(CK_STAT_NAMES[g.stat])} (${g.rating}; dropping it takes the chance to ${ckPct(without)})`;
        }).join(' · ')}</div>` : ''}
        ${notes.map(n => `<div class="pb-warn">${n}</div>`).join('')}
        ${S.ck.unread ? `<div class="muted">Skipped (no player name found): “${esc(S.ck.unread.slice(0, 160))}”</div>` : ''}</div>
      <div class="tk-actions"><button class="btn ghost sm" id="ck-save">Save to my slip</button><button class="btn ghost sm" id="ck-share">Share</button></div>
    </div>
    <div class="pb-card tk">${all.map(legRow).join('')}</div>
    <p class="muted">Rating = his hit rate at that line over the last 5 (25%), last 10 (35%) and season (40%), adjusted for the opponent's defense,
      his minutes and injury status. When a leg has odds, half the rating comes from the chance those odds imply. Unders are rated as the other side of the over.
      Legs are treated as independent, though legs from the same game often aren't. For research, not betting advice. Bet responsibly. 21+.</p>`;
  $('#ck-save').onclick = () => {
    ok.forEach(g => Slip.add({ playerId: g.player.id, name: g.player.name, team: g.team?.abbr || g.player.abbr, stat: g.stat, line: g.line, side: g.side }));
    $('#ck-save').textContent = 'Saved to your slip ✓';
  };
  $('#ck-share').onclick = () => shareTicket($('#ck-share'), `My ${all.length}-leg parlay check: ${verdict[1]}\n`
    + ok.map(g => `• ${g.player.name} ${g.side === 'over' ? Math.ceil(g.line) + '+' : 'under ' + g.line} ${CK_STAT_NAMES[g.stat]} (rated ${g.rating})`).join('\n')
    + `\nChance all hit ≈ ${ckPct(chance)}${bookDec ? ` · odds ${american(bookDec)}` : ''}\nChecked with Courtside Edge`);
}

function initCheckTab() {
  S.ck = {};
  $('#ck-go').onclick = ckRun;
  $('#ck-clear').onclick = () => { $('#ck-text').value = ''; $('#ck-total').value = ''; $('#ck-view').innerHTML = ''; S.ck.graded = null; };
  $('#ck-slip').onclick = () => {
    const legs = Slip.all().filter(l => l.sport !== 'nfl');
    if (!legs.length) { $('#ck-view').innerHTML = '<p class="empty">Your slip is empty. Add legs from the Parlay Builder or a player page first.</p>'; return; }
    $('#ck-text').value = legs.map(l => `${l.name} ${l.side === 'under' ? 'under' : 'over'} ${l.line} ${CK_STAT_NAMES[l.stat] || l.stat}`).join('\n');
    ckRun();
  };
}

// ---------------------------------------------------------------- boot
(async function boot() {
  const now = new Date(), y = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  NBA_LABEL = `${y}-${String(y + 1).slice(2)} NBA season · stats for smarter parlays`;
  $('#season-label').textContent = NBA_LABEL;
  // My Sheets: followed parlays, graded from ESPN after the games (props from game logs, moneylines from final scores).
  initSheets({ $, $$, esc, getJSON, pool, chancePct, showTab, graders: {
    nba: async l => { const g = parseGamelog(await getJSON(`${ESPN_WEB}/common/v3/sports/basketball/nba/athletes/${l.pid}/gamelog`)).find(x => String(x.id) === String(l.ev));
      return g && g.min > 0 ? STAT_DEFS[l.stat](g) : null; },
    nfl: l => nflGrade(l) } });
  initEso({ $, $$, esc, getJSON, loading, errBox, ring, spark, american, showTab, pool });
  initNfl({ $, $$, esc, getJSON, loading, errBox, fmt1, ring, spark, american, chancePct, parlayVerdict, shareTicket, showTab, Slip, pool, pbClass, ckParse, ckOdds, openArticle, newsImg, newsKind, ago });
  { let s = 'nba'; try { s = localStorage.getItem(SPORT_KEY) || 'nba'; } catch { } const h = location.hash.slice(1);
    if ((s === 'nfl' || s === 'eso') && (!h || sportOf(h) !== 'nba')) showTab(h && document.getElementById(`tab-${h}`) ? h : HOME_TAB[s]); }
  document.documentElement.classList.remove('pre-nfl');
  loadHome();
  $('#team-grid').innerHTML = loading('Loading all 30 teams…');
  try { await loadTeams(); } catch (e) { $('#team-grid').innerHTML = errBox(e); return; }
  renderTeamGrid();
  initPlayerTab();
  initH2HTab();
  initPvtTab();
  initPbTab();
  initCheckTab();
  initInjuryTab();
  initBannedTab();
  initSlip();
  initOdds();
  initBell();
  initThemes();
  $('#ban-share').onclick = shareBanned;
  const fromHash = () => { const h = location.hash.slice(1); if (h && document.getElementById(`tab-${h}`)) showTab(h); };
  if (showSharedBanned()) showTab('banned');   // a friend's shared banned-list link
  else if (location.hash.length > 1) fromHash();   // links from the Office page, e.g. /#injuries
  window.addEventListener('hashchange', fromHash);
})();
