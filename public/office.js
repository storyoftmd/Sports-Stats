// The Office: Courtside Edge HQ. Each agent works at a desk on an NBA court, in his team's jersey.
import { AGENTS } from './agents.js';
import { fetchReportList } from './reports.js';

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const getJSON = async u => { const r = await fetch(`/api/proxy?u=${encodeURIComponent(u)}`); if (!r.ok) throw new Error(r.status); return r.json(); };
const note = k => { try { return JSON.parse(localStorage.getItem(`courtside-edge.office.${k}`)); } catch { return null; } };
const lastName = n => n.split(' ').slice(-1)[0];
const FONT = `Impact, 'Arial Black', 'Segoe UI', sans-serif`;

// Where each desk sits on the 94 x 50 ft court (10 px per foot). Left basket is at x≈52, right at x≈888.
const SPOTS = {
  kareem: [150, 250],   // left paint, next to the server rack: he guards the data
  lebron: [310, 135],   // left wing, far side
  kobe: [310, 385],     // left wing, near side
  jordan: [470, 262],   // center court: the boss desk
  bird: [630, 135],     // right wing, far side
  magic: [630, 385],    // right wing, near side
};
const BOARD_SPOT = [800, 250];   // MJ's grudge board in the right paint

let selected = 'jordan';
const status = {};

// ---------------------------------------------------------------- court
function courtLines() {
  const half = `
    <rect x="0" y="170" width="190" height="160" fill="#173a6b"/>
    <path d="M0 30 H140 A237.5 237.5 0 0 1 140 470 H0" fill="none" stroke="#fff" stroke-width="4"/>
    <rect x="0" y="170" width="190" height="160" fill="none" stroke="#fff" stroke-width="4"/>
    <circle cx="190" cy="250" r="60" fill="none" stroke="#fff" stroke-width="4"/>
    <path d="M52 210 A40 40 0 0 1 52 290" fill="none" stroke="#fff" stroke-width="3"/>
    <line x1="40" y1="220" x2="40" y2="280" stroke="#fff" stroke-width="5"/>`;
  return `<svg class="court-lines" viewBox="0 0 940 500" preserveAspectRatio="none">
    <g>${half}</g>
    <g transform="translate(940 0) scale(-1 1)">${half}</g>
    <rect x="2" y="2" width="936" height="496" fill="none" stroke="#fff" stroke-width="5"/>
    <line x1="470" y1="0" x2="470" y2="500" stroke="#fff" stroke-width="4"/>
    <circle cx="470" cy="250" r="60" fill="#173a6b" stroke="#fff" stroke-width="4"/>
    <circle cx="470" cy="250" r="20" fill="none" stroke="#f5a524" stroke-width="4"/>
    <text x="470" y="485" text-anchor="middle" font-family="${FONT}" font-size="22" letter-spacing="6" fill="rgba(255,255,255,.55)">COURTSIDE EDGE HQ</text>
    <text x="470" y="30" text-anchor="middle" font-family="${FONT}" font-size="18" letter-spacing="6" fill="rgba(255,255,255,.35)">THE OFFICE</text>
  </svg>`;
}

function hoopSVG(flip) {
  return `<svg width="120" height="230" viewBox="0 0 120 230" style="${flip ? 'transform:scaleX(-1)' : ''}">
    <rect x="${flip ? 92 : 14}" y="200" width="16" height="26" fill="#222"/>
    <rect x="${flip ? 4 : 2}" y="214" width="116" height="16" rx="4" fill="#1d2a44"/>
    <rect x="${flip ? 96 : 18}" y="70" width="8" height="140" fill="#2d3540"/>
    <path d="M${flip ? 100 : 22} 72 L60 72" stroke="#2d3540" stroke-width="8"/>
    <rect x="22" y="18" width="78" height="54" rx="3" fill="rgba(220,235,255,.35)" stroke="#fff" stroke-width="3"/>
    <rect x="47" y="40" width="28" height="22" fill="none" stroke="#e8590c" stroke-width="3"/>
    <ellipse cx="61" cy="78" rx="16" ry="4" fill="none" stroke="#e8590c" stroke-width="3.5"/>
    <path d="M46 79 L52 100 L61 102 L70 100 L76 79 M52 80 L56 101 M61 81 L61 102 M70 80 L66 101" stroke="#f4f4f4" stroke-width="1.4" fill="none"/>
  </svg>`;
}

