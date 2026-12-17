// Courtside Edge: the NFL side. Same tools as the NBA side (games, rosters, form, head-to-head, player vs team,
// injuries, Parlay Builder, Check My Parlay), built for football. Shared helpers (tickets, rings, charts, the slip,
// the slip reader) come from app.js through initNfl().
import { mlLoad, mlRender } from './moneyline.js';
import { breakdownHTML, factsHTML, commonFacts } from './casefile.js';
import { followBtn } from './sheets.js';
import { LOTTO, lottoBuild, oneIn, lottoNote } from './lotto.js';
const NFL ='https://site.api.espn.com/apis/site/v2/sports/football/nfl';
const NFL_LOG = 'https://site.api.espn.com/apis/common/v3/sports/football/nfl/athletes';
const IL_BASE = 'https://eu.offering-api.kambicdn.com/offering/v2018/islandluck';
const IL_Q = 'lang=en_US&market=BS&client_id=200&channel_id=1';
const IL_MARGIN = 1.045;

let H;                     // helpers from app.js
let $, $$, esc, fmt1;
const N = {
  teams: [], teamById: {}, rosters: {}, logs: {}, logP: {}, inj: null, def: null, week: null, weeks: {},
  gpPos: new Set(['QB', 'RB', 'WR', 'TE']), plN: 5, plStat: null, plLine: null,
  pb: { cat: 'MIX', rating: 80, legs: 4, ilOn: true, sel: null }, ck: {},
};

// ---------------------------------------------------------------- stats
const v = (g, k) => +g?.[k] || 0;
export const NFL_STATS = {
  PASS_YDS: { name: 'passing yards', short: 'Pass Yds', f: g => v(g, 'passingYards'), def: 'pass', pos: ['QB'], step: 5, min: 120 },
  PASS_TD: { name: 'passing TDs', short: 'Pass TD', f: g => v(g, 'passingTouchdowns'), def: 'pts', pos: ['QB'], step: 1, min: 0.5 },
  CMP: { name: 'completions', short: 'Cmp', f: g => v(g, 'completions'), def: 'pass', pos: ['QB'], step: 1, min: 10 },
  PASS_ATT: { name: 'pass attempts', short: 'Pass Att', f: g => v(g, 'passingAttempts'), def: 'pass', pos: ['QB'], step: 1, min: 18 },
  INT: { name: 'interceptions', short: 'INT', f: g => v(g, 'interceptions'), def: null, pos: ['QB'], step: 1, min: 0.5 },
  RUSH_YDS: { name: 'rushing yards', short: 'Rush Yds', f: g => v(g, 'rushingYards'), def: 'rush', pos: ['QB', 'RB', 'WR'], step: 5, min: 15 },
  RUSH_ATT: { name: 'rush attempts', short: 'Carries', f: g => v(g, 'rushingAttempts'), def: 'rush', pos: ['RB', 'QB'], step: 1, min: 4 },
  REC: { name: 'receptions', short: 'Rec', f: g => v(g, 'receptions'), def: 'pass', pos: ['WR', 'TE', 'RB'], step: 1, min: 1.5 },
  REC_YDS: { name: 'receiving yards', short: 'Rec Yds', f: g => v(g, 'receivingYards'), def: 'pass', pos: ['WR', 'TE', 'RB'], step: 5, min: 15 },
  RR_YDS: { name: 'rush + rec yards', short: 'Rush+Rec', f: g => v(g, 'rushingYards') + v(g, 'receivingYards'), def: 'both', pos: ['RB', 'WR', 'TE'], step: 5, min: 30 },
  PR_YDS: { name: 'pass + rush yards', short: 'Pass+Rush', f: g => v(g, 'passingYards') + v(g, 'rushingYards'), def: 'pass', pos: ['QB'], step: 5, min: 140 },
  TD: { name: 'touchdowns (anytime)', short: 'TD', f: g => v(g, 'rushingTouchdowns') + v(g, 'receivingTouchdowns'), def: 'pts', pos: ['RB', 'WR', 'TE', 'QB'], step: 1, min: 0.5 },
  TKL: { name: 'tackles', short: 'Tackles', f: g => v(g, 'totalTackles'), def: null, pos: ['LB', 'S', 'CB', 'DE', 'DT'], step: 1, min: 2 },
  SACK: { name: 'sacks', short: 'Sacks', f: g => v(g, 'sacks'), def: null, pos: ['DE', 'LB', 'DT'], step: 1, min: 0.5 },
  FG: { name: 'field goals made', short: 'FG', f: g => v(g, 'fieldGoalsMade'), def: 'pts', pos: ['K'], step: 1, min: 0.5 },
};
// The stats that matter for each position, in the order they're shown.
const POS_STATS = {
  QB: ['PASS_YDS', 'PASS_TD', 'CMP', 'PASS_ATT', 'INT', 'RUSH_YDS', 'PR_YDS', 'TD'],
  RB: ['RUSH_YDS', 'RUSH_ATT', 'REC', 'REC_YDS', 'RR_YDS', 'TD'],
  WR: ['REC_YDS', 'REC', 'RR_YDS', 'TD', 'RUSH_YDS'],
  TE: ['REC_YDS', 'REC', 'TD'],
  K: ['FG'],
  DEF: ['TKL', 'SACK'],
};
const posGroup = p => ['QB', 'RB', 'WR', 'TE', 'K'].includes(p) ? p : p === 'FB' ? 'RB' : 'DEF';
const statsFor = p => POS_STATS[posGroup(p)] || POS_STATS.WR;
const GP_POS = [['QB', 'Quarterbacks'], ['RB', 'Running backs'], ['WR', 'Receivers'], ['TE', 'Tight ends'], ['K', 'Kicker'], ['DEF', 'Defense']];
// Short column names for the game-log table.
const COL = { completions: 'CMP', passingAttempts: 'ATT', passingYards: 'Pass YDS', completionPct: 'CMP%', yardsPerPassAttempt: 'Y/A',
  passingTouchdowns: 'Pass TD', interceptions: 'INT', longPassing: 'LNG', sacks: 'SACK', QBRating: 'RTG', adjQBR: 'QBR',
  rushingAttempts: 'CAR', rushingYards: 'Rush YDS', yardsPerRushAttempt: 'Y/C', rushingTouchdowns: 'Rush TD', longRushing: 'LNG',
  receptions: 'REC', receivingTargets: 'TGT', receivingYards: 'Rec YDS', yardsPerReception: 'Y/R', receivingTouchdowns: 'Rec TD',
  longReception: 'LNG', fumbles: 'FUM', fumblesLost: 'LOST', fumblesForced: 'FF', kicksBlocked: 'BLK', totalTackles: 'TKL',
  soloTackles: 'SOLO', assistTackles: 'AST', tacklesForLoss: 'TFL', passesDefended: 'PD', QBHits: 'QBH', fieldGoalsMade: 'FGM',
  fieldGoalAttempts: 'FGA', fieldGoalPct: 'FG%', longFieldGoalMade: 'LNG', extraPointsMade: 'XPM', extraPointAttempts: 'XPA',
  totalKickingPoints: 'PTS' };

const NFL_ALIASES = { cmc: 'Christian McCaffrey', arsb: 'Amon-Ra St. Brown', jsn: 'Jaxon Smith-Njigba', mhj: 'Marvin Harrison Jr.',
  btj: 'Brian Thomas Jr.', jj: 'Justin Jefferson', jefferson: 'Justin Jefferson', mahomes: 'Patrick Mahomes', saquon: 'Saquon Barkley',
  'ceedee': 'CeeDee Lamb', 'ja marr': "Ja'Marr Chase", kelce: 'Travis Kelce', 'lamar': 'Lamar Jackson', 'puka': 'Puka Nacua' };
// Most specific first: combined stats before their parts, attempts before yards.
const NFL_CK_STATS = [
  ['RR_YDS', /rush(?:ing)?\s*(?:\+|&|and|\/)\s*rec(?:eiving)?|scrimmage/],
  ['PR_YDS', /pass(?:ing)?\s*(?:\+|&|and|\/)\s*rush(?:ing)?/],
  ['PASS_TD', /pass(?:ing)?\s*(?:tds?|touchdowns?)|touchdown pass|\btd pass/],
  ['RUSH_ATT', /rush(?:ing)?\s*att|carries|\bcar\b/],
  ['PASS_ATT', /pass(?:ing)?\s*att|\batt\b|attempts/],
  ['CMP', /completion|\bcomps?\b|\bcmp\b/],
  ['INT', /interception|\bints?\b/],
  ['PASS_YDS', /pass(?:ing)?\s*(?:yds|yards)|\bpassing\b/],
  ['RUSH_YDS', /rush(?:ing)?\s*(?:yds|yards)|\brushing\b/],
  ['REC_YDS', /rec(?:eiving)?\s*(?:yds|yards)|\breceiving\b/],
  ['REC', /reception|catches|\brecs?\b/],
  ['TKL', /tackle/], ['SACK', /\bsacks?\b/], ['FG', /field goal|\bfgs?\b/],
  ['TD', /touchdown|\btds?\b|anytime|to score|scorer/],
];

