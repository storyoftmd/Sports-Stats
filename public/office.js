// The Office: Courtside Edge HQ. The NBA agents work at desks on a basketball court, the NFL agents on a football field,
// each in his team's jersey. Switch with the Court / Field buttons (or ?sport=nfl).
import { AGENTS, NFL_AGENTS } from './agents.js';
import { fetchReportList } from './reports.js';

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
const ESPN_NFL = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';
let mode = (() => {
  const q = new URLSearchParams(location.search).get('sport');
  if (q) return q === 'nfl' ? 'nfl' : 'nba';
  try { return localStorage.getItem('courtside-edge.sport') === 'nfl' ? 'nfl' : 'nba'; } catch { return 'nba'; }
})();
const team = () => mode === 'nfl' ? NFL_AGENTS : AGENTS;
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
// The football field: 100 yards between the goal lines (x 80 to 860), end zones either side.
const SPOTS_NFL = {
  montana: [150, 255],   // left end zone, next to the server rack
  jimbrown: [320, 135], rice: [320, 390],
  brady: [470, 262],     // the 50-yard line: the boss desk
  manning: [620, 135], lt: [620, 390],
  payton: [790, 390],
};
const BOARD_SPOT_NFL = [790, 140];   // Brady's playbook

let selected = mode === 'nfl' ? 'brady' : 'jordan';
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

function fieldLines() {
  const X = yd => 80 + yd * 7.8;
  const stripes = Array.from({ length: 20 }, (_, i) => `<rect x="${X(i * 5)}" y="0" width="39.5" height="500" fill="${i % 2 ? '#2f7d3a' : '#2a7234'}"/>`).join('');
  const lines = Array.from({ length: 21 }, (_, i) => `<line x1="${X(i * 5)}" y1="0" x2="${X(i * 5)}" y2="500" stroke="rgba(255,255,255,${i % 2 ? .45 : .85})" stroke-width="${i % 2 ? 2 : 3}"/>`).join('');
  const hashes = Array.from({ length: 99 }, (_, i) => `<line x1="${X(i + 1)}" y1="186" x2="${X(i + 1)}" y2="196" stroke="#fff" stroke-width="1.5"/><line x1="${X(i + 1)}" y1="304" x2="${X(i + 1)}" y2="314" stroke="#fff" stroke-width="1.5"/>`).join('');
  const nums = [10, 20, 30, 40, 50, 40, 30, 20, 10].map((n, i) => `<text x="${X((i + 1) * 10)}" y="70" text-anchor="middle" font-family="${FONT}" font-size="30" fill="rgba(255,255,255,.8)">${n}</text>
    <text x="${X((i + 1) * 10)}" y="452" text-anchor="middle" font-family="${FONT}" font-size="30" fill="rgba(255,255,255,.8)" transform="rotate(180 ${X((i + 1) * 10)} 441)">${n}</text>`).join('');
  return `<svg class="court-lines" viewBox="0 0 940 500" preserveAspectRatio="none">
    ${stripes}
    <rect x="0" y="0" width="80" height="500" fill="#173a6b"/><rect x="860" y="0" width="80" height="500" fill="#173a6b"/>
    <text x="40" y="250" text-anchor="middle" dominant-baseline="middle" font-family="${FONT}" font-size="34" letter-spacing="8" fill="rgba(255,255,255,.75)" transform="rotate(-90 40 250)">COURTSIDE</text>
    <text x="900" y="250" text-anchor="middle" dominant-baseline="middle" font-family="${FONT}" font-size="34" letter-spacing="8" fill="#f5a524" transform="rotate(90 900 250)">EDGE</text>
    ${lines}${hashes}${nums}
    <circle cx="470" cy="250" r="46" fill="rgba(255,255,255,.12)" stroke="rgba(255,255,255,.7)" stroke-width="3"/>
    <text x="470" y="258" text-anchor="middle" font-family="${FONT}" font-size="20" fill="#fff">CE</text>
    <rect x="2" y="2" width="936" height="496" fill="none" stroke="#fff" stroke-width="5"/>
    <text x="470" y="490" text-anchor="middle" font-family="${FONT}" font-size="16" letter-spacing="6" fill="rgba(255,255,255,.5)">COURTSIDE EDGE HQ · NFL</text>
  </svg>`;
}