// ---------------------------------------------------------------- agents
function face(a) {
  const s = a.skin, dark = '#1b1410';
  const hairCap = c => `<path d="M56 38 Q56 18 75 18 Q94 18 94 38 Q91 27 75 26 Q59 27 56 38Z" fill="${c}"/>`;
  let hair = '', extra = '', mouth = `<path d="M68 48 Q75 53 82 48" stroke="#2a1a12" stroke-width="2" fill="none" stroke-linecap="round"/>`;
  if (a.look === 'bald') hair = `<ellipse cx="68" cy="29" rx="6" ry="3" fill="rgba(255,255,255,.22)"/>`;
  if (a.look === 'headband') {
    hair = hairCap(dark) + `<rect x="55" y="27" width="40" height="7" rx="3" fill="#fff"/>`;
    extra = `<path d="M58 44 Q60 61 75 62 Q90 61 92 44 Q88 56 75 57 Q62 56 58 44Z" fill="${dark}"/>`;
  }
  if (a.look === 'short') hair = hairCap(dark);
  if (a.look === 'smile') { hair = hairCap(dark); mouth = `<path d="M66 46 Q75 58 84 46 Z" fill="#fff" stroke="#2a1a12" stroke-width="1.6"/>`; }
  if (a.look === 'blond') {
    hair = `<path d="M55 38 Q54 16 75 16 Q96 16 95 38 Q92 24 80 24 Q66 22 58 30Z" fill="#d9b15a"/>`;
    extra = `<path d="M66 47 Q75 43 84 47 Q80 51 75 48.5 Q70 51 66 47Z" fill="#b88d3e"/>`;
  }
  const goggles = a.look === 'goggles' ? `<rect x="55" y="35" width="40" height="4" fill="#222"/>
    <circle cx="68" cy="38" r="6.5" fill="rgba(170,215,255,.5)" stroke="#222" stroke-width="2"/>
    <circle cx="82" cy="38" r="6.5" fill="rgba(170,215,255,.5)" stroke="#222" stroke-width="2"/>` : '';
  if (a.look === 'goggles') hair = `<path d="M57 34 Q57 20 75 20 Q93 20 93 34 Q90 26 75 25 Q60 26 57 34Z" fill="${dark}"/>`;
  return `<circle cx="56" cy="41" r="4" fill="${s}"/><circle cx="94" cy="41" r="4" fill="${s}"/>
    <circle cx="75" cy="40" r="19" fill="${s}"/>${hair}${extra}
    <circle cx="68" cy="39" r="2" fill="#1a1a1a"/><circle cx="82" cy="39" r="2" fill="#1a1a1a"/>${mouth}${goggles}`;
}

// The jersey: a basketball tank top in team colours, wordmark and number on the front.
function jersey(a, x = 0, y = 0) {
  const J = a.jersey;
  return `<g transform="translate(${x} ${y})">
    <path d="M50 70 Q55 64 62 64 Q75 80 88 64 Q95 64 100 70 L104 88 Q99 92 99 100 L99 150 L51 150 L51 100 Q51 92 46 88 Z"
      fill="${J.body}" stroke="${J.trim}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M62 64 Q75 80 88 64" fill="none" stroke="${J.trim}" stroke-width="3.5"/>
    <text x="75" y="93" text-anchor="middle" font-family="${FONT}" font-size="${J.word.length > 5 ? 8.5 : 10}" letter-spacing=".5" fill="${J.number}">${J.word}</text>
    <text x="75" y="126" text-anchor="middle" font-family="${FONT}" font-size="29" fill="${J.number}" stroke="${J.trim}" stroke-width="1.2" paint-order="stroke">${a.num}</text>
  </g>`;
}