// ---------------------------------------------------------------- small helpers
const headshot = id => `https://a.espncdn.com/i/headshots/nfl/players/full/${id}.png`;
const initials = n => String(n || '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const avatar = (pid, name) => `<span class="av"><b>${esc(initials(name))}</b>${pid ? `<img src="${headshot(pid)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;
const avg = (games, f) => games.length ? games.reduce((s, g) => s + f(g), 0) / games.length : NaN;
const ord = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
const etDay = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const fmtWhen = d => new Date(d).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const fmtDate = d => new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' });
const nflNorm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[.'’]/g, '')
  .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const teamOptions = (sel, blank) => (blank ? `<option value="">${blank}</option>` : '') + N.teams.map(t => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
function injBadge(status) {
  if (!status || /^active$/i.test(status)) return '';
  const s = status.toLowerCase();
  const cls = s.startsWith('out') || s.includes('reserve') || s.includes('suspen') || s.includes('unable') ? 'b-out'
    : s.startsWith('doubt') ? 'b-doubtful' : s.startsWith('quest') ? 'b-questionable' : 'b-other';
  return `<span class="badge ${cls}">${esc(status.replace('Injured Reserve', 'IR'))}</span>`;
}
const isOutStatus = s => /^out|reserve|suspen|unable|doubt/i.test(s || '');
const injRisk = s => /^quest/i.test(s || '') ? 0.85 : 1;

// ---------------------------------------------------------------- data
async function loadTeams() {
  if (N.teams.length) return;
  const d = await H.getJSON(`${NFL}/teams`);
  N.teams = d.sports[0].leagues[0].teams.map(x => x.team).filter(t => t.isActive !== false).map(t => ({
    id: String(t.id), abbr: t.abbreviation, name: t.displayName, short: t.shortDisplayName, nick: t.name,
    color: '#' + (t.color || '444444'), logo: t.logos?.[0]?.href,
  })).sort((a, b) => a.name.localeCompare(b.name));
  N.teams.forEach(t => N.teamById[t.id] = t);
}
const teamByAbbr = ab => N.teams.find(t => t.abbr === ab);

function loadRoster(id) {
  return N.rosters[id] ||= Promise.all([
    H.getJSON(`${NFL}/teams/${id}/roster`),
    H.getJSON(`${NFL}/teams/${id}/depthcharts`).catch(() => null),
    H.getJSON(`${NFL}/teams/${id}`).catch(() => null),
  ]).then(([r, dc, info]) => {
    const depth = {};
    for (const ch of dc?.depthchart || []) for (const [slot, pos] of Object.entries(ch.positions || {})) (pos.athletes || []).forEach((a, i) => {
      const s = slot.toUpperCase(), n = +(s.match(/\d+$/)?.[0] || 1);
      const rank = i * 10 + n;   // WR1 starter = 11, WR2 starter = 12, WR1 backup = 21
      if (!depth[a.id] || depth[a.id].rank > rank) depth[a.id] = { slot: s, rank, starter: i === 0 };
    });
    const players = [];
    for (const g of r.athletes || []) for (const a of g.items || []) {
      const pos = a.position?.abbreviation || '';
      players.push({ id: String(a.id), name: a.fullName || a.displayName, pos, posName: a.position?.displayName || pos, group: g.position,
        jersey: a.jersey, age: a.age, ht: a.displayHeight, wt: a.displayWeight, exp: a.experience?.years, college: a.college?.name,
        status: a.injuries?.[0]?.status || (g.position === 'injuredReserveOrOut' ? 'Injured Reserve' : g.position === 'suspended' ? 'Suspended' : ''),
        depth: depth[a.id] || null, teamId: String(id) });
    }
    players.sort((a, b) => (a.depth?.rank ?? 999) - (b.depth?.rank ?? 999));
    return { players, info: info?.team || null };
  }).catch(e => { delete N.rosters[id]; throw e; });
}

function parseLog(d) {
  const names = d.names || [];
  const byId = {};
  for (const st of d.seasonTypes || []) for (const c of st.categories || []) for (const e of c.events || []) {
    const g = byId[e.eventId] ||= { id: String(e.eventId), post: /post/i.test(st.displayName || '') };
    names.forEach((n, i) => { const x = parseFloat(String(e.stats?.[i] ?? '').replace(/,/g, '')); if (Number.isFinite(x)) g[n] = x; });
  }
  const games = Object.values(byId).map(g => {
    const m = d.events?.[g.id];
    if (!m) return null;
    return { ...g, date: new Date(m.gameDate), week: m.week, opp: m.opponent?.abbreviation, oppId: String(m.opponent?.id || ''),
      home: m.atVs !== '@', result: m.gameResult, score: m.score };
  }).filter(Boolean).sort((a, b) => b.date - a.date);
  return { games, cols: names };
}
// Current season's games; when he has fewer than 4, last season's are added for the "season" sample.
function loadLog(pid, season) {
  const key = season ? `${pid}|${season}` : String(pid);
  if (!N.logP[key]) N.logP[key] = H.getJSON(`${NFL_LOG}/${pid}/gamelog${season ? `?season=${season}` : ''}`)
    .then(parseLog).catch(() => ({ games: [], cols: [] })).then(l => (N.logs[key] = l));
  return N.logP[key];
}
const seasonYear = () => { const d = new Date(); return d.getMonth() < 6 ? d.getFullYear() - 1 : d.getFullYear(); };
async function loadForm(pid) {
  const cur = await loadLog(pid);
  if (cur.games.length >= 4) return { games: cur.games, sample: cur.games, cols: cur.cols };
  const prev = await loadLog(pid, seasonYear() - 1);
  return { games: cur.games, sample: [...cur.games, ...prev.games], cols: cur.cols.length ? cur.cols : prev.cols };
}

async function loadInjuries(fresh) {
  if (N.inj && !fresh && Date.now() - N.inj.at < 5 * 60 * 1000) return N.inj;
  const d = await H.getJSON(`${NFL}/injuries`);
  const rows = [], byId = {};
  for (const t of d.injuries || []) for (const i of t.injuries || []) {
    const a = i.athlete || {};
    const team = N.teams.find(x => x.id === String(t.id)) || N.teams.find(x => x.name === t.displayName);
    const id = String(a.links?.[0]?.href?.match(/\/id\/(\d+)/)?.[1] || a.id || '');
    const r = { id, name: a.displayName, pos: a.position?.abbreviation || '', team, status: i.status, type: i.details?.type || i.type?.description || '',
      detail: [i.details?.side, i.details?.location, i.details?.detail].filter(x => x && x !== 'Not Specified').join(' '),
      ret: i.details?.returnDate, comment: i.shortComment || i.longComment || '', date: i.date };
    if (/^active$/i.test(r.status || '')) continue;
    rows.push(r);
    if (id) byId[id] = r;
    byId['n:' + nflNorm(r.name) + '|' + (team?.id || '')] = r;
  }
  return (N.inj = { rows, byId, at: Date.now() });
}
const injOf = p => N.inj?.byId[p.id]?.status || N.inj?.byId['n:' + nflNorm(p.name) + '|' + p.teamId]?.status || (/^active$/i.test(p.status || '') ? '' : p.status) || '';

// Each team's defense: yards and points allowed per game (ESPN season totals).
async function loadDefense() {
  if (N.def) return N.def;
  await loadTeams();
  const per = (cats, cat, names) => {
    const c = (cats || []).find(x => x.name === cat);
    for (const n of names) { const s = c?.stats?.find(x => x.name === n); if (s) return s.perGameValue ?? s.value; }
    return NaN;
  };
  const out = {};
  await H.pool(N.teams, 8, async t => {
    const d = await H.getJSON(`${NFL}/teams/${t.id}/statistics`);
    const o = d.results?.opponent, own = d.results?.stats?.categories;
    const gp = per(own, 'general', ['gamesPlayed']) || 1;
    const fix = (x, total) => Number.isFinite(x) ? (x > total ? x / gp : x) : NaN;
    out[t.id] = {
      passY: fix(per(o, 'passing', ['netPassingYardsPerGame', 'netPassingYards', 'passingYards']), 600),
      rushY: fix(per(o, 'rushing', ['rushingYardsPerGame', 'rushingYards']), 400),
      pts: fix(per(o, 'scoring', ['totalPointsPerGame', 'totalPoints']), 80),
      ownPts: per(own, 'scoring', ['totalPointsPerGame']), ownPass: per(own, 'passing', ['netPassingYardsPerGame', 'passingYardsPerGame']),
      ownRush: per(own, 'rushing', ['rushingYardsPerGame']), ownYds: per(own, 'passing', ['yardsPerGame']),
      third: per(own, 'miscellaneous', ['thirdDownConvPct']), red: per(own, 'miscellaneous', ['redzoneTouchdownPct']),
      to: per(own, 'miscellaneous', ['turnOverDifferential']), sacks: per(own, 'defensive', ['sacks']), takeaways: per(own, 'miscellaneous', ['totalTakeaways']),
    };
  });
  const ids = Object.keys(out), mean = k => avg(ids.map(i => out[i]).filter(x => Number.isFinite(x[k])), x => x[k]);
  const lg = { passY: mean('passY'), rushY: mean('rushY'), pts: mean('pts') };
  const rank = k => [...ids].filter(i => Number.isFinite(out[i][k])).sort((a, b) => out[b][k] - out[a][k]).forEach((i, n) => out[i][k + 'Rank'] = n + 1);
  ['passY', 'rushY', 'pts'].forEach(rank);
  return (N.def = { teams: out, lg, n: ids.length });
}
function oppFactor(stat, oppId) {
  const s = NFL_STATS[stat], d = N.def?.teams[oppId], lg = N.def?.lg;
  if (!s?.def || !d || !lg) return 1;
  const r = s.def === 'both' ? (d.passY / lg.passY + d.rushY / lg.rushY) / 2 : s.def === 'pass' ? d.passY / lg.passY : s.def === 'rush' ? d.rushY / lg.rushY : d.pts / lg.pts;
  return Number.isFinite(r) ? Math.max(0.8, Math.min(1.2, 1 + 0.5 * (r - 1))) : 1;
}
function oppNote(stat, opp) {
  const s = NFL_STATS[stat], d = N.def?.teams[opp?.id];
  if (!s?.def || !d) return '';
  const k = s.def === 'rush' ? 'rushY' : s.def === 'pts' ? 'pts' : 'passY', what = { rushY: 'rushing yards', passY: 'passing yards', pts: 'points' }[k];
  const r = d[k + 'Rank'], n = N.def.n;
  if (!r) return '';
  return `${esc(opp.abbr)} allows the ${r <= n / 2 ? `${ord(r)} most` : `${ord(n + 1 - r)} fewest`} ${what}`;
}

// This week's games (or another week).
async function loadWeek(key = 'cur') {
  if (N.weeks[key] && Date.now() - N.weeks[key].at < 60 * 1000) return N.weeks[key];
  let url = `${NFL}/scoreboard`;
  if (key !== 'cur') { const [t, w] = key.split('-'); url += `?seasontype=${t}&week=${w}`; }
  const d = await H.getJSON(url);
  const wk = { at: Date.now(), events: d.events || [], week: d.week?.number, type: d.season?.type, year: d.season?.year,
    label: d.week?.text || (d.week?.number ? `Week ${d.week.number}` : 'This week') };
  N.weeks[key] = wk;
  if (key === 'cur') N.week = wk;
  return wk;
}
const sides = ev => { const c = ev.competitions[0]; return { c, away: c.competitors.find(x => x.homeAway === 'away'), home: c.competitors.find(x => x.homeAway === 'home') }; };
const evState = ev => ev.competitions?.[0]?.status?.type?.state || ev.status?.type?.state;

// ---------------------------------------------------------------- Island Luck (Kambi) NFL props
const IL_LADDER = [
  [/^(\d+)\+ Passing Yards By The Player - Including Overtime/i, 'PASS_YDS'], [/^(\d+)\+ Pass Completions By The Player - Including Overtime/i, 'CMP'],
  [/^(\d+)\+ Pass Attempts$/i, 'PASS_ATT'], [/^(\d+)\+ Touchdown Passes By The Player - Including Overtime/i, 'PASS_TD'],
  [/^(\d+)\+ Rushing Yards By The Player - Including Overtime/i, 'RUSH_YDS'], [/^(\d+)\+ Rush Attempts By The Player - Including Overtime/i, 'RUSH_ATT'],
  [/^(\d+)\+ Receiving Yards By The Player - Including Overtime/i, 'REC_YDS'], [/^(\d+)\+ Receptions By The Player - Including Overtime/i, 'REC'],
  [/^(\d+)\+ Rushing & Receiving Yards By The Player - Including Overtime/i, 'RR_YDS'], [/^(\d+)\+ Passing & Rushing Yards By The Player - Including Overtime/i, 'PR_YDS'],
  [/^(\d+)\+ Touchdown To Be Scored By The Player - Including Overtime/i, 'TD'],
];
const IL_OVER = [
  [/^Total Passing Yards by the Player - Including Overtime/i, 'PASS_YDS'], [/^Total Pass Completions by the Player - Including Overtime/i, 'CMP'],
  [/^Total Pass Attempts$/i, 'PASS_ATT'], [/^Total Touchdown Passes Thrown by the Player - Including Overtime/i, 'PASS_TD'],
  [/^Total Interceptions Thrown by the Player - Including Overtime/i, 'INT'], [/^Total Rushing Yards by the Player - Including Overtime/i, 'RUSH_YDS'],
  [/^Total Rushing Attempts by the Player - Including Overtime/i, 'RUSH_ATT'], [/^Total Receiving Yards by the Player - Including Overtime/i, 'REC_YDS'],
  [/^Total Receptions by the Player - Including Overtime/i, 'REC'], [/^Total Rushing & Receiving Yards by the Player - Including Overtime/i, 'RR_YDS'],
  [/^Total Passing & Rushing Yards by the Player - Including Overtime/i, 'PR_YDS'],
];
const ilTeam = name => { const nick = String(name || '').replace(/^\S+\s+/, '').toLowerCase(); return N.teams.find(t => t.nick?.toLowerCase() === nick || t.name.toLowerCase().endsWith(' ' + nick)); };
const ilUS = s => /^[+-]/.test(String(s)) ? String(s) : '+' + s;
const ilName = s => nflNorm(/,/.test(s) ? s.split(',').reverse().join(' ') : s);
async function loadIslandLuck(events) {
  try {
    const l = await H.getJSON(`${IL_BASE}/listView/american_football/nfl/all/all/matches.json?${IL_Q}&useCombined=true`);
    const games = {};
    for (const { event: e } of l.events || []) {
      const a = ilTeam(e.awayName), h = ilTeam(e.homeName);
      const ev = events.find(x => { const s = sides(x); return s.away?.team?.id === a?.id && s.home?.team?.id === h?.id; });
      if (ev) games[ev.id] = { ilId: e.id, players: {} };
    }
    await H.pool(Object.entries(games), 4, async ([, g]) => {
      const d = await H.getJSON(`${IL_BASE}/betoffer/event/${g.ilId}.json?${IL_Q}&includeParticipants=true`);
      for (const bo of d.betOffers || []) {
        const label = bo.criterion?.label || '';
        let stat = null, line = null, out = null;
        const lad = IL_LADDER.find(([re]) => re.test(label));
        if (lad) { stat = lad[1]; line = +label.match(lad[0])[1] - 0.5; out = (bo.outcomes || []).find(o => o.type === 'OT_YES'); }
        else if (/^Touchdown Scorer$/i.test(label)) {
          for (const o of bo.outcomes || []) if (o.type === 'OT_YES' && o.participant && o.status !== 'SUSPENDED')
            ((g.players[ilName(o.participant)] ||= {}).TD ||= {})[0.5] = { dec: o.odds / 1000, us: ilUS(o.oddsAmerican) };
          continue;
        } else {
          const ou = IL_OVER.find(([re]) => re.test(label));
          if (ou) { stat = ou[1]; out = (bo.outcomes || []).find(o => o.type === 'OT_OVER'); line = out ? out.line / 1000 : null; }
        }
        if (!stat || !out || line == null || !out.participant || out.status === 'SUSPENDED') continue;
        ((g.players[ilName(out.participant)] ||= {})[stat] ||= {})[line] = { dec: out.odds / 1000, us: ilUS(out.oddsAmerican) };
      }
    });
    return { at: Date.now(), games };
  } catch (e) { return { at: Date.now(), games: {}, error: e.message || String(e) }; }
}

// ---------------------------------------------------------------- rating (same model as the NBA side)
function rateLine(games, sample, f, line, factor = 1, side = 'over') {
  const hit = g => side === 'over' ? f(g) * factor > line : f(g) * factor < line;
  const w = arr => { const h = arr.filter(hit).length; return { hits: h, n: arr.length, p: (h + 0.5) / (arr.length + 1) }; };
  const r5 = w(games.slice(0, 5)), r10 = w(games.slice(0, 10)), rs = w(sample);
  const p = games.length >= 5 ? 0.3 * r5.p + 0.3 * r10.p + 0.4 * rs.p : rs.p;
  return { r5, r10, rs, p };
}
// Usage drop: last 3 games' targets / carries well below his season rate.
function usageDrop(games, stat) {
  const k = ['REC', 'REC_YDS'].includes(stat) ? 'receivingTargets' : ['RUSH_YDS', 'RUSH_ATT'].includes(stat) ? 'rushingAttempts' : null;
  if (!k || games.length < 5) return false;
  return avg(games.slice(0, 3), g => v(g, k)) < 0.7 * avg(games, g => v(g, k));
}
function rateLeg(form, stat, line, opp, status, side = 'over') {
  const f = NFL_STATS[stat].f, factor = oppFactor(stat, opp?.id);
  const r = rateLine(form.games, form.sample, f, line, factor, side);
  // Each step is recorded (with the running chance after it) for the "What moved the rating" breakdown.
  const steps = [{ k: 'hit', after: factor === 1 ? r.p : rateLine(form.games, form.sample, f, line, 1, side).p }];
  if (factor !== 1) steps.push({ k: 'opp', after: r.p, factor });
  let p = r.p;
  const risk = side === 'over' ? injRisk(status) : 1;
  if (risk < 1) { p *= risk; steps.push({ k: 'inj', after: p }); }
  if (usageDrop(form.games, stat) && side === 'over') { p -= 0.05; steps.push({ k: 'use', after: p }); }
  const pModel = Math.max(0.01, Math.min(0.97, p));
  if (pModel !== p) steps.push({ k: 'cap', after: pModel });
  return { ...r, pModel, avgS: avg(form.sample, f), avg5: avg(form.games.slice(0, 5), f), factor, steps };
}
const niceLine = (x, step) => step >= 5 ? Math.max(4.5, Math.round(x / 5) * 5 - 0.5) : Math.max(0.5, Math.round(x) - 0.5);

// ---------------------------------------------------------------- init + tab routing
// My Sheets grading: a followed leg's stat from his game log (fresh read), or null if he isn't in that game.
export async function nflGrade(l) {
  const g = parseLog(await H.getJSON(`${NFL_LOG}/${l.pid}/gamelog`)).games.find(x => x.id === String(l.ev));
  return g ? NFL_STATS[l.stat].f(g) : null;
}

export function initNfl(helpers) {
  H = helpers; ({ $, $$, esc, fmt1 } = H);
  $('#nfl-wk-prev').onclick = () => shiftWeek(-1);
  $('#nfl-wk-next').onclick = () => shiftWeek(1);
  $('#nfl-wk-cur').onclick = () => { N.weekKey = 'cur'; renderGamesTab(); };
  $('#nflpl-team').onchange = () => fillPlayers($('#nflpl-team').value);
  $('#nflpl-player').onchange = () => { N.plStat = null; N.plLine = null; renderPlayer(); };
  $$('#nflpl-n button').forEach(b => b.onclick = () => { N.plN = +b.dataset.n; $$('#nflpl-n button').forEach(x => x.classList.toggle('on', x === b)); renderPlayer(); });
  $('#nflh2h-go').onclick = runH2H;
  $('#nflpvt-team').onchange = () => fillPvtPlayers();
  $('#nflpvt-go').onclick = runPvt;
  $('#nflinj-refresh').onclick = () => renderInjuries(true);
  $('#nflinj-team').onchange = $('#nflinj-search').oninput = () => renderInjuries();
  $('#nfl-spots-scan').onclick = scanSpots;
  initPb(); initCk();
}
export function nflOnTab(name) {
  const go = async fn => { try { await loadTeams(); fillTeamSelects(); fn(); } catch (e) { $(`#tab-${name} .nfl-out`)?.insertAdjacentHTML('afterbegin', H.errBox(e)); } };
  if (name === 'nfl-home') go(renderHome);
  if (name === 'nfl-game') go(renderGamesTab);
  if (name === 'nfl-teams') go(renderTeamGrid);
  if (name === 'nfl-player') go(() => { if (!$('#nflpl-team').value) $('#nfl-player-view').innerHTML = '<p class="empty">Pick a team and a player to see every game this season.</p>'; });
  if (name === 'nfl-h2h') go(() => { });
  if (name === 'nfl-pvt') go(() => { if (!$('#nflpvt-player').options.length) fillPvtPlayers(); });
  if (name === 'nfl-injuries') go(() => renderInjuries());
  if (name === 'nfl-parlay') go(renderPbGames);
  if (name === 'nfl-check') go(() => { });
}
// For the shared slip: NFL legs are graded with NFL game logs.
export const nflSlip = {
  load: pid => loadLog(pid),
  games: pid => N.logs[String(pid)]?.games || [],
  f: stat => NFL_STATS[stat]?.f,
  short: stat => NFL_STATS[stat]?.short || stat,
};

let filled = false;
function fillTeamSelects() {
  if (filled) return; filled = true;
  $('#nflpl-team').innerHTML = teamOptions('', 'Pick a team');
  $('#nflh2h-a').innerHTML = teamOptions(N.teams[0]?.id);
  $('#nflh2h-b').innerHTML = teamOptions(N.teams[1]?.id);
  $('#nflpvt-team').innerHTML = teamOptions(N.teams[0]?.id);
  $('#nflpvt-opp').innerHTML = teamOptions(N.teams[1]?.id);
  $('#nflinj-team').innerHTML = teamOptions('', 'All teams');
}

// ---------------------------------------------------------------- HOME + GAMES
function gameCard(ev, sel) {
  const { c, away, home } = sides(ev), st = c.status?.type || {};
  const live = st.state === 'in', done = st.state === 'post';
  const when = st.state === 'pre' ? fmtWhen(ev.date) : esc(st.shortDetail || st.detail || '');
  const odds = c.odds?.[0];
  const row = t => `<div class="gs-team ${done && !t.winner ? 'lost' : ''}"><img src="${t.team.logo}" alt=""><b>${esc(t.team.abbreviation)}</b>
      <span class="muted">${esc(t.records?.[0]?.summary || '')}</span>
      <span class="gs-score ${done && t.winner ? 'won' : ''}">${st.state === 'pre' ? '' : esc(t.score)}</span></div>`;
  return `<button class="game-card ${live ? 'live' : ''} ${sel ? 'sel' : ''}" data-nflev="${ev.id}">
    <div class="gs-when">${live ? '<span class="live-dot"></span>' : ''}${when}</div>
    ${row(away)}${row(home)}
    ${odds?.details ? `<div class="gs-odds muted">${esc(odds.details)}${odds.overUnder ? ` · O/U ${esc(odds.overUnder)}` : ''}</div>` : ''}
  </button>`;
}
async function renderHome() {
  $('#nfl-hero-date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const box = $('#nfl-home-games');
  if (!N.week) box.innerHTML = H.loading("Loading this week's games…");
  try {
    const wk = await loadWeek('cur');
    $('#nfl-games-sub').textContent = `${wk.label} · ${wk.events.length} games · click one for the matchup`;
    box.innerHTML = wk.events.map(ev => gameCard(ev)).join('') || '<p class="empty">No NFL games this week.</p>';
    $$('#nfl-home-games [data-nflev]').forEach(b => b.onclick = () => { H.showTab('nfl-game'); openGame(b.dataset.nflev); });
  } catch (e) { box.innerHTML = H.errBox(e); }
  if (!N.news) {
    $('#nfl-home-news').innerHTML = H.loading('Loading the latest NFL news…');
    try {
      const d = await H.getJSON(`${NFL}/news?limit=30`);
      N.news = (d.articles || []).filter(a => a.headline).sort((a, b) => new Date(b.published) - new Date(a.published));
    } catch (e) { $('#nfl-home-news').innerHTML = H.errBox(e); return; }
  }
  const [top, ...rest] = N.news;
  const card = (a, big) => `<button class="news-card ${big ? 'big' : ''}" data-id="${a.id}">
      ${H.newsImg(a) ? `<div class="news-img" style="background-image:url('${esc(H.newsImg(a))}')"></div>` : '<div class="news-img none"></div>'}
      <div class="news-body"><div class="news-meta"><span class="kind k-${esc(a.type)}">${H.newsKind(a)}</span> ${H.ago(a.published)}${a.byline ? ` · ${esc(a.byline)}` : ''}</div>
        <h3>${esc(a.headline)}</h3>${big || a.description ? `<p>${esc(a.description || '')}</p>` : ''}</div></button>`;
  $('#nfl-home-news').innerHTML = top ? card(top, true) + `<div class="news-grid">${rest.map(a => card(a)).join('')}</div>
    <p class="muted news-foot">News from ESPN.</p>` : '<p class="empty">No stories right now.</p>';
  $$('#nfl-home-news .news-card').forEach(b => b.onclick = () => H.openArticle(N.news.find(a => String(a.id) === b.dataset.id)));
}

function shiftWeek(d) {
  const base = N.weeks[N.weekKey || 'cur'] || N.week;
  if (!base) return;
  let t = base.type, w = base.week + d;
  if (t === 2 && w > 18) { t = 3; w = 1; } else if (t === 3 && w < 1) { t = 2; w = 18; } else if (w < 1) w = 1;
  N.weekKey = `${t}-${w}`;
  renderGamesTab();
}
async function renderGamesTab() {
  const list = $('#nfl-game-list');
  list.innerHTML = H.loading('Loading the games…');
  try {
    const wk = await loadWeek(N.weekKey || 'cur');
    $('#nfl-wk-label').textContent = wk.label + (N.weekKey && N.weekKey !== 'cur' ? '' : ' (this week)');
    list.innerHTML = wk.events.map(ev => gameCard(ev, ev.id === N.gameId)).join('') || '<p class="empty">No games that week.</p>';
    $$('#nfl-game-list [data-nflev]').forEach(b => b.onclick = () => openGame(b.dataset.nflev));
  } catch (e) { list.innerHTML = H.errBox(e); }
}

// One game: team comparison, every key player's recent form by position, injuries.
async function openGame(evId) {
  N.gameId = evId;
  $$('#nfl-game-list [data-nflev]').forEach(b => b.classList.toggle('sel', b.dataset.nflev === evId));
  const view = $('#nfl-game-view');
  view.innerHTML = H.loading('Loading the matchup…');
  try {
    const ev = Object.values(N.weeks).flatMap(w => w.events).find(e => e.id === evId) || (await loadWeek('cur')).events.find(e => e.id === evId);
    const { c, away, home } = sides(ev);
    const A = N.teamById[away.team.id], Hm = N.teamById[home.team.id];
    const [ra, rh, def] = await Promise.all([loadRoster(A.id), loadRoster(Hm.id), loadDefense().catch(() => null), loadInjuries().catch(() => null)]);
    const st = c.status?.type || {}, odds = c.odds?.[0];
    const da = def?.teams[A.id], dh = def?.teams[Hm.id];
    const cmp = (label, a, h, hiGood = true, f = fmt1) => {
      const better = !Number.isFinite(a) || !Number.isFinite(h) || a === h ? 0 : (a > h) === hiGood ? 1 : 2;
      return `<tr><td class="${better === 1 ? 'win' : ''}">${f(a)}</td><td class="l muted">${label}</td><td class="${better === 2 ? 'win' : ''}">${f(h)}</td></tr>`;
    };
    const head = `<div class="nfl-mu-head">
        <div class="nfl-mu-team" style="--tc:${A.color}"><img src="${A.logo}" alt=""><b>${esc(A.name)}</b><span class="muted">${esc(away.records?.[0]?.summary || '')}</span></div>
        <div class="nfl-mu-mid"><div class="nfl-mu-score">${st.state === 'pre' ? '@' : `${esc(away.score)} – ${esc(home.score)}`}</div>
          <div class="muted">${st.state === 'pre' ? fmtWhen(ev.date) : esc(st.detail || '')}</div>
          ${odds?.details ? `<div class="muted">${esc(odds.details)}${odds.overUnder ? ` · O/U ${esc(odds.overUnder)}` : ''}</div>` : ''}
          ${c.venue?.fullName ? `<div class="muted">${esc(c.venue.fullName)}</div>` : ''}
</div>
        <div class="nfl-mu-team" style="--tc:${Hm.color}"><img src="${Hm.logo}" alt=""><b>${esc(Hm.name)}</b><span class="muted">${esc(home.records?.[0]?.summary || '')}</span></div></div>`;
    const comp = da && dh ? `<h3 class="section-title">Team comparison <span class="muted">(season, per game)</span></h3>
      <div class="table-wrap nfl-cmp"><table><thead><tr><th>${esc(A.abbr)}</th><th class="l"></th><th>${esc(Hm.abbr)}</th></tr></thead><tbody>
        ${cmp('Points scored', da.ownPts, dh.ownPts)}${cmp('Points allowed', da.pts, dh.pts, false)}
        ${cmp('Total yards', da.ownYds, dh.ownYds)}${cmp('Passing yards', da.ownPass, dh.ownPass)}${cmp('Rushing yards', da.ownRush, dh.ownRush)}
        ${cmp('Pass yards allowed', da.passY, dh.passY, false)}${cmp('Rush yards allowed', da.rushY, dh.rushY, false)}
        ${cmp('3rd-down conversion %', da.third, dh.third)}${cmp('Red-zone TD %', da.red, dh.red)}
        ${cmp('Turnover differential', da.to, dh.to, true, x => Number.isFinite(x) ? (x > 0 ? '+' : '') + x : '–')}
        ${cmp('Sacks', da.sacks, dh.sacks, true, x => Number.isFinite(x) ? String(x) : '–')}</tbody></table></div>
      <p class="muted">${[[A, Hm], [Hm, A]].map(([t, o]) => `${esc(t.abbr)} offense vs ${oppNote('PASS_YDS', o)} and ${oppNote('RUSH_YDS', o).replace(/^\S+ allows the /, 'the ')}.`).join(' ')}</p>` : '';
    view.innerHTML = head + comp + `<div class="gp-filter" id="nfl-gp-filter"></div>
      <div class="nfl-gp-cols"><div id="nfl-gp-a"></div><div id="nfl-gp-h"></div></div>
      <h3 class="section-title">Injuries</h3><div class="nfl-gp-inj" id="nfl-gp-inj"></div>`;
    const draw = () => {
      $('#nfl-gp-filter').innerHTML = `<span class="muted">Show:</span> ${GP_POS.map(([k, l]) => `<label class="chip gp-pos ${N.gpPos.has(k) ? 'on' : ''}"><input type="checkbox" data-pos="${k}" ${N.gpPos.has(k) ? 'checked' : ''}> ${l}</label>`).join('')}`;
      $$('#nfl-gp-filter input').forEach(i => i.onchange = () => { i.checked ? N.gpPos.add(i.dataset.pos) : N.gpPos.delete(i.dataset.pos); draw(); });
      gameSide($('#nfl-gp-a'), A, Hm, ra);
      gameSide($('#nfl-gp-h'), Hm, A, rh);
    };
    draw();
    const injRows = (N.inj?.rows || []).filter(r => r.team && (r.team.id === A.id || r.team.id === Hm.id));
    $('#nfl-gp-inj').innerHTML = injRows.length ? injTable(injRows) : '<p class="muted">Nobody listed for either team.</p>';
  } catch (e) { view.innerHTML = H.errBox(e); }
}
// One team's side of a game: players at the chosen positions with their last-5 averages.
function gameSide(box, T, Opp, roster) {
  const groups = GP_POS.filter(([k]) => N.gpPos.has(k));
  const pick = k => roster.players.filter(p => posGroup(p.pos) === k && (k === 'DEF' ? p.depth?.starter : (p.depth && p.depth.rank < (k === 'WR' ? 30 : 30))) && p.group !== 'practiceSquad')
    .slice(0, k === 'DEF' ? 11 : k === 'WR' ? 5 : k === 'K' ? 1 : 3);
  const players = groups.flatMap(([k]) => pick(k).map(p => ({ p, k })));
  const render = () => {
    box.innerHTML = `<div class="nfl-side-head" style="--tc:${T.color}"><img src="${T.logo}" alt=""><b>${esc(T.name)}</b></div>` + groups.map(([k, label]) => {
      const list = players.filter(x => x.k === k);
      if (!list.length) return '';
      const stats = POS_STATS[k];
      return `<div class="table-wrap"><table class="nfl-gp"><thead><tr><th class="l">${label}</th>${stats.map(s => `<th>${NFL_STATS[s].short}</th>`).join('')}</tr></thead><tbody>
        ${list.map(({ p }) => {
          const l = N.logs[p.id], g = l?.games.slice(0, 5), st = injOf(p);
          return `<tr class="${isOutStatus(st) ? 'nfl-out-row' : ''}"><td class="l"><button class="link" data-nflpl="${p.id}" data-team="${T.id}">${esc(p.name)}</button>
            <span class="muted">${esc(p.pos)}${p.depth?.starter ? ' · starter' : ''}</span> ${injBadge(st)}</td>
            ${stats.map(s => `<td data-l="${NFL_STATS[s].short}">${!l ? '…' : g.length ? fmt1(avg(g, NFL_STATS[s].f)) : '–'}</td>`).join('')}</tr>`;
        }).join('')}</tbody></table></div>`;
    }).join('') + `<p class="muted">Last 5 games, per game. ${oppNote('PASS_YDS', Opp)}; ${oppNote('RUSH_YDS', Opp).replace(/^\S+ allows the /, '')}.</p>`;
    $$('[data-nflpl]', box).forEach(b => b.onclick = () => openPlayer(b.dataset.team, b.dataset.nflpl));
  };
  render();
  H.pool(players.filter(x => !N.logs[x.p.id]), 6, x => loadLog(x.p.id).then(render));
}

// ---------------------------------------------------------------- TEAMS & ROSTERS
function renderTeamGrid() {
  $('#nfl-roster-view').classList.add('hidden');
  $('#nfl-team-grid').classList.remove('hidden');
  $('#nfl-team-grid').innerHTML = N.teams.map(t => `<button class="team-card" style="--tc:${t.color}" data-team="${t.id}">
      <img src="${t.logo}" alt="" loading="lazy"><div><div class="nm">${esc(t.name)}</div><div class="ab">${t.abbr}</div></div></button>`).join('');
  $$('#nfl-team-grid .team-card').forEach(b => b.onclick = () => openRoster(b.dataset.team));
}
async function openRoster(id) {
  const t = N.teamById[id], view = $('#nfl-roster-view');
  $('#nfl-team-grid').classList.add('hidden'); view.classList.remove('hidden');
  view.innerHTML = H.loading(`Loading the ${t.name} roster…`);
  try {
    const [{ players, info }] = await Promise.all([loadRoster(id), loadInjuries().catch(() => null)]);
    const card = p => `<button class="p-card" data-player="${p.id}">
        <img src="${headshot(p.id)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
        <div><div class="pn">${p.depth?.starter ? '<span class="star" title="Depth-chart starter">★</span>' : ''}${esc(p.name)} ${injBadge(injOf(p))}</div>
        <div class="ps">${esc(p.pos)} · #${esc(p.jersey ?? '–')} · ${esc(p.ht || '')} · ${esc(p.wt || '')}${p.age ? ` · age ${p.age}` : ''}${p.college ? ` · ${esc(p.college)}` : ''}</div></div></button>`;
    const GROUPS = [['offense', 'Offense'], ['defense', 'Defense'], ['specialTeam', 'Special teams'], ['injuredReserveOrOut', 'Injured reserve / out'], ['suspended', 'Suspended'], ['practiceSquad', 'Practice squad']];
    view.innerHTML = `<div class="roster-head" style="--tc:${t.color}"><img src="${t.logo}" alt="">
        <div><h2>${esc(t.name)}</h2><div class="meta">${info ? `${esc(info.recordSummary || '')} · ${esc(info.standingSummary || '')} · ` : ''}${players.length} players</div></div>
        <div class="actions"><button class="btn ghost" id="nflr-back">← All teams</button><button class="btn ghost" id="nflr-h2h">Head-to-head</button><button class="btn ghost" id="nflr-inj">Injuries</button></div></div>
      ${GROUPS.map(([g, label]) => { const list = players.filter(p => p.group === g); return list.length ? `<h3 class="section-title">${label} <span class="muted">${list.length}</span></h3>
        <div class="nfl-roster-grid">${list.map(card).join('')}</div>` : ''; }).join('')}
      <p class="muted"><span class="star">★</span> Depth-chart starter. Click a player to see every game this season.</p>`;
    $('#nflr-back').onclick = renderTeamGrid;
    $('#nflr-h2h').onclick = () => { $('#nflh2h-a').value = id; H.showTab('nfl-h2h'); };
    $('#nflr-inj').onclick = () => { $('#nflinj-team').value = id; H.showTab('nfl-injuries'); };
    $$('#nfl-roster-view .p-card').forEach(b => b.onclick = () => openPlayer(id, b.dataset.player));
  } catch (e) { view.innerHTML = H.errBox(e); }
}

// ---------------------------------------------------------------- PLAYER FORM
async function fillPlayers(teamId, pick) {
  const sel = $('#nflpl-player');
  if (!teamId) { sel.innerHTML = '<option value="">Pick a team first</option>'; return; }
  sel.innerHTML = '<option>Loading…</option>';
  const { players } = await loadRoster(teamId);
  const order = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];
  const list = players.filter(p => p.group !== 'practiceSquad').sort((a, b) => order.indexOf(posGroup(a.pos)) - order.indexOf(posGroup(b.pos)) || (a.depth?.rank ?? 999) - (b.depth?.rank ?? 999));
  sel.innerHTML = '<option value="">Pick a player</option>' + order.map(g => {
    const l = list.filter(p => posGroup(p.pos) === g);
    return l.length ? `<optgroup label="${GP_POS.find(x => x[0] === g)[1]}">${l.map(p => `<option value="${p.id}">${esc(p.name)} (${esc(p.pos)})</option>`).join('')}</optgroup>` : '';
  }).join('');
  if (pick) { sel.value = pick; renderPlayer(); }
}
async function openPlayer(teamId, pid) {
  H.showTab('nfl-player');
  await loadTeams(); fillTeamSelects();
  $('#nflpl-team').value = teamId;
  N.plStat = null; N.plLine = null;
  await fillPlayers(teamId, pid);
}
async function renderPlayer() {
  const teamId = $('#nflpl-team').value, pid = $('#nflpl-player').value, view = $('#nfl-player-view');
  if (!pid) return;
  view.innerHTML = H.loading('Loading his game log…');
  try {
    const [{ players }, form, wk] = await Promise.all([loadRoster(teamId), loadForm(pid), loadWeek('cur').catch(() => null), loadInjuries().catch(() => null), loadDefense().catch(() => null)]);
    if ($('#nflpl-player').value !== pid) return;
    const p = players.find(x => x.id === pid), T = N.teamById[teamId];
    const stats = statsFor(p.pos);
    N.plStat ||= stats[0];
    const S1 = NFL_STATS[N.plStat], games = form.games, n = N.plN === 99 ? games.length : N.plN, recent = games.slice(0, n);
    const next = wk?.events.find(e => { const s = sides(e); return s.away.team.id === teamId || s.home.team.id === teamId; });
    const opp = next ? N.teamById[(sides(next).away.team.id === teamId ? sides(next).home : sides(next).away).team.id] : null;
    if (N.plLine == null) N.plLine = niceLine(avg(form.sample, S1.f) || S1.min, S1.step);
    const r = rateLeg(form, N.plStat, N.plLine, opp, injOf(p));
    const cols = form.cols.filter(c => recent.some(g => g[c] != null));
    view.innerHTML = `<div class="nfl-pl-head">${avatar(p.id, p.name)}<div><h2>${esc(p.name)} ${injBadge(injOf(p))}</h2>
        <div class="muted">${esc(p.posName)} · ${esc(T.name)} · #${esc(p.jersey ?? '–')}${p.age ? ` · age ${p.age}` : ''}${p.exp != null ? ` · ${p.exp ? p.exp + ' yrs exp' : 'rookie'}` : ''}${p.college ? ` · ${esc(p.college)}` : ''}</div>
        ${next ? `<div class="muted">This week: ${sides(next).home.team.id === teamId ? 'vs' : '@'} ${esc(opp.name)} · ${fmtWhen(next.date)}${oppNote(N.plStat, opp) ? ` · ${oppNote(N.plStat, opp)}` : ''}</div>` : '<div class="muted">No game this week (bye).</div>'}</div></div>
      <div class="nfl-avg-cards">${stats.map(s => `<div class="nfl-avg ${s === N.plStat ? 'on' : ''}" data-stat="${s}"><span>${NFL_STATS[s].short}</span>
        <b>${fmt1(avg(recent, NFL_STATS[s].f))}</b><small class="muted">season ${fmt1(avg(games, NFL_STATS[s].f))}</small></div>`).join('')}</div>
      <div class="controls nfl-line"><label>Prop line <input id="nflpl-line" type="number" step="0.5" min="0" value="${N.plLine}"></label>
        <b>${esc(S1.name)}</b>
        <span>Over in <b>${recent.filter(g => S1.f(g) > N.plLine).length}/${recent.length}</b> of the last ${recent.length} · season ${r.rs.hits}/${r.rs.n}</span>
        ${H.ring(Math.round(r.pModel * 100))}
        <button class="btn ghost sm" id="nflpl-over">+ Over to slip</button><button class="btn ghost sm" id="nflpl-under">+ Under to slip</button></div>
      ${H.spark(games, S1.f, N.plLine, 'over')}
      ${games.length < 4 ? '<p class="muted">Few games this season, so the "season" numbers also use last season\'s games.</p>' : ''}
      <div class="table-wrap"><table><thead><tr><th class="l">Date</th><th class="l">Opp</th><th>Result</th>${cols.map(c => `<th>${esc(COL[c] || c)}</th>`).join('')}</tr></thead><tbody>
        ${recent.map(g => `<tr><td class="l">${fmtDate(g.date)}${g.week ? ` <span class="muted">wk ${g.week}</span>` : ''}</td><td class="l">${g.home ? 'vs' : '@'} ${esc(g.opp)}</td>
          <td class="${g.result === 'W' ? 'win' : g.result === 'L' ? 'loss' : ''}">${esc(g.result || '')} ${esc(g.score || '')}</td>
          ${cols.map(c => `<td>${g[c] ?? '–'}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length + 3}" class="muted">No games logged this season.</td></tr>`}</tbody></table></div>
      <p class="muted">Rating ring = his chance of clearing the line: last 5 (30%), last 10 (30%) and season (40%) hit rates, adjusted for this week's opponent and injury status.</p>`;
    $$('#nfl-player-view .nfl-avg').forEach(b => b.onclick = () => { N.plStat = b.dataset.stat; N.plLine = null; renderPlayer(); });
    $('#nflpl-line').onchange = () => { N.plLine = Math.max(0, parseFloat($('#nflpl-line').value) || 0); renderPlayer(); };
    const add = side => H.Slip.add({ sport: 'nfl', playerId: pid, name: p.name, team: T.abbr, stat: N.plStat, line: N.plLine, side });
    $('#nflpl-over').onclick = () => add('over'); $('#nflpl-under').onclick = () => add('under');
  } catch (e) { view.innerHTML = H.errBox(e); }
}

// ---------------------------------------------------------------- HEAD-TO-HEAD (past meetings, last few seasons)
async function runH2H() {
  const a = $('#nflh2h-a').value, b = $('#nflh2h-b').value, nS = +$('#nflh2h-seasons').value, view = $('#nfl-h2h-view');
  if (a === b) { view.innerHTML = '<p class="empty">Pick two different teams.</p>'; return; }
  const A = N.teamById[a], B = N.teamById[b];
  view.innerHTML = H.loading(`Finding every ${A.abbr} vs ${B.abbr} game…`);
  try {
    const yrs = Array.from({ length: nS }, (_, i) => seasonYear() - i);
    const scheds = await Promise.all(yrs.map(y => H.getJSON(`${NFL}/teams/${a}/schedule?season=${y}`).catch(() => ({ events: [] }))));
    const all = scheds.flatMap(s => s.events || []).filter(e => e.competitions?.[0]?.competitors?.some(c => c.team?.id === b));
    const played = all.filter(e => e.competitions[0].status?.type?.completed).sort((x, y) => new Date(y.date) - new Date(x.date));
    const upcoming = all.filter(e => !e.competitions[0].status?.type?.completed);
    if (!played.length) { view.innerHTML = `<p class="empty">${esc(A.name)} and ${esc(B.name)} haven't met in the last ${nS} season${nS > 1 ? 's' : ''}.</p>`; return; }
    const sums = await Promise.all(played.map(e => H.getJSON(`${NFL}/summary?event=${e.id}`).catch(() => null)));
    const tstat = (sum, tid, name) => { const t = sum?.boxscore?.teams?.find(x => String(x.team.id) === tid); const s = t?.statistics?.find(x => x.name === name); return s ? parseFloat(String(s.displayValue).replace(/,/g, '')) : NaN; };
    const leader = (sum, tid, cat, keyI) => {
      const t = sum?.boxscore?.players?.find(x => String(x.team.id) === tid), c = t?.statistics?.find(x => x.name === cat);
      const best = (c?.athletes || []).map(x => ({ n: x.athlete.displayName, s: x.stats })).sort((p, q) => (parseFloat(q.s[keyI]) || 0) - (parseFloat(p.s[keyI]) || 0))[0];
      return best ? `${esc(best.n)} ${esc(best.s[keyI])}` : '–';
    };
    const score = (e, tid) => +(e.competitions[0].competitors.find(c => c.team.id === tid)?.score?.value ?? e.competitions[0].competitors.find(c => c.team.id === tid)?.score) || 0;
    const wins = played.filter(e => score(e, a) > score(e, b)).length;
    const ROWS = [['totalYards', 'Total yards'], ['netPassingYards', 'Passing yards'], ['rushingYards', 'Rushing yards'], ['turnovers', 'Turnovers'], ['firstDowns', 'First downs']];
    view.innerHTML = `<div class="h2h-sum"><b>${esc(A.abbr)} ${wins}–${played.length - wins} ${esc(B.abbr)}</b> <span class="muted">in their last ${played.length} meeting${played.length > 1 ? 's' : ''}
        · average score ${fmt1(avg(played, e => score(e, a)))}–${fmt1(avg(played, e => score(e, b)))}</span>
        ${upcoming.length ? `<div class="muted">Next meeting: ${fmtWhen(upcoming[0].date)}</div>` : ''}</div>
      ${played.map((e, i) => { const s = sums[i]; return `<div class="pb-card nfl-meet"><div class="tk-head"><div><div class="tk-kicker">${fmtDate(e.date)} · ${esc(e.seasonType?.name || '')}</div>
          <div class="tk-title">${esc(A.abbr)} ${score(e, a)} – ${score(e, b)} ${esc(B.abbr)}</div></div></div>
        <div class="table-wrap"><table><thead><tr><th class="l"></th><th>${esc(A.abbr)}</th><th>${esc(B.abbr)}</th></tr></thead><tbody>
          ${ROWS.map(([k, l]) => `<tr><td class="l muted">${l}</td><td>${fmt1(tstat(s, a, k)).replace('.0', '')}</td><td>${fmt1(tstat(s, b, k)).replace('.0', '')}</td></tr>`).join('')}
          <tr><td class="l muted">Top passer</td><td>${leader(s, a, 'passing', 1)}</td><td>${leader(s, b, 'passing', 1)}</td></tr>
          <tr><td class="l muted">Top rusher</td><td>${leader(s, a, 'rushing', 1)}</td><td>${leader(s, b, 'rushing', 1)}</td></tr>
          <tr><td class="l muted">Top receiver</td><td>${leader(s, a, 'receiving', 1)}</td><td>${leader(s, b, 'receiving', 1)}</td></tr></tbody></table></div></div>`; }).join('')}
      <p class="muted">Leaders show yards. Box scores from ESPN.</p>`;
  } catch (e) { view.innerHTML = H.errBox(e); }
}

// ---------------------------------------------------------------- PLAYER VS TEAM
async function fillPvtPlayers() {
  const tid = $('#nflpvt-team').value, sel = $('#nflpvt-player');
  if (!tid) return;
  const { players } = await loadRoster(tid);
  sel.innerHTML = players.filter(p => ['QB', 'RB', 'WR', 'TE', 'K'].includes(posGroup(p.pos)) && p.group !== 'practiceSquad')
    .sort((x, y) => ['QB', 'RB', 'WR', 'TE', 'K'].indexOf(posGroup(x.pos)) - ['QB', 'RB', 'WR', 'TE', 'K'].indexOf(posGroup(y.pos)) || (x.depth?.rank ?? 999) - (y.depth?.rank ?? 999))
    .map(p => `<option value="${p.id}">${esc(p.name)} (${esc(p.pos)})</option>`).join('');
}
async function runPvt() {
  const tid = $('#nflpvt-team').value, pid = $('#nflpvt-player').value, oid = $('#nflpvt-opp').value, nS = +$('#nflpvt-seasons').value, view = $('#nfl-pvt-view');
  if (!pid) return;
  const O = N.teamById[oid];
  view.innerHTML = H.loading(`Checking every game vs ${O.name}…`);
  try {
    const { players } = await loadRoster(tid), p = players.find(x => x.id === pid);
    const yrs = Array.from({ length: nS }, (_, i) => seasonYear() - i);
    const logs = await Promise.all(yrs.map((y, i) => i ? loadLog(pid, y) : loadLog(pid)));
    const all = logs.flatMap(l => l.games), vs = all.filter(g => g.oppId === oid);
    const stats = statsFor(p.pos), cols = [...new Set(logs.flatMap(l => l.cols))].filter(c => vs.some(g => g[c] != null));
    view.innerHTML = `<div class="nfl-pl-head">${avatar(p.id, p.name)}<div><h2>${esc(p.name)} vs ${esc(O.name)}</h2>
        <div class="muted">${vs.length} game${vs.length === 1 ? '' : 's'} vs ${esc(O.abbr)} in the last ${nS} season${nS > 1 ? 's' : ''} (${all.length} games in all)</div></div></div>
      ${vs.length ? `<div class="nfl-avg-cards">${stats.map(s => { const a1 = avg(vs, NFL_STATS[s].f), a2 = avg(all, NFL_STATS[s].f), d = a2 ? (a1 - a2) / a2 * 100 : 0;
        return `<div class="nfl-avg"><span>${NFL_STATS[s].short}</span><b>${fmt1(a1)}</b><small class="${d >= 10 ? 'win' : d <= -10 ? 'loss' : 'muted'}">${Number.isFinite(d) && a2 ? `${d >= 0 ? '+' : ''}${Math.round(d)}% vs usual` : ''}</small></div>`; }).join('')}</div>
      <div class="table-wrap"><table><thead><tr><th class="l">Date</th><th class="l">Game</th><th>Result</th>${cols.map(c => `<th>${esc(COL[c] || c)}</th>`).join('')}</tr></thead><tbody>
        ${vs.map(g => `<tr><td class="l">${fmtDate(g.date)}</td><td class="l">${g.home ? 'vs' : '@'} ${esc(g.opp)}</td><td class="${g.result === 'W' ? 'win' : g.result === 'L' ? 'loss' : ''}">${esc(g.result || '')} ${esc(g.score || '')}</td>
          ${cols.map(c => `<td>${g[c] ?? '–'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
      : `<p class="empty">No games against ${esc(O.name)} in that span.</p>`}
      <p class="muted">"vs usual" compares his average against this team with his average in every game over the same seasons.</p>`;
  } catch (e) { view.innerHTML = H.errBox(e); }
}

// ---------------------------------------------------------------- INJURY REPORT
const INJ_FILTERS = [['Out', /^out/i], ['Doubtful', /^doubt/i], ['Questionable', /^quest/i], ['Injured Reserve', /reserve/i], ['Other', /./]];
N.injOn = new Set(['Out', 'Doubtful', 'Questionable', 'Injured Reserve', 'Other']);
const injKind = s => (INJ_FILTERS.find(([, re]) => re.test(s || '')) || ['Other'])[0];
function injTable(rows) {
  const byTeam = {};
  rows.forEach(r => (byTeam[r.team?.id || '?'] ||= []).push(r));
  return Object.entries(byTeam).sort((x, y) => (N.teamById[x[0]]?.name || '').localeCompare(N.teamById[y[0]]?.name || '')).map(([tid, list]) => {
    const t = N.teamById[tid];
    return `<div class="nfl-inj-team"><h4 style="--tc:${t?.color || '#555'}">${t ? `<img src="${t.logo}" alt="">${esc(t.name)}` : 'Other'} <span class="muted">${list.length}</span></h4>
      <div class="table-wrap"><table><tbody>${list.map(r => `<tr><td class="l"><b>${esc(r.name)}</b> <span class="muted">${esc(r.pos)}</span></td><td class="l">${injBadge(r.status)}</td>
        <td class="l">${esc([r.type, r.detail].filter(Boolean).join(' · ') || '–')}${r.ret ? `<div class="muted">Est. return ${esc(fmtDate(r.ret))}</div>` : ''}</td>
        <td class="l muted nfl-inj-note">${esc(r.comment || '')}${r.date ? ` <span class="muted">(${esc(fmtDate(r.date))})</span>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
  }).join('');
}
async function renderInjuries(fresh) {
  const box = $('#nfl-inj-list');
  if (!N.inj || fresh) box.innerHTML = H.loading('Loading every team\'s injury list…');
  try {
    const d = await loadInjuries(fresh);
    $('#nflinj-status').innerHTML = INJ_FILTERS.map(([k]) => `<button class="chip ${N.injOn.has(k) ? 'on' : ''}" data-k="${k}">${k} <span class="muted">${d.rows.filter(r => injKind(r.status) === k).length}</span></button>`).join('');
    $$('#nflinj-status .chip').forEach(c => c.onclick = () => { N.injOn.has(c.dataset.k) ? N.injOn.delete(c.dataset.k) : N.injOn.add(c.dataset.k); renderInjuries(); });
    const team = $('#nflinj-team').value, q = nflNorm($('#nflinj-search').value);
    const rows = d.rows.filter(r => N.injOn.has(injKind(r.status)) && (!team || r.team?.id === team) && (!q || nflNorm(r.name).includes(q)));
    $('#nflinj-sub').textContent = `${rows.length} players listed · updated ${new Date(d.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
    box.innerHTML = rows.length ? injTable(rows) : '<p class="empty">Nobody matches those filters.</p>';
  } catch (e) { box.innerHTML = H.errBox(e); }
}

// ---------------------------------------------------------------- THIS WEEK'S BEST SPOTS (home)
async function scanSpots() {
  const box = $('#nfl-home-spots');
  box.innerHTML = H.loading('Reading every starter\'s game log…');
  try {
    const wk = await loadWeek('cur'); await loadDefense().catch(() => null); await loadInjuries().catch(() => null);
    const pre = wk.events.filter(e => evState(e) === 'pre');
    const teamIds = [...new Set(pre.flatMap(e => [sides(e).away.team.id, sides(e).home.team.id]))];
    const rosters = await Promise.all(teamIds.map(id => loadRoster(id).then(r => [id, r])));
    const MAIN = { QB: 'PASS_YDS', RB: 'RUSH_YDS', WR: 'REC_YDS', TE: 'REC_YDS' };
    const cands = rosters.flatMap(([id, r]) => r.players.filter(p => MAIN[p.pos] && p.depth?.starter && !isOutStatus(injOf(p))).map(p => ({ p, id })));
    await H.pool(cands, 8, c => loadLog(c.p.id));
    const rows = cands.map(({ p, id }) => {
      const games = N.logs[p.id]?.games || [], f = NFL_STATS[MAIN[p.pos]].f;
      if (games.length < 5) return null;
      const l3 = avg(games.slice(0, 3), f), s = avg(games, f);
      const ev = pre.find(e => sides(e).away.team.id === id || sides(e).home.team.id === id), sd = sides(ev);
      const opp = N.teamById[(sd.away.team.id === id ? sd.home : sd.away).team.id];
      return { p, T: N.teamById[id], opp, stat: MAIN[p.pos], l3, s, diff: s ? (l3 - s) / s : 0 };
    }).filter(r => r && r.s >= 20);
    const hot = [...rows].sort((a, b) => b.diff - a.diff).slice(0, 6), cold = [...rows].sort((a, b) => a.diff - b.diff).slice(0, 6);
    const li = r => `<li><button class="link" data-nflpl="${r.p.id}" data-team="${r.T.id}">${esc(r.p.name)}</button> <span class="muted">${esc(r.T.abbr)} ${esc(r.p.pos)} vs ${esc(r.opp.abbr)}</span>
      <div>${fmt1(r.l3)} ${esc(NFL_STATS[r.stat].name)} last 3 vs ${fmt1(r.s)} season <b class="${r.diff >= 0 ? 'win' : 'loss'}">${r.diff >= 0 ? '+' : ''}${Math.round(r.diff * 100)}%</b>
      ${oppNote(r.stat, r.opp) ? `<span class="muted"> · ${oppNote(r.stat, r.opp)}</span>` : ''}</div></li>`;
    box.innerHTML = `<div class="nfl-spots"><div><h3>🔥 Running hot</h3><ul>${hot.map(li).join('')}</ul></div><div><h3>🧊 Running cold</h3><ul>${cold.map(li).join('')}</ul></div></div>
      <p class="muted">Starting QBs (passing yards), RBs (rushing yards) and WRs/TEs (receiving yards) in games not yet started: last 3 games vs season average.</p>`;
    $$('#nfl-home-spots [data-nflpl]').forEach(b => b.onclick = () => openPlayer(b.dataset.team, b.dataset.nflpl));
  } catch (e) { box.innerHTML = H.errBox(e); }
}

// ---------------------------------------------------------------- PARLAY BUILDER
const PB_CATS = { MIX: ['PASS_YDS', 'RUSH_YDS', 'REC_YDS', 'REC', 'RR_YDS', 'PASS_TD', 'CMP', 'RUSH_ATT'], PASS: ['PASS_YDS', 'PASS_TD', 'CMP', 'PASS_ATT', 'PR_YDS'],
  RUSH: ['RUSH_YDS', 'RUSH_ATT', 'RR_YDS'], REC: ['REC', 'REC_YDS', 'RR_YDS'], TD: ['TD'] };
const PB_CAT_NAMES = { MIX: 'Mix', PASS: 'Passing', RUSH: 'Rushing', REC: 'Receiving', TD: 'Touchdowns', LOTTO: 'Lotto ticket' };
const PB_ALL_STATS = [...new Set(Object.values(PB_CATS).flat())];
// Lotto tickets: the best line per player + stat in the 55-82 range, stacked to about 8x-25x (lotto.js).
function pbLotto() {
  const useIL = pbUseIL(), cands = [];
  for (const x of N.pb.data) for (const stat of PB_ALL_STATS) {
    if (!statsFor(x.p.pos).includes(stat)) continue;
    let best = null;
    for (const l of pbLegs(x, stat, useIL)) {
      if (l.rating < LOTTO.minRating || l.rating > LOTTO.maxRating) continue;
      const score = (l.il ? 100 * l.il.edge : 0) + 10 * Math.min(1.6, l.line / Math.max(1, l.r.avgS)) - 0.4 * Math.abs(l.rating - 68);
      if (!best || score > best.score) best = { ...l, score, key: `${x.p.id}:${stat}`, player: x.p.id, game: x.ev.id };
    }
    if (best) cands.push(best);
  }
  return { parlays: lottoBuild(cands), nCand: cands.length, useIL };
}
function initPb() {
  const rerender = () => { if (N.pb.data || N.pb.cat === 'ML') renderPb(); };
  $$('#nflpb-cat button').forEach(b => b.onclick = () => {
    N.pb.cat = b.dataset.v; $$('#nflpb-cat button').forEach(x => x.classList.toggle('on', x === b));
    if (N.pb.cat === 'ML' && N.pb.rating > 65) { $('#nflpb-rating').value = 60; rate(); }   // moneyline favorites rarely rate above 85
    renderPb();   // also clears moneyline picks when switching back to a props type that hasn't been built yet
  });
  $('#nflpb-legs-n').innerHTML = Array.from({ length: 11 }, (_, i) => `<option value="${i + 2}" ${i + 2 === N.pb.legs ? 'selected' : ''}>${i + 2} legs</option>`).join('');
  $('#nflpb-legs-n').onchange = () => { N.pb.legs = +$('#nflpb-legs-n').value; rerender(); };
  $$('#nflpb-legs [data-step]').forEach(b => b.onclick = () => { N.pb.legs = Math.max(2, Math.min(12, N.pb.legs + +b.dataset.step)); $('#nflpb-legs-n').value = N.pb.legs; rerender(); });
  const rate = () => { N.pb.rating = +$('#nflpb-rating').value; $('#nflpb-rating-v').textContent = N.pb.rating; $('#nflpb-rating-v').className = `pb-rate ${H.pbClass(N.pb.rating)}`; };
  $('#nflpb-rating').oninput = rate; $('#nflpb-rating').onchange = () => { rate(); rerender(); }; rate();
  // − / + buttons: exact ratings one point at a time.
  const nr = $('#nflpb-rating');
  nr.parentElement.querySelectorAll('[data-rstep]').forEach(b => b.onclick = () => {
    nr.value = Math.max(+nr.min, Math.min(+nr.max, +nr.value + +b.dataset.rstep)); rate(); rerender(); });
  $('#nflpb-go').onclick = pbLoad;
}
// The builder's week: this week, or next week once this week's games have all started (ESPN rolls over midweek).
async function pbWeek() {
  const cur = await loadWeek('cur');
  let wk = cur;
  if (!cur.events.some(e => evState(e) === 'pre') && cur.week && cur.type) {
    const nx = await loadWeek(`${cur.type}-${cur.week + 1}`).catch(() => null);
    if (nx?.events.some(e => evState(e) === 'pre')) wk = nx;
  }
  N.pb.wkLabel = wk.label;
  return wk;
}
async function renderPbGames() {
  const box = $('#nflpb-games');
  try {
    const wk = await pbWeek();
    const pre = wk.events.filter(e => evState(e) === 'pre');
    N.pb.sel ||= new Set(pre.map(e => e.id));
    box.innerHTML = pre.length ? `<span class="muted">${esc(wk.label)}:</span> ` + pre.map(e => { const s = sides(e);
      return `<button class="chip ${N.pb.sel.has(e.id) ? 'on' : ''}" data-ev="${e.id}">${esc(s.away.team.abbreviation)} @ ${esc(s.home.team.abbreviation)} <span class="muted">${new Date(e.date).toLocaleDateString(undefined, { weekday: 'short' })}</span></button>`; }).join('')
      + ' <button class="chip" id="nflpb-all">All</button>' : '<span class="muted">No games left to start this week.</span>';
    $$('#nflpb-games [data-ev]').forEach(b => b.onclick = () => { N.pb.sel.has(b.dataset.ev) ? N.pb.sel.delete(b.dataset.ev) : N.pb.sel.add(b.dataset.ev); b.classList.toggle('on'); $('#nflpb-go').textContent = 'Rebuild with these games'; });
    $('#nflpb-all') && ($('#nflpb-all').onclick = () => { pre.forEach(e => N.pb.sel.add(e.id)); renderPbGames(); });
  } catch (e) { box.innerHTML = H.errBox(e); }
}
async function pbLoad() {
  const view = $('#nflpb-view');
  view.innerHTML = H.loading('Reading Island Luck\'s props, rosters and game logs…');
  try {
    const wk = await pbWeek();
    const evs = wk.events.filter(e => evState(e) === 'pre' && N.pb.sel?.has(e.id));
    if (!evs.length) { view.innerHTML = '<p class="empty">Pick at least one game that hasn\'t started.</p>'; return; }
    if (N.pb.cat === 'ML') {   // moneylines: one summary per game, no game logs needed
      view.innerHTML = H.loading('Reading each matchup, injuries and Island Luck\'s moneylines…');
      N.pb.ml = await mlLoad({ sport: 'nfl', events: evs, getJSON: H.getJSON, pool: H.pool });
      N.pb.mlKey = nflPbKey();
      renderPb();
      return;
    }
    const [il] = await Promise.all([loadIslandLuck(evs), loadDefense().catch(() => null), loadInjuries().catch(() => null)]);
    N.pb.il = il;
    const pool = [];
    for (const ev of evs) {
      const sd = sides(ev);
      for (const [side, other] of [[sd.away, sd.home], [sd.home, sd.away]]) {
        const T = N.teamById[side.team.id], O = N.teamById[other.team.id], { players } = await loadRoster(T.id);
        const ilG = il.games[ev.id];
        for (const p of players) {
          const g = posGroup(p.pos);
          if (!['QB', 'RB', 'WR', 'TE'].includes(g) || p.group === 'practiceSquad') continue;
          const ilP = ilG?.players[nflNorm(p.name)];
          const depthOk = p.depth && (g === 'WR' ? p.depth.rank < 20 : g === 'QB' ? p.depth.rank < 20 : p.depth.rank < 30);
          if (!ilP && !depthOk) continue;
          const st = injOf(p);
          if (isOutStatus(st)) continue;
          pool.push({ p, T, O, ev, status: st, ilLines: ilP || {}, ilId: ilG?.ilId });
        }
      }
    }
    view.innerHTML = H.loading(`Reading ${pool.length} players' game logs…`);
    await H.pool(pool, 8, async x => { x.form = await loadForm(x.p.id); });
    N.pb.data = pool.filter(x => x.form.games.length >= 3);
    renderPb();
  } catch (e) { view.innerHTML = H.errBox(e); }
}
const pbUseIL = () => N.pb.ilOn && N.pb.il && !N.pb.il.error && Object.keys(N.pb.il.games).length > 0;
// Every line worth offering for one player and stat, rated.
function pbLegs(x, stat, useIL) {
  const S1 = NFL_STATS[stat], aS = avg(x.form.sample, S1.f);
  if (!(aS >= S1.min)) return [];
  if (useIL) {
    return Object.entries(x.ilLines[stat] || {}).filter(([, o]) => o.dec >= 1.1).map(([line, o]) => {   // nothing shorter than -1000
      line = +line;
      const r = rateLeg(x.form, stat, line, x.O, x.status), implied = 1 / o.dec, fair = Math.min(0.99, implied * IL_MARGIN);
      const pb = 0.5 * r.pModel + 0.5 * fair;
      return { x, stat, line, r, p: r.pModel, rating: Math.round(100 * pb), il: { ...o, implied, edge: r.pModel - implied },
        steps: [...r.steps, { k: 'il', after: pb, fair, us: o.us }] };
    });
  }
  const lines = stat === 'TD' ? [0.5] : [...new Set([0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map(k => niceLine(aS * k, S1.step)))];
  return lines.map(line => { const r = rateLeg(x.form, stat, line, x.O, x.status); return { x, stat, line, r, p: r.pModel, rating: Math.round(100 * r.pModel), steps: r.steps }; });
}

// The case file behind one NFL leg: what moved its rating, and the facts for and against it.
const USAGE = { REC: ['receivingTargets', 'targets'], REC_YDS: ['receivingTargets', 'targets'], RR_YDS: ['receivingTargets', 'targets'],
  RUSH_YDS: ['rushingAttempts', 'carries'], RUSH_ATT: ['rushingAttempts', 'carries'], TD: ['rushingAttempts', 'carries'],
  PASS_YDS: ['passingAttempts', 'pass attempts'], PASS_TD: ['passingAttempts', 'pass attempts'], CMP: ['passingAttempts', 'pass attempts'],
  PASS_ATT: ['passingAttempts', 'pass attempts'], PR_YDS: ['passingAttempts', 'pass attempts'] };
function nflCase(l) {
  const x = l.x, S1 = NFL_STATS[l.stat], f = S1.f, g = x.form.games, line = l.line, r = l.r;
  const home = sides(x.ev).home.team.id === x.T.id, pct = q => `${Math.round(q * 100)}%`, rec = q => `${q.hits}/${q.n}`;
  const mixed = x.form.sample.length > g.length;
  const label = s => ({
    hit: `His hit rate over ${line}: last 5 ${rec(r.r5)}, last 10 ${rec(r.r10)}, ${mixed ? 'this + last season' : 'season'} ${rec(r.rs)} <span class="muted">(weighted 30 / 30 / 40)</span>`,
    opp: oppNote(l.stat, x.O) || `${esc(x.O.abbr)}'s defense`,
    inj: `Listed ${esc(x.status)}: might sit or be limited`,
    use: `His ${USAGE[l.stat]?.[1] || 'usage'} dropped in the last 3 games`,
    cap: 'Capped: nothing is a lock',
    il: `Island Luck's price ${esc(s.us || '')} (${pct(s.fair)} once the book's margin is taken out) counts for half`,
  }[s.k]);
  const facts = commonFacts({ line, vals: g.map(f), avgS: r.avgS, avg5: r.avg5, home,
    homeVals: g.filter(q => q.home).map(f), awayVals: g.filter(q => !q.home).map(f),
    vsVals: x.form.sample.filter(q => q.oppId === x.O.id).map(f), oppAbbr: esc(x.O.abbr),
    restDays: g[0] ? (new Date(x.ev.date) - g[0].date) / 864e5 : null,
    restNote: d => d < 5.5 ? { tone: 'bad', text: `short week: ${Math.round(d)} days since his last game.` }
      : d >= 12 ? { tone: 'good', text: 'coming off a bye week: fresh legs and an extra week to prepare.' } : null,
    il: l.il, pModel: r.pModel });
  const u = USAGE[l.stat];
  if (u) {
    const a3 = avg(g.slice(0, 3), q => v(q, u[0])), as = avg(g, q => v(q, u[0]));
    if (Number.isFinite(a3) && Number.isFinite(as) && as > 0) facts.splice(1, 0, { tone: a3 > as * 1.1 ? 'good' : a3 < as * 0.8 ? 'bad' : 'even',
      html: `<b>Usage:</b> ${fmt1(a3)} ${u[1]} a game over the last 3 vs ${fmt1(as)} on the season${a3 > as * 1.1 ? ': a bigger role lately.' : a3 < as * 0.8 ? ': fewer chances lately.' : '.'}` });
  }
  if (mixed) facts.push({ tone: 'even', html: `<b>Small sample:</b> only ${g.length} game${g.length === 1 ? '' : 's'} this season, so last season's games are counted in his season numbers.` });
  // Teammates out at the skill positions: targets and carries go somewhere, and a backup QB hurts everyone.
  const outs = (N.inj?.rows || []).filter(q => q.team?.id === x.T.id && q.id !== x.p.id && /^(out|doubt)/i.test(q.status || '') && ['QB', 'RB', 'WR', 'TE'].includes(posGroup(q.pos)));
  const qbOut = outs.some(q => posGroup(q.pos) === 'QB') && posGroup(x.p.pos) !== 'QB';
  const same = outs.filter(q => posGroup(q.pos) === posGroup(x.p.pos) || (['WR', 'TE'].includes(posGroup(q.pos)) && ['WR', 'TE'].includes(posGroup(x.p.pos))));
  if (outs.length) facts.push({ tone: qbOut ? 'bad' : same.length ? 'good' : 'even',
    html: `<b>${esc(x.T.abbr)} missing:</b> ${outs.slice(0, 5).map(q => `${esc(q.name)} (${esc(q.pos)}, ${esc(q.status.toLowerCase())})`).join(', ')}.`
      + (qbOut ? ' <b>A backup QB</b> usually means fewer yards for everyone.' : same.length ? ` More ${u?.[1] || 'work'} to go around at his position.` : '') });
  if (x.status && !/^active$/i.test(x.status)) facts.push({ tone: 'bad', html: `<b>His status:</b> listed ${esc(x.status)}. Check the inactives about 90 minutes before kickoff.` });
  return breakdownHTML(l.steps, label, l.rating) + factsHTML(facts);
}
function pbBuild() {
  const useIL = pbUseIL(), cats = PB_CATS[N.pb.cat], min = N.pb.rating;
  const best = [];
  for (const x of N.pb.data) {
    let pick = null;
    for (const stat of cats) {
      if (!statsFor(x.p.pos).includes(stat)) continue;
      const ok = pbLegs(x, stat, useIL).filter(l => l.rating >= min && l.rating <= min + 14);
      for (const l of ok) {
        l.value = l.rating + (l.il ? 60 * l.il.edge : 0) + l.line / 1000;
        if (!pick || l.value > pick.value) pick = l;
      }
    }
    if (pick) best.push(pick);
  }
  best.sort((a, b) => b.value - a.value);
  const n = N.pb.legs, k = Math.min(5, Math.floor(best.length / n));
  const parlays = [];
  if (k) for (let j = 0; j < k; j++) parlays.push(best.filter((_, i) => i % k === j).slice(0, n));
  else if (best.length >= 2) parlays.push(best.slice(0, n));
  return { parlays: parlays.map(legs => ({ legs, chance: legs.reduce((s, l) => s * l.p, 1), dec: legs.reduce((s, l) => s / l.p, 1),
    ilDec: legs.every(l => l.il) ? legs.reduce((s, l) => s * l.il.dec, 1) : null })), nCand: best.length, useIL };
}
const nflPbKey = () => [...(N.pb.sel || [])].sort().join();
function renderPb() {
  if (N.pb.cat === 'ML') {
    const view = $('#nflpb-view');
    if (!N.pb.ml || N.pb.mlKey !== nflPbKey()) { pbLoad(); return; }
    mlRender(view, N.pb.ml, { rating: N.pb.rating, legs: N.pb.legs, title: N.pb.wkLabel || N.week?.label || 'This week', sportName: 'NFL' }, H);
    view.querySelector('[data-ml-refresh]')?.addEventListener('click', () => { N.pb.ml = null; pbLoad(); });
    return;
  }
  if (!N.pb.data) {
    const view = $('#nflpb-view');
    if (view.querySelector('.ml-leg, .ml-all')) view.innerHTML = '<p class="empty">Tap Build parlays for player props with these games.</p>';
    return;
  }
  const lotto = N.pb.cat === 'LOTTO';
  $('#tab-nfl-parlay').classList.toggle('pb-lotto', lotto);
  const view = $('#nflpb-view'), { parlays, nCand, useIL } = lotto ? pbLotto() : pbBuild(), il = N.pb.il;
  N.pb.built = parlays;
  const nIL = Object.keys(il?.games || {}).length;
  const ilBar = `<div class="pb-ilbar"><button class="chip ${N.pb.ilOn ? 'on' : ''}" id="nflpb-il" ${!nIL ? 'disabled' : ''}>Island Luck odds: ${N.pb.ilOn && nIL ? 'On' : 'Off'}</button>
      <button class="chip" id="nflpb-il-refresh">↻ Refresh odds</button>
      <span class="muted">${il?.error ? `Couldn't read Island Luck's odds (${esc(il.error)}), so these use estimated lines and fair odds.`
        : `${nIL} of ${N.pb.sel.size} games found on Island Luck · odds read at ${new Date(il.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}${useIL ? ' · every leg is a real Island Luck line' : ''}`}</span></div>`;
  const legRow = l => {
    const x = l.x, S1 = NFL_STATS[l.stat], note = oppNote(l.stat, x.O);
    return `<details class="tk-leg-d"><summary class="tk-leg">${avatar(x.p.id, x.p.name)}<div class="tk-main">
      <div class="tk-name"><b>${esc(x.p.name)}</b> <span class="muted">${esc(x.T.abbr)} ${sides(x.ev).home.team.id === x.T.id ? 'vs' : '@'} ${esc(x.O.abbr)} · ${esc(x.p.pos)}</span> ${injBadge(x.status)}</div>
      ${l.il ? `<div class="pb-line"><b>${Math.ceil(l.line)}+</b> ${esc(S1.name)} <span class="muted">(over ${l.line})</span> · <span class="pb-il">Island Luck <b>${esc(l.il.us)}</b></span></div>
        <div class="muted pb-why">Book's chance ${Math.round(l.il.implied * 100)}% · our stats ${Math.round(l.p * 100)}% · <span class="${l.il.edge >= 0.03 ? 'pb-edge-good' : l.il.edge <= -0.05 ? 'pb-edge-bad' : ''}">edge ${l.il.edge >= 0 ? '+' : ''}${Math.round(l.il.edge * 100)}</span></div>`
      : `<div class="pb-line">Over <b>${l.line}</b> ${esc(S1.name)} <span class="muted">(${Math.ceil(l.line)}+)</span> · est. ${H.american(1 / l.p)}</div>`}
      <div class="muted pb-why">Last 5 ${l.r.r5.hits}/${l.r.r5.n} · last 10 ${l.r.r10.hits}/${l.r.r10.n} · season ${l.r.rs.hits}/${l.r.rs.n} · avg ${fmt1(l.r.avgS)} (last 5: ${fmt1(l.r.avg5)})${note ? ` · ${note}` : ''}</div>
      ${H.spark(x.form.games, S1.f, l.line, 'over')}<div class="ml-tap">Why this leg? <span aria-hidden="true">▾</span></div></div>${H.ring(l.rating)}</summary>
      <div class="pb-case">${nflCase(l)}</div></details>`;
  };
  const card = (pz, i) => {
    const dec = pz.ilDec || pz.dec, v = H.parlayVerdict(pz.chance), games = [...new Set(pz.legs.map(l => l.x.ev.id))];
    return `<div class="pb-card tk"><div class="tk-head"><div><div class="tk-kicker">Parlay ${i + 1} · ${pz.legs.length} legs · ${PB_CAT_NAMES[N.pb.cat]}</div>
        <div class="tk-title">${esc(N.pb.wkLabel || N.week?.label || 'This week')}</div></div><span class="ck-verdict ${v[0]}">${lotto ? `🎟️ ${oneIn(pz.chance)}` : `${v[1]} · ${H.chancePct(pz.chance)}`}</span></div>
      ${pz.legs.map(legRow).join('')}<div class="tk-tear"></div>
      <div class="tk-stats"><div><span>${pz.ilDec ? 'Island Luck odds' : 'Fair odds'}</span><b>${H.american(dec)}</b></div><div><span>$10 pays</span><b>$${(10 * dec).toFixed(2)}</b></div>
        <div><span>Weakest leg</span><b>${Math.min(...pz.legs.map(l => l.rating))}</b></div></div>
      <div class="tk-notes muted">${pz.ilDec ? `${games.length < pz.legs.length ? '<div>Same-game legs: Island Luck prices the combined slip itself, often a little lower than this.</div>' : ''}
        <div>Open on Island Luck: ${games.map(id => { const x = pz.legs.find(l => l.x.ev.id === id).x, s = sides(x.ev); return x.ilId ? `<a href="https://www.islandluck.com/sports#event/${x.ilId}" target="_blank" rel="noopener">${esc(s.away.team.abbreviation)} @ ${esc(s.home.team.abbreviation)}</a>` : ''; }).join(' · ')}</div>`
        : '<div>Fair odds from the ratings, with no sportsbook margin: your book will pay less.</div>'}</div>
      <div class="tk-actions">${followBtn({ sport: 'nfl', type: 'props', title: N.pb.wkLabel || N.week?.label || 'This week', label: lotto ? `Lotto ticket · ${oneIn(pz.chance)}` : `${PB_CAT_NAMES[N.pb.cat]} · rating ${N.pb.rating}+`, setting: lotto ? 'lotto' : N.pb.rating,
          chance: pz.chance, dec, src: pz.ilDec ? 'Island Luck odds' : 'Fair odds',
          legs: pz.legs.map(l => ({ kind: 'prop', pid: l.x.p.id, name: l.x.p.name, team: l.x.T.abbr, opp: l.x.O.abbr, home: sides(l.x.ev).home.team.id === l.x.T.id,
            stat: l.stat, statName: NFL_STATS[l.stat].name, line: l.line, side: 'over', ev: String(l.x.ev.id), date: l.x.ev.date, rating: l.rating, dec: l.il?.dec || 1 / l.p, us: l.il?.us || '' })) })}
        <button class="btn ghost sm" data-slip="${i}">Add to slip</button><button class="btn ghost sm" data-share="${i}">Share</button></div></div>`;
  };
  view.innerHTML = ilBar + (lotto ? lottoNote(useIL) : `<p class="muted">${nCand} legs rated ${N.pb.rating}–${N.pb.rating + 14} from ${N.pb.data.length} players. Showing ${parlays.length} parlay${parlays.length === 1 ? '' : 's'}, no leg used twice.</p>`)
    + (parlays.length ? `<div class="pb-cards">${parlays.map(card).join('')}</div>`
      : lotto ? `<p class="empty">Not enough solid legs to stack into a lotto ticket (${nCand} qualified). Add more games${useIL ? ' or turn Island Luck odds off' : ''}.</p>`
      : '<p class="empty">Not enough legs at that rating. Try a lower rating, fewer legs, another type or more games.</p>')
    + `<p class="muted">Rating = his hit rate at that line over the last 5 (30%), last 10 (30%) and season (40%), adjusted for the opponent's defense, injury status and a drop in targets or carries.
      With Island Luck on, half the rating comes from the chance their odds imply. Legs are treated as independent, though same-game legs often aren't. For research, not betting advice. Bet responsibly. 21+.</p>`;
  $('#nflpb-il').onclick = () => { N.pb.ilOn = !N.pb.ilOn; renderPb(); };
  $('#nflpb-il-refresh').onclick = pbLoad;
  $$('#nflpb-view [data-slip]').forEach(b => b.onclick = () => { N.pb.built[+b.dataset.slip].legs.forEach(l => H.Slip.add({ sport: 'nfl', playerId: l.x.p.id, name: l.x.p.name, team: l.x.T.abbr, stat: l.stat, line: l.line, side: 'over' })); b.textContent = 'Added ✓'; });
  $$('#nflpb-view [data-share]').forEach(b => b.onclick = () => { const pz = N.pb.built[+b.dataset.share], dec = pz.ilDec || pz.dec;
    H.shareTicket(b, `${pz.legs.length}-leg NFL parlay (${N.week?.label || ''})\n` + pz.legs.map(l => `• ${l.x.p.name} ${Math.ceil(l.line)}+ ${NFL_STATS[l.stat].name}${l.il ? ` (${l.il.us})` : ''}`).join('\n')
      + `\nOdds ${H.american(dec)} · $10 pays $${(10 * dec).toFixed(2)} · chance ≈ ${H.chancePct(pz.chance)}\nBuilt with Courtside Edge`); });
}

// ---------------------------------------------------------------- CHECK MY PARLAY
function nflReadLeg(player, raw, rest) {
  const low = ' ' + String(rest || '').toLowerCase().replace(/\b\d{1,2}:\d{2}\s*(am|pm)?/g, ' ').replace(/\b49ers\b|niners/g, ' ') + ' ';
  const leg = { player, raw, stat: null, line: null, side: 'over', dec: null, us: null };
  if (/quarter|\bq[1-4]\b|1st half|first half|2nd half|\b1h\b|first td|1st td|last td/.test(low)) leg.error = 'Quarter, half and first/last TD props aren\'t graded, only full games.';
  leg.stat = (NFL_CK_STATS.find(([, re]) => re.test(low)) || [])[0] || null;
  const om = low.match(/(?:^|[\s(@,])([+-]\d{3,5})(?![\d.])/) || low.match(/(?:^|[\s(@])(even|evs)\b/);
  if (om) { leg.dec = H.ckOdds(om[1]); leg.us = /^ev/.test(om[1]) ? '+100' : om[1]; }
  const ou = low.match(/\b(over|under|o|u)\s*(\d+(?:\.\d)?)/);
  const plus = low.match(/(?<![\d.+-])(\d{1,3}(?:\.5)?)\s*\+(?!\d)/);
  const half = low.match(/(?<![\d.+-])(\d{1,3}\.5)(?![\d+])/);
  const whole = low.match(/(?<![\d.+-])(\d{1,3})(?![\d.+:])/);
  if (ou) { leg.line = +ou[2]; leg.side = /^u/.test(ou[1]) ? 'under' : 'over'; }
  else if (plus) leg.line = Math.ceil(+plus[1]) - 0.5;
  else if (half) leg.line = +half[1];
  else if (whole) leg.line = +whole[1] - 0.5;
  else if (leg.stat === 'TD') leg.line = 0.5;   // "anytime TD"
  if (/\bunder\b|less than|fewer than/.test(low)) leg.side = 'under';
  if (!leg.error && !leg.stat) leg.error = 'Couldn\'t tell which stat. Add passing yards, rushing yards, receptions, receiving yards, TDs and so on.';
  else if (!leg.error && leg.line == null) leg.error = 'Couldn\'t find the line. Write it like "over 59.5" or "60+".';
  return leg;
}
function initCk() {
  $('#nflck-go').onclick = ckRun;
  $('#nflck-clear').onclick = () => { $('#nflck-text').value = ''; $('#nflck-total').value = ''; $('#nflck-view').innerHTML = ''; };
}
async function playerIndex() {
  await loadTeams();
  return (N.index ||= Promise.all(N.teams.map(t => loadRoster(t.id).then(r => r.players.map(p => ({ ...p, abbr: t.abbr }))).catch(() => [])))
    .then(a => a.flat()));
}
async function ckRun() {
  const text = $('#nflck-text').value.trim(), view = $('#nflck-view');
  if (!text) { view.innerHTML = '<p class="empty">Type or paste your legs first.</p>'; return; }
  view.innerHTML = H.loading('Reading your slip and every player\'s game log…');
  try {
    const [index, wk] = await Promise.all([playerIndex(), loadWeek('cur'), loadDefense().catch(() => null), loadInjuries().catch(() => null)]);
    const { legs, unread } = H.ckParse(text, index, nflReadLeg, NFL_ALIASES, NFL_CK_STATS);
    if (!legs.length) { view.innerHTML = '<p class="empty">No NFL player names found. Check the spelling, or write the full name.</p>'; return; }
    const evs = wk.events;
    const il = await loadIslandLuck(evs.filter(e => evState(e) === 'pre'));
    const graded = await Promise.all(legs.map(async leg => {
      const p = leg.player, T = N.teamById[p.teamId], g = { ...leg, team: T, flags: [] };
      const ev = evs.find(e => { const s = sides(e); return s.away.team.id === p.teamId || s.home.team.id === p.teamId; });
      if (ev) { const s = sides(ev); g.ev = ev; g.home = s.home.team.id === p.teamId; g.opp = N.teamById[(g.home ? s.away : s.home).team.id]; }
      g.status = injOf(p);
      if (leg.error) return g;
      g.form = await loadForm(p.id);
      g.games = g.form.games;
      const r = rateLeg(g.form, leg.stat, leg.line, g.opp, g.status, leg.side);
      Object.assign(g, { r, p: r.pModel, implied: leg.dec ? 1 / leg.dec : null });
      const ilO = il.games[ev?.id]?.players[nflNorm(p.name)]?.[leg.stat]?.[leg.line];
      if (ilO) g.il = ilO;
      const book = g.implied || (ilO ? 1 / ilO.dec : null);
      g.rating = Math.round(100 * (book ? 0.5 * r.pModel + 0.5 * Math.min(0.99, book * IL_MARGIN) : r.pModel));
      const F = (lvl, text) => g.flags.push({ lvl, text });
      if (isOutStatus(g.status)) F('bad', `Listed ${g.status}. This leg will likely be void or lose.`);
      else if (/^quest/i.test(g.status)) F('warn', 'Questionable this week. Check before kickoff.');
      if (!ev) F('bad', `${T.abbr} has no game this week (bye).`);
      else if (evState(ev) === 'post') F('bad', 'His game this week is already over.');
      else if (evState(ev) === 'in') F('warn', 'His game is already in progress.');
      if (g.games.length < 4) F('warn', `Only ${g.games.length} game${g.games.length === 1 ? '' : 's'} this season, a small sample.`);
      if (leg.side === 'over' && r.avgS && leg.line > 1.25 * r.avgS) F('warn', `Line is well above his average (${fmt1(r.avgS)}).`);
      if (leg.side === 'over' && r.r5.n >= 4 && r.r5.hits / r.r5.n < 0.4) F('warn', `Cold: cleared it in only ${r.r5.hits} of his last ${r.r5.n}.`);
      if (usageDrop(g.games, leg.stat)) F('warn', 'His targets or carries are down over the last 3 games.');
      if (g.implied && g.implied > r.pModel + 0.08) F('warn', `Short price: the odds say ${Math.round(g.implied * 100)}%, his stats say ${Math.round(r.pModel * 100)}%.`);
      if (g.implied && r.pModel > g.implied + 0.08 && !isOutStatus(g.status)) F('good', `Good price: his stats say ${Math.round(r.pModel * 100)}%, the odds only ${Math.round(g.implied * 100)}%.`);
      if (ilO && leg.dec && ilO.dec > leg.dec + 0.05) F('good', `Island Luck pays more for this leg (${ilO.us}).`);
      if (leg.side === 'over' && r.pModel < 0.8 && leg.stat !== 'TD') {
        const S1 = NFL_STATS[leg.stat];
        for (let line = leg.line - S1.step; line >= Math.max(0.5, 0.6 * r.avgS); line -= S1.step) {
          const rr = rateLeg(g.form, leg.stat, line, g.opp, g.status);
          if (rr.pModel >= 0.8) { g.safer = { line, rating: Math.round(rr.pModel * 100) }; break; }
        }
      }
      return g;
    }));
    N.ck = { graded, unread };
    ckRender();
  } catch (e) { view.innerHTML = H.errBox(e); }
}
function ckRender() {
  const view = $('#nflck-view'), { graded: all, unread } = N.ck;
  const ok = all.filter(g => !g.error), bad = all.filter(g => g.error);
  const legTxt = g => `${g.side === 'over' ? Math.ceil(g.line) + '+' : 'under ' + g.line} ${NFL_STATS[g.stat]?.name || ''}`;
  const legRow = g => {
    const p = g.player, name = `<div class="tk-name"><b>${esc(p.name)}</b> <span class="muted">${esc(g.team?.abbr || '')}${g.opp ? ` ${g.home ? 'vs' : '@'} ${esc(g.opp.abbr)}` : ''}${g.ev && evState(g.ev) === 'pre' ? ` · ${fmtWhen(g.ev.date)}` : ''} · ${esc(p.pos)}</span> ${injBadge(g.status)}</div>`;
    if (g.error) return `<div class="tk-leg">${avatar(p.id, p.name)}<div class="tk-main">${name}<div class="muted pb-why">Read: “${esc(g.raw.slice(0, 120))}”</div>
      <ul class="ck-flags"><li class="bad">${esc(g.error)}</li></ul></div>${H.ring(NaN)}</div>`;
    const S1 = NFL_STATS[g.stat], r = g.r, note = oppNote(g.stat, g.opp);
    const price = g.dec ? `your odds <b>${esc(g.us)}</b>` : g.il ? `<span class="pb-il">Island Luck <b>${esc(g.il.us)}</b></span>` : '<span class="muted">no odds entered</span>';
    return `<div class="tk-leg">${avatar(p.id, p.name)}<div class="tk-main">${name}
      <div class="pb-line">${g.side === 'over' ? 'Over' : 'Under'} <b>${g.line}</b> ${esc(S1.name)} <span class="muted">(${g.side === 'over' ? Math.ceil(g.line) + '+' : 'under ' + g.line})</span> · ${price}</div>
      <div class="muted pb-why">Last 5 ${r.r5.hits}/${r.r5.n} · last 10 ${r.r10.hits}/${r.r10.n} · season ${r.rs.hits}/${r.rs.n} · avg ${fmt1(r.avgS)} (last 5: ${fmt1(r.avg5)})${note ? ` · ${note}` : ''}</div>
      <div class="muted pb-why">His stats: ${Math.round(g.p * 100)}% (fair odds ${H.american(1 / g.p)})${g.implied ? ` · the odds: ${Math.round(g.implied * 100)}%` : ''}</div>
      <div class="muted pb-why ck-src">Read from: “${esc(g.raw.replace(/\s+/g, ' ').slice(0, 140))}”</div>
      ${H.spark(g.games, S1.f, g.line, g.side)}
      ${g.flags.length ? `<ul class="ck-flags">${g.flags.map(x => `<li class="${x.lvl}">${esc(x.text)}</li>`).join('')}</ul>` : ''}
      ${g.safer ? `<div class="ck-safer">Safer: <b>${Math.ceil(g.safer.line)}+ ${esc(S1.name)}</b> (his stats: ${g.safer.rating}%)</div>` : ''}</div>${H.ring(g.rating)}</div>`;
  };
  if (!ok.length) { view.innerHTML = `<div class="pb-card tk">${all.map(legRow).join('')}</div>`; return; }
  const chance = ok.reduce((s, g) => s * g.p, 1), total = H.ckOdds($('#nflck-total').value);
  const legsDec = !total && ok.every(g => g.dec || g.il) ? ok.reduce((s, g) => s * (g.dec || g.il.dec), 1) : null;
  const bookDec = (total && !bad.length ? total : null) || legsDec, fairDec = 1 / chance;
  const nBad = ok.filter(g => g.flags.some(x => x.lvl === 'bad')).length;
  const verdict = bad.length || nBad ? ['bad', `Fix ${bad.length + nBad} leg${bad.length + nBad > 1 ? 's' : ''} first`] : H.parlayVerdict(chance);
  const weakest = [...ok].sort((a, b) => a.rating - b.rating).slice(0, Math.min(3, Math.max(1, Math.floor(ok.length / 3))));
  const notes = [], byGame = {};
  ok.filter(g => g.ev).forEach(g => (byGame[g.ev.id] ||= []).push(g));
  for (const gs of Object.values(byGame)) if (gs.length >= 3) notes.push(`${gs.length} legs from one game. Same-game legs move together: a blowout or bad weather can sink several at once.`);
  const priceTxt = bookDec ? (() => { const short = (fairDec - bookDec) / (fairDec - 1);
    return `Book pays <b>${H.american(bookDec)}</b>${total ? '' : ' (legs multiplied)'}: $10 returns $${(10 * bookDec).toFixed(2)}. A fair price for this chance would be ${H.american(fairDec)}.
      ${short > 0.02 ? `You're being paid about <b>${Math.round(short * 100)}% less than fair</b>.` : short < -0.02 ? 'That\'s <b>better than fair</b>: good value if the ratings are right.' : 'About a fair price.'}`; })()
    : total && bad.length ? 'Fix the legs that couldn\'t be graded to compare your total odds with the real chance.' : 'Add the odds to each leg, or the total parlay odds above, to see if the payout is worth it.';
  view.innerHTML = `<div class="ck-sum pb-card tk"><div class="tk-head"><div><div class="tk-kicker">Your NFL parlay · ${all.length} leg${all.length > 1 ? 's' : ''}${bad.length ? ` · ${bad.length} couldn't be graded` : ''}</div>
        <div class="tk-title">Parlay check</div></div><span class="ck-verdict ${verdict[0]}">${verdict[1]}</span></div>
      <div class="tk-stats four"><div><span>Chance all hit</span><b>${H.chancePct(chance)}</b></div><div><span>Book odds</span><b>${bookDec ? H.american(bookDec) : '–'}</b></div>
        <div><span>$10 pays</span><b>${bookDec ? '$' + (10 * bookDec).toFixed(2) : '–'}</b></div><div><span>Fair odds</span><b class="${bookDec ? (bookDec >= fairDec ? 'good' : 'bad') : ''}">${H.american(fairDec)}</b></div></div>
      <div class="tk-notes"><div class="ck-verify">Check each leg below matches your slip (each shows the text it was read from). If one's wrong, fix that line above and check again.</div>
        <div>${priceTxt}</div>
        ${weakest.length && ok.length > 1 ? `<div>Weakest leg${weakest.length > 1 ? 's' : ''}: ${weakest.map(g => `<b>${esc(g.player.name)}</b> ${esc(legTxt(g))} (${g.rating}; dropping it takes the chance to ${H.chancePct(chance / g.p)})`).join(' · ')}</div>` : ''}
        ${notes.map(n => `<div class="pb-warn">${n}</div>`).join('')}
        ${unread ? `<div class="muted">Skipped (no player name found): “${esc(unread.slice(0, 160))}”</div>` : ''}</div>
      <div class="tk-actions"><button class="btn ghost sm" id="nflck-save">Save to my slip</button><button class="btn ghost sm" id="nflck-share">Share</button></div></div>
    <div class="pb-card tk">${all.map(legRow).join('')}</div>
    <p class="muted">Rating = his hit rate at that line over the last 5 (30%), last 10 (30%) and season (40%), adjusted for the opponent's defense, injury status and usage.
      When a leg has odds, half the rating comes from the chance those odds imply. Unders are rated as the other side of the over. For research, not betting advice. Bet responsibly. 21+.</p>`;
  $('#nflck-save').onclick = () => { ok.forEach(g => H.Slip.add({ sport: 'nfl', playerId: g.player.id, name: g.player.name, team: g.team?.abbr, stat: g.stat, line: g.line, side: g.side })); $('#nflck-save').textContent = 'Saved ✓'; };
  $('#nflck-share').onclick = () => H.shareTicket($('#nflck-share'), `My ${all.length}-leg NFL parlay check: ${verdict[1]}\n` + ok.map(g => `• ${g.player.name} ${legTxt(g)} (rated ${g.rating})`).join('\n')
    + `\nChance all hit ≈ ${H.chancePct(chance)}${bookDec ? ` · odds ${H.american(bookDec)}` : ''}\nChecked with Courtside Edge`);
}