function goalpostSVG(flip) {
  return `<svg width="120" height="230" viewBox="0 0 120 230" style="${flip ? 'transform:scaleX(-1)' : ''}">
    <rect x="52" y="150" width="16" height="72" rx="3" fill="#f2c230" stroke="#a37e12" stroke-width="1.5"/>
    <rect x="44" y="214" width="32" height="12" rx="3" fill="#1d2a44"/>
    <rect x="12" y="118" width="96" height="12" rx="3" fill="#f2c230" stroke="#a37e12" stroke-width="1.5"/>
    <rect x="12" y="6" width="10" height="124" rx="3" fill="#f2c230" stroke="#a37e12" stroke-width="1.5"/>
    <rect x="98" y="6" width="10" height="124" rx="3" fill="#f2c230" stroke="#a37e12" stroke-width="1.5"/>
    <rect x="54" y="128" width="12" height="24" fill="#f2c230"/>
    <path d="M17 7 l-5 -6 l10 0 z M103 7 l-5 -6 l10 0 z" fill="#e8590c"/>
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
  if (a.look === 'brown') hair = hairCap('#5a3a22');
  if (a.look === 'smile') { hair = hairCap(dark); mouth = `<path d="M66 46 Q75 58 84 46 Z" fill="#fff" stroke="#2a1a12" stroke-width="1.6"/>`; }
  if (a.look === 'blond') {
    hair = `<path d="M55 38 Q54 16 75 16 Q96 16 95 38 Q92 24 80 24 Q66 22 58 30Z" fill="#d9b15a"/>`;
    extra = `<path d="M66 47 Q75 43 84 47 Q80 51 75 48.5 Q70 51 66 47Z" fill="#b88d3e"/>`;
  }
  const goggles = a.look === 'goggles' ? `<rect x="55" y="35" width="40" height="4" fill="#222"/>
    <circle cx="68" cy="38" r="6.5" fill="rgba(170,215,255,.5)" stroke="#222" stroke-width="2"/>
    <circle cx="82" cy="38" r="6.5" fill="rgba(170,215,255,.5)" stroke="#222" stroke-width="2"/>` : '';
  if (a.look === 'goggles') hair = `<path d="M57 34 Q57 20 75 20 Q93 20 93 34 Q90 26 75 25 Q60 26 57 34Z" fill="${dark}"/>`;
  if (a.kit === 'football') extra += `<rect x="62" y="43.5" width="10" height="2.6" rx=".8" fill="#111"/><rect x="78" y="43.5" width="10" height="2.6" rx=".8" fill="#111"/>`;   // eye black
  return `<circle cx="56" cy="41" r="4" fill="${s}"/><circle cx="94" cy="41" r="4" fill="${s}"/>
    <circle cx="75" cy="40" r="19" fill="${s}"/>${hair}${extra}
    <circle cx="68" cy="39" r="2" fill="#1a1a1a"/><circle cx="82" cy="39" r="2" fill="#1a1a1a"/>${mouth}${goggles}`;
}

// The jersey: a basketball tank top in team colours, wordmark and number on the front.
function jersey(a, x = 0, y = 0) {
  const J = a.jersey;
  if (a.kit === 'football') return `<g transform="translate(${x} ${y})">
    <path d="M44 70 Q58 62 66 64 Q75 74 84 64 Q92 62 106 70 L115 98 L102 103 L100 150 L50 150 L48 103 L35 98 Z"
      fill="${J.body}" stroke="${J.trim}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M66 64 L75 75 L84 64" fill="none" stroke="${J.trim}" stroke-width="3"/>
    <path d="M38 89 L47 86 M103 86 L112 89" stroke="${J.trim}" stroke-width="4"/>
    <text x="75" y="90" text-anchor="middle" font-family="${FONT}" font-size="${J.word.length > 6 ? 7 : 8.5}" letter-spacing=".5" fill="${J.number}">${J.word}</text>
    <text x="75" y="128" text-anchor="middle" font-family="${FONT}" font-size="32" fill="${J.number}" stroke="${J.trim}" stroke-width="1.2" paint-order="stroke">${a.num}</text>
  </g>`;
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
    // NFL
    brady: `<text x="134" y="96" font-family="${FONT}" font-size="7" fill="#f5a524">WEEK'S SLATE</text>
      ${[0, 1, 2, 3].map(i => `<rect x="134" y="${100 + i * 5}" width="${40 - i * 6}" height="2.5" fill="#8b98a9"/><circle cx="180" cy="${101 + i * 5}" r="1.6" fill="${i === 2 ? '#ef4d4d' : '#2fbf71'}"/>`).join('')}`,
    manning: `<text x="134" y="95" font-family="${FONT}" font-size="6.5" fill="#ffcf70">OMAHA!</text>`
      + ['#2fbf71', '#2fbf71', '#ef4d4d', '#2fbf71'].map((c, i) => `<rect x="134" y="${98 + i * 5}" width="34" height="3" fill="#4b5a6e"/><text x="171" y="${101 + i * 5}" font-size="5" fill="${c}">${c === '#ef4d4d' ? '✗' : '✓'}</text>`).join(''),
    rice: [60, 85, 40, 110, 75, 95].map((h, i) => `<rect x="${135 + i * 8}" y="${118 - h / 6}" width="6" height="${h / 6}" fill="${h > 70 ? '#2fbf71' : '#ef4d4d'}"/>`).join('')
      + `<line x1="133" y1="106.5" x2="183" y2="106.5" stroke="#ffcf70" stroke-dasharray="2 2"/>`,
    jimbrown: ['QB', 'RB', 'WR', 'TE'].map((p, i) => `<text x="${136 + i * 12}" y="95" font-size="5" font-weight="700" fill="#ffcf70">${p}</text>
      ${[0, 1, 2].map(r => `<rect x="${134 + i * 12}" y="${98 + r * 6}" width="10" height="4" rx="1" fill="${r === 0 ? '#ffcf3f' : '#4b5a6e'}"/>`).join('')}`).join(''),
    lt: `<rect x="133" y="89" width="50" height="30" fill="#1f6b35"/>${[0, 1, 2, 3].map(i => `<text x="${139 + i * 11}" y="101" font-size="7" font-weight="700" fill="#fff">O</text><text x="${139 + i * 11}" y="114" font-size="7" font-weight="700" fill="#ffcf70">X</text>`).join('')}`,
    payton: ['#ef4d4d', '#ef4d4d', '#f5a524', '#2fbf71'].map((c, i) => `<circle cx="137" cy="${95 + i * 7}" r="2.2" fill="${c}"/>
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
  const trophies = boss ? Array.from({ length: a.rings || 6 }, (_, i) => `<g transform="translate(${(a.rings > 6 ? 5 : 8) + i * (a.rings > 6 ? 4.7 : 5.2)} 121)">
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

function buildField() {
  const wk = status.week;
  const board = `<div class="board playbook">
      <div class="board-title">BRADY'S PLAYBOOK</div>
      <svg viewBox="0 0 160 70" width="100%" height="70"><g font-family="${FONT}" font-size="13" font-weight="700">
        ${[20, 50, 80, 110, 140].map(x => `<text x="${x}" y="22" text-anchor="middle" fill="#1d4ed8">O</text>`).join('')}
        ${[35, 65, 95, 125].map(x => `<text x="${x}" y="58" text-anchor="middle" fill="#c81e1e">X</text>`).join('')}</g>
        <path d="M20 26 Q22 44 52 40 M140 26 Q150 50 118 52" fill="none" stroke="#1d4ed8" stroke-width="1.6" stroke-dasharray="3 2" marker-end="url(#arr)"/>
        <defs><marker id="arr" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6z" fill="#1d4ed8"/></marker></defs></svg>
      <div class="board-count">${wk ? `${esc(wk.label)} · ${wk.games} games` : 'Loading the week…'}</div>
    </div><div class="board-legs"><span></span><span></span></div>`;
  $('#court').innerHTML = fieldLines()
    + station(20, 250, goalpostSVG(false), 'hoop')
    + station(920, 250, goalpostSVG(true), 'hoop')
    + station(BOARD_SPOT_NFL[0], BOARD_SPOT_NFL[1], board, 'board-st')
    + NFL_AGENTS.map(a => station(SPOTS_NFL[a.id][0], SPOTS_NFL[a.id][1],
      `<div class="bubble" data-bubble="${a.id}">…</div>${agentSVG(a)}`, `agent ${a.id === selected ? 'selected' : ''}`, a.id)).join('');
  NFL_AGENTS.forEach(a => $(`.station[data-agent="${a.id}"]`).style.setProperty('--ring', a.jersey.body === '#FFFFFF' ? a.jersey.number : a.jersey.body));
  $$('.station.agent .upright').forEach(u => u.onclick = () => select(u.parentElement.dataset.agent));
  $('.board-st .upright').onclick = () => { location.href = '/#nfl-parlay'; };
  $('.board-st .upright').title = 'Open the NFL Parlay Builder';
  paintStatus();
}

function buildCourt() {
  $('#court').classList.toggle('field', mode === 'nfl');
  if (mode === 'nfl') return buildField();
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

const TAB_NAMES = { teams: 'Teams & Rosters', player: 'Player Form', h2h: 'Head-to-Head', injuries: 'Injury Report', banned: 'Banned List',
  'nfl-parlay': 'NFL Parlay Builder', 'nfl-check': 'NFL Check My Parlay', 'nfl-player': 'NFL Player Form', 'nfl-teams': 'NFL Teams & Rosters',
  'nfl-game': "This Week's Games", 'nfl-injuries': 'NFL Injury Report' };

function renderPanel() {
  const a = team().find(x => x.id === selected);
  const st = status[a.id] || {};
  const jc = a.jersey.body === '#0b0b0b' ? '#3a0d12' : a.jersey.body === '#FFFFFF' ? a.jersey.number : a.jersey.body;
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
  $('#strip').innerHTML = team().map(a => `<button class="strip-btn ${a.id === selected ? 'on' : ''}" data-agent="${a.id}"
      style="--jc:${a.jersey.body === '#0b0b0b' || a.jersey.body === '#FFFFFF' ? a.jersey.number : a.jersey.body}">
      <svg width="34" height="40" viewBox="40 58 70 96">${jersey(a)}</svg>
      <div><div class="sn">${esc(lastName(a.name))}</div><div class="st">${esc(a.title.split('·')[0].trim())}</div></div></button>`).join('');
  $$('.strip-btn').forEach(b => b.onclick = () => select(b.dataset.agent));
}

// ---------------------------------------------------------------- live status
async function loadStatusNfl() {
  const checks = {};
  const ok = (k, p) => p.then(d => { checks[k] = true; return d; }).catch(() => { checks[k] = false; return null; });
  const [teams, sb, inj, il] = await Promise.all([
    ok('teams', getJSON(`${ESPN_NFL}/teams`)), ok('scoreboard', getJSON(`${ESPN_NFL}/scoreboard`)), ok('injuries', getJSON(`${ESPN_NFL}/injuries`)),
    ok('islandluck', getJSON('https://eu.offering-api.kambicdn.com/offering/v2018/islandluck/listView/american_football/nfl/all/all/matches.json?lang=en_US&market=BS&client_id=200&channel_id=1&useCombined=true')),
  ]);
  const games = sb?.events || [], live = games.filter(e => e.status?.type?.state === 'in').length, left = games.filter(e => e.status?.type?.state === 'pre').length;
  const label = sb?.week?.text || (sb?.week?.number ? `Week ${sb.week.number}` : 'This week');
  status.week = sb ? { label, games: games.length } : null;
  status.brady = { bubble: games.length ? `${label}: ${games.length} games` : 'Bye week for the league',
    detail: games.length ? `<b>${esc(label)}:</b> ${games.map(e => esc(e.shortName)).join(' · ')}<br>${live ? `${live} in progress · ` : ''}${left} still to kick off.` : 'No games on the schedule this week.' };
  status.manning = { bubble: 'Reading slips pre-snap', detail: 'Paste any NFL slip on <b>Check My Parlay</b> and Peyton grades every leg: form, matchup, injuries and price.' };
  status.rice = { bubble: 'Running the route tree', detail: 'Pick a player on <b>Player Form</b> for every game this season, every stat, and how often he clears a line.' };
  const nT = teams?.sports?.[0]?.leagues?.[0]?.teams?.length;
  status.jimbrown = nT ? { bubble: `${nT} teams, ${nT} depth charts`, detail: `Tracking all <b>${nT}</b> NFL rosters: offense, defense, special teams, injured reserve and practice squad, with depth-chart starters ★.` }
    : { bubble: 'Can\'t reach ESPN', detail: 'The ESPN teams feed isn\'t answering right now.', warn: true };
  status.lt = { bubble: live ? `${live} game${live > 1 ? 's' : ''} live now` : `${left} matchups to scout`, detail: `Open <b>This Week's Games</b> for every matchup: team comparison, defense ranks vs the pass and the run, and each player's last 5.` };
  const rows = (inj?.injuries || []).flatMap(t => t.injuries || []).filter(i => !/^active$/i.test(i.status || ''));
  const cnt = re => rows.filter(i => re.test(i.status || '')).length;
  status.payton = inj ? { bubble: `${cnt(/^out/i)} out · ${cnt(/^quest/i)} questionable`, detail: `Every team's list: Out <b>${cnt(/^out/i)}</b> · Doubtful <b>${cnt(/^doubt/i)}</b> · Questionable <b>${cnt(/^quest/i)}</b> · Injured Reserve <b>${cnt(/reserve/i)}</b>.` }
    : { bubble: 'Injury feed down', detail: 'ESPN\'s injury feed isn\'t answering.', warn: true };
  const n = Object.values(checks).filter(Boolean).length, total = Object.keys(checks).length;
  status.montana = { bubble: n === total ? 'All feeds healthy ✓' : `⚠ ${total - n} feed${total - n > 1 ? 's' : ''} down`, warn: n !== total,
    detail: `<b>Data checks (${n}/${total} passing):</b><br>${[['teams', 'ESPN teams & rosters'], ['scoreboard', 'ESPN NFL scoreboard'], ['injuries', 'ESPN NFL injuries'], ['islandluck', `Island Luck NFL odds${il ? ` (${(il.events || []).length} games)` : ''}`]]
      .map(([k, l]) => `${checks[k] ? '✅' : '⚠️'} ${l}`).join('<br>')}` };
  if (mode === 'nfl') { buildCourt(); renderPanel(); }
}

async function loadStatus() {
  if (mode === 'nfl') return loadStatusNfl();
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

function setMode(m) {
  mode = m;
  selected = m === 'nfl' ? 'brady' : 'jordan';
  $$('.office-switch button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  $('.brand-sub').textContent = m === 'nfl' ? 'Courtside Edge HQ · the NFL agents on the field' : 'Courtside Edge HQ · the agents on the floor';
  const u = new URL(location.href); u.searchParams.set('sport', m); history.replaceState(null, '', u);
  buildCourt(); renderStrip(); renderPanel(); loadStatus();
}
$$('.office-switch button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
$$('.office-switch button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
if (mode === 'nfl') $('.brand-sub').textContent = 'Courtside Edge HQ · the NFL agents on the field';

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