function screen(id) {
  const g = {
    jordan: `<text x="134" y="96" font-family="${FONT}" font-size="7" fill="#f5a524">TONIGHT'S SLATE</text>
      ${[0, 1, 2, 3].map(i => `<rect x="134" y="${100 + i * 5}" width="${40 - i * 6}" height="2.5" fill="#8b98a9"/><circle cx="${180}" cy="${101 + i * 5}" r="1.6" fill="${i === 1 ? '#ef4d4d' : '#2fbf71'}"/>`).join('')}`,
    lebron: ['G', 'F', 'C'].map((p, i) => `<text x="${138 + i * 16}" y="95" font-size="6" font-weight="700" fill="#ffcf70">${p}</text>
      ${[0, 1, 2, 3].slice(0, 4 - i).map(r => `<rect x="${134 + i * 16}" y="${98 + r * 5}" width="12" height="3.5" rx="1" fill="${r === 0 ? '#ffcf3f' : '#4b5a6e'}"/>`).join('')}`).join(''),
    kobe: [9, 14, 7, 16, 12, 18].map((h, i) => `<rect x="${135 + i * 8}" y="${118 - h}" width="6" height="${h}" fill="${h > 11 ? '#2fbf71' : '#ef4d4d'}"/>`).join('')
      + `<line x1="133" y1="107" x2="183" y2="107" stroke="#ffcf70" stroke-dasharray="2 2"/>`,
    bird: `<rect x="133" y="89" width="25" height="30" fill="#007A33"/><rect x="158" y="89" width="25" height="30" fill="#c8102e"/>
      <text x="158" y="108" text-anchor="middle" font-family="${FONT}" font-size="10" fill="#fff">VS</text>`,
    magic: ['#ef4d4d', '#f5a524', '#ef4d4d', '#2fbf71'].map((c, i) => `<circle cx="137" cy="${95 + i * 7}" r="2.2" fill="${c}"/>
      <rect x="142" y="${93.5 + i * 7}" width="${34 - (i % 2) * 8}" height="3" fill="#8b98a9"/>`).join('')
      + `<text x="168" y="95" font-size="6" font-weight="700" fill="#ff8080">+</text>`,
  };
  return `<g class="screen">${g[id] || ''}</g>`;
}

