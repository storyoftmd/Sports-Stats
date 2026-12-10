// Site status: checks every data source the site depends on, through the same server routes the site uses.
import { fetchReportList } from './reports.js';

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
const ESPN_API = 'https://site.api.espn.com/apis';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const viaProxy = async u => {
  const r = await fetch(`/api/proxy?u=${encodeURIComponent(u)}&_=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) { let m = `HTTP ${r.status}`; try { m = (await r.json()).error || m; } catch { } throw new Error(m); }
  return r;
};

// [name, what it powers, check that resolves to a short detail string]
const CHECKS = [
  ['ESPN teams', 'Team list, logos', async () => `${(await (await viaProxy(`${ESPN}/teams`)).json()).sports[0].leagues[0].teams.length} teams`],
  ['ESPN scoreboard', "Today's games, scores, odds", async () => `${(await (await viaProxy(`${ESPN}/scoreboard`)).json()).events.length} games today`],
  ['ESPN news', 'Latest news on Home', async () => `${(await (await viaProxy(`${ESPN}/news?limit=5`)).json()).articles.length} stories`],
  ['ESPN rosters', 'Teams & Rosters', async () => `${(await (await viaProxy(`${ESPN}/teams/2/roster`)).json()).athletes.length} players (Celtics)`],
  ['ESPN depth charts', 'Starter stars, projected matchups', async () => `${Object.keys((await (await viaProxy(`${ESPN_API}/site/v2/sports/basketball/nba/teams/2/depthcharts`)).json()).depthchart?.[0]?.positions || {}).length} positions`],
  ['ESPN game logs', 'Player Form, best spots, slip', async () => `${Object.keys((await (await viaProxy(`${ESPN_API}/common/v3/sports/basketball/nba/athletes/3917376/gamelog`)).json()).events || {}).length} games (Jaylen Brown)`],
  ['ESPN injuries', 'Injury notes & return dates', async () => `${(await (await viaProxy(`${ESPN}/injuries`)).json()).injuries?.length ?? 0} teams listed`],
  ['NBA injury reports', 'Official report list', async () => { const d = await fetchReportList(); window.__latest = d.reports.at(-1); return `${d.reports.length} reports today`; }],
  ['NBA report PDF', 'Opening the latest report', async () => {
    const l = window.__latest; if (!l) return 'No report posted yet today';
    const r = await viaProxy(l.url); return `${l.label} ET · ${Math.round((await r.arrayBuffer()).byteLength / 1024)} KB`;
  }],
];

async function run() {
  $('#st-run').disabled = true;
  $('#st-list').innerHTML = CHECKS.map(([n, w], i) => `<div class="st-row" id="st-${i}"><span class="st-dot"></span>
    <div><div class="st-name">${esc(n)}</div><div class="st-what">${esc(w)} · checking…</div></div><div class="st-ms">…</div></div>`).join('');
  const results = [];
  for (let i = 0; i < CHECKS.length; i++) {   // in order: the PDF check needs the report list first
    const [n, w, fn] = CHECKS[i], t0 = performance.now();
    let ok = true, detail;
    try { detail = await fn(); } catch (e) { ok = false; detail = e.message || String(e); }
    const ms = Math.round(performance.now() - t0);
    const cls = !ok ? 'bad' : ms > 4000 ? 'slow' : 'ok';
    results.push(cls);
    $(`#st-${i}`).innerHTML = `<span class="st-dot ${cls}"></span>
      <div><div class="st-name">${esc(n)}</div><div class="st-what">${esc(w)}${ok ? ` · ${esc(detail)}` : ''}</div>
        ${ok ? '' : `<div class="st-err">${esc(detail)}</div>`}</div><div class="st-ms">${ok ? `${ms} ms` : 'Down'}</div>`;
  }
  const bad = results.filter(r => r === 'bad').length, slow = results.filter(r => r === 'slow').length;
  const b = $('#st-banner');
  b.className = `st-banner ${bad ? 'bad' : slow ? 'warn' : 'ok'}`;
  b.innerHTML = (bad ? `${bad} data source${bad > 1 ? 's are' : ' is'} down` : slow ? 'Everything works, but some sources are slow' : 'All systems go')
    + `<small>Checked ${new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</small>`;
  $('#st-run').disabled = false;
}

$('#st-run').onclick = run;
run();
setInterval(() => { if (!document.hidden) run(); }, 60000);