function agentSVG(a) {
  const J = a.jersey, s = a.skin;
  const tall = a.look === 'goggles' ? -14 : 0;          // Kareem stands a head above everyone
  const boss = a.desk === 'boss', servers = a.desk === 'servers';
  const chair = boss ? `<rect x="38" y="40" width="74" height="110" rx="14" fill="#1a1d23" stroke="#c9a640" stroke-width="2"/>`
    : `<rect x="42" y="${72 + tall}" width="66" height="80" rx="12" fill="#1c1f26" stroke="#2b303a" stroke-width="2"/>`;
  const rack = servers ? `<g><rect x="138" y="30" width="48" height="170" rx="3" fill="#161a21" stroke="#3a4150" stroke-width="2"/>
      ${[0, 1, 2, 3, 4, 5].map(i => `<rect x="143" y="${38 + i * 17}" width="38" height="12" rx="1.5" fill="#222935"/>
        <circle class="blink ${['', 'b2', 'b3'][i % 3]}" cx="${149}" cy="${44 + i * 17}" r="2" fill="${i === 4 ? '#f5a524' : '#2fbf71'}"/>
        <circle class="blink ${['b3', '', 'b2'][i % 3]}" cx="${156}" cy="${44 + i * 17}" r="2" fill="#4ea1ff"/>
        <rect x="162" y="${42 + i * 17}" width="15" height="3" fill="#3a4150"/>`).join('')}
      <text x="162" y="150" text-anchor="middle" font-family="${FONT}" font-size="7" fill="#8b98a9">DATA</text></g>` : '';
  const monitor = servers ? '' : `<rect x="152" y="118" width="7" height="18" fill="#30343c"/>
    <rect x="141" y="132" width="29" height="4" rx="2" fill="#30343c"/>
    <rect x="129" y="84" width="58" height="38" rx="3" fill="#0b0f15" stroke="#4a4f59" stroke-width="2.5"/>${screen(a.id)}`;
  const trophies = boss ? [0, 1, 2, 3, 4, 5].map(i => `<g transform="translate(${8 + i * 5.2} 121)">
      <path d="M0 0 H4.4 V3 Q4.4 6 2.2 6 Q0 6 0 3Z" fill="#f2c94c"/><rect x="1.6" y="6" width="1.2" height="3" fill="#d4a72c"/><rect x="0.4" y="9" width="3.6" height="2" fill="#a67c1b"/></g>`).join('') : '';
  const deskW = servers ? 132 : 184;
  return `<svg width="192" height="205" viewBox="0 0 192 205">
    ${chair}${rack}
    <g transform="translate(0 ${tall})">
      <rect x="36" y="78" width="13" height="58" rx="6" fill="${s}"/><rect x="101" y="78" width="13" height="58" rx="6" fill="${s}"/>
      <rect x="67" y="55" width="16" height="13" fill="${s}"/>
      ${jersey(a)}${face(a)}
    </g>
    <rect x="4" y="134" width="${deskW}" height="10" rx="3" fill="${boss ? '#2a2a2a' : '#7a5232'}"/>
    <rect x="10" y="144" width="${deskW - 12}" height="56" rx="3" fill="${boss ? '#1b1b1b' : '#5a3b22'}"/>
    <rect x="10" y="150" width="${deskW - 12}" height="4" fill="${J.body}" stroke="${J.trim}" stroke-width=".8"/>
    <circle cx="42" cy="137" r="6" fill="${s}"/><circle cx="108" cy="137" r="6" fill="${s}"/>
    ${trophies}${monitor}
    <rect x="35" y="166" width="80" height="19" rx="3" fill="#111" stroke="#c9a640" stroke-width="1.5"/>
    <text x="75" y="179" text-anchor="middle" font-family="${FONT}" font-size="9" letter-spacing="1" fill="#f2c94c">${esc(lastName(a.name).toUpperCase())}</text>
  </svg>`;
}

// ---------------------------------------------------------------- the scene
function station(x, y, inner, cls = '', id = '') {
  return `<div class="station ${cls}" ${id ? `data-agent="${id}"` : ''} style="left:${x}px;top:${y}px">
    <div class="spot"></div><div class="ring"></div><div class="upright">${inner}</div></div>`;
}

function buildCourt() {
  const banned = JSON.parse(localStorage.getItem('courtside-edge.banned.v1') || '[]');
  const active = banned.filter(b => !b.redeemedAt);
  const board = `<div class="board">
      <div class="board-title">MJ'S GRUDGE BOARD</div>
      <div class="board-notes">${active.slice(0, 6).map(b => `<div class="note"><s>${esc(b.name)}</s></div>`).join('') || '<div class="note">Nobody… yet</div>'}</div>
      <div class="board-count">${active.length} in the doghouse${banned.length - active.length ? ` · ${banned.length - active.length} redeemed` : ''}</div>
    </div><div class="board-legs"><span></span><span></span></div>`;
  $('#court').innerHTML = courtLines()
    + station(20, 250, hoopSVG(false), 'hoop')
    + station(920, 250, hoopSVG(true), 'hoop')
    + station(BOARD_SPOT[0], BOARD_SPOT[1], board, 'board-st')
    + AGENTS.map(a => station(SPOTS[a.id][0], SPOTS[a.id][1],
      `<div class="bubble" data-bubble="${a.id}">…</div>${agentSVG(a)}`, `agent ${a.id === selected ? 'selected' : ''}`, a.id)).join('');
  AGENTS.forEach(a => $(`.station[data-agent="${a.id}"]`).style.setProperty('--ring', a.jersey.body === '#0b0b0b' ? a.jersey.number : a.jersey.body));
  $$('.station.agent .upright').forEach(u => u.onclick = () => select(u.parentElement.dataset.agent));
  $('.board-st .upright').onclick = () => { location.href = '/#banned'; };
  $('.board-st .upright').title = 'Open the Banned List';
  paintStatus();
}

function select(id) {
  selected = id;
  $$('.station.agent').forEach(s => s.classList.toggle('selected', s.dataset.agent === id));
  $$('.strip-btn').forEach(b => b.classList.toggle('on', b.dataset.agent === id));
  renderPanel();
}

const TAB_NAMES = { teams: 'Teams & Rosters', player: 'Player Form', h2h: 'Head-to-Head', injuries: 'Injury Report', banned: 'Banned List' };

function renderPanel() {
  const a = AGENTS.find(x => x.id === selected);
  const st = status[a.id] || {};
  const jc = a.jersey.body === '#0b0b0b' ? '#3a0d12' : a.jersey.body;
  $('#panel').style.setProperty('--jc', jc);
  $('#panel').innerHTML = `
    <div class="ap-head">
      <svg width="86" height="96" viewBox="40 58 70 96">${jersey(a)}</svg>
      <div><div class="ap-name">${esc(a.name)}</div><div class="ap-title">${esc(a.title)}</div>
        <div class="ap-wear">Wearing: ${esc(a.jersey.team)} #${a.num}</div></div>
    </div>
    <div class="ap-body">
      <p class="ap-tag">${esc(a.tag)}</p>
      <h4>Right now</h4>
      <div class="ap-status ${st.warn ? 'warn' : ''}">${st.detail || 'Checking in…'}</div>
      <h4>His job</h4>
      <ul>${a.duties.map(d => `<li>${esc(d)}</li>`).join('')}</ul>
      <div class="ap-actions">
        ${a.tab ? `<a class="btn" href="/#${a.tab}">Open ${esc(TAB_NAMES[a.tab])} →</a>` : ''}
        <div class="ap-file">Role prompt: <code>${esc(a.file)}</code></div>
      </div>
    </div>`;
}

function renderStrip() {
  $('#strip').innerHTML = AGENTS.map(a => `<button class="strip-btn ${a.id === selected ? 'on' : ''}" data-agent="${a.id}"
      style="--jc:${a.jersey.body === '#0b0b0b' ? a.jersey.number : a.jersey.body}">
      <svg width="34" height="40" viewBox="40 58 70 96">${jersey(a)}</svg>
      <div><div class="sn">${esc(lastName(a.name))}</div><div class="st">${esc(a.title.split('·')[0].trim())}</div></div></button>`).join('');
  $$('.strip-btn').forEach(b => b.onclick = () => select(b.dataset.agent));
}

// ---------------------------------------------------------------- live status
async function loadStatus() {
  const checks = {};
  const [teams, scoreboard, reports] = await Promise.all([
    getJSON(`${ESPN}/teams`).then(d => { checks.espnTeams = true; return d.sports[0].leagues[0].teams; }).catch(() => { checks.espnTeams = false; return null; }),
    getJSON(`${ESPN}/scoreboard`).then(d => { checks.scoreboard = true; return d; }).catch(() => { checks.scoreboard = false; return null; }),
    fetchReportList().then(d => { checks.nbaReports = true; return d; }).catch(() => { checks.nbaReports = false; return null; }),
  ]);
  const bans = JSON.parse(localStorage.getItem('courtside-edge.banned.v1') || '[]').filter(b => !b.redeemedAt);

  const games = scoreboard?.events || [];
  const live = games.filter(e => e.status?.type?.state === 'in').length;
  status.jordan = {
    bubble: games.length ? `${games.length} game${games.length > 1 ? 's' : ''} on today's slate` : 'No games today. Film day.',
    detail: `${games.length ? `<b>Today's slate:</b> ${games.map(e => esc(e.shortName)).join(' · ')}${live ? ` <br>${live} in progress right now.` : ''}`
      : 'No games on the schedule today.'}<br><b>Banned List:</b> ${bans.length} player${bans.length === 1 ? '' : 's'} in the doghouse.`,
  };

  status.lebron = teams
    ? { bubble: `${teams.length} teams on the board`, detail: `Tracking all <b>${teams.length}</b> NBA teams and their rosters, sorted by Guard / Forward / Center with starters marked ★.` }
    : { bubble: 'Can\'t reach ESPN', detail: 'The ESPN teams feed isn\'t answering right now.', warn: true };

  const k = note('kobe');
  status.kobe = k
    ? { bubble: `Studying ${lastName(k.player)}'s film`, detail: `Last film session: <b>${esc(k.player)}</b> (${esc(k.team)}) · last ${k.n}: <b>${k.pts}</b> PTS vs ${k.seasonPts} season.` }
    : { bubble: 'Ready for film', detail: 'Pick a player on the Player Form tab and Kobe breaks down his last 5 or 10 games.' };

  const b = note('bird');
  status.bird = b
    ? { bubble: `${b.a} vs ${b.b}`, detail: `Last matchup studied: <b>${esc(b.a)} vs ${esc(b.b)}</b>. ${esc(b.lead)} (${b.games} game${b.games === 1 ? '' : 's'} played).` }
    : { bubble: 'Who\'s playing who?', detail: 'Pick two teams on the Head-to-Head tab to compare every meeting this season.' };

  const latest = reports?.reports?.[reports.reports.length - 1];
  const m = note('magic');
  status.magic = latest
    ? { bubble: `${latest.label} report is in`, detail: `Latest official report: <b>${esc(latest.label)} ET</b> (${reports.reports.length} posted today).`
        + (m && m.report === latest.label && m.day === reports.label ? `<br>Out <b>${m.out}</b> · Doubtful <b>${m.doubtful}</b> · Questionable <b>${m.questionable}</b>` : '<br>Open the Injury Report tab for the full list.') }
    : { bubble: 'No report yet today', detail: 'The NBA hasn\'t posted an injury report yet today.', warn: !checks.nbaReports };

  const ok = Object.values(checks).filter(Boolean).length, total = Object.keys(checks).length;
  status.kareem = {
    bubble: ok === total ? 'All feeds healthy ✓' : `⚠ ${total - ok} feed${total - ok > 1 ? 's' : ''} down`,
    warn: ok !== total,
    detail: `<b>Data checks (${ok}/${total} passing):</b><br>${[['espnTeams', 'ESPN teams & rosters'], ['scoreboard', 'ESPN scoreboard'], ['nbaReports', 'NBA injury report files']]
      .map(([key, label]) => `${checks[key] ? '✅' : '⚠️'} ${label}`).join('<br>')}`,
  };
  paintStatus();
  renderPanel();
}

function paintStatus() {
  $$('[data-bubble]').forEach(el => {
    const st = status[el.dataset.bubble];
    el.textContent = st?.bubble || '…';
    el.classList.toggle('warn', !!st?.warn);
  });
}

// ---------------------------------------------------------------- layout + boot
function fit() {
  const stage = $('#stage');
  const s = Math.min(1.25, stage.clientWidth / 1000);
  $('#stage-inner').style.transform = `scale(${s})`;
  stage.style.height = `${570 * s}px`;
}

function tick() {
  $('#clock').textContent = new Date().toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' }) + ' ET';
}

buildCourt();
renderStrip();
renderPanel();
fit();
tick();
window.addEventListener('resize', fit);
setInterval(tick, 30 * 1000);
loadStatus();
setInterval(loadStatus, 2 * 60 * 1000);
window.addEventListener('storage', e => { if (e.key?.startsWith('courtside-edge.')) { buildCourt(); loadStatus(); } });
