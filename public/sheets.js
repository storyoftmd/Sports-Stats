// My Sheets: parlays a visitor follows (✓ Follow on any Parlay Builder ticket, NBA or NFL, props or moneyline).
// Saved only in this browser (localStorage), never on a server. After the games, every leg is graded from ESPN:
// props from the player's game log, moneylines from the final score. The page keeps the visitor's record:
// won / lost, legs hit, profit on $10 a sheet, and how each rating band (safest to longshot) has really done.

const KEY = 'courtside-edge.sheets.v1';
const ESPN = { nba: 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba', nfl: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl' };
const BANDS = [[85, 101, '85+ · safest'], [70, 85, '70–84'], [50, 70, '50–69'], [0, 50, 'Under 50 · longshots']];
let H = null, filter = 'all';
const pending = new Map();   // signature → sheet, for Follow buttons currently on screen

const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const save = list => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { } };
const legKey = l => l.kind === 'ml' ? `ml:${l.teamId}:${l.ev}` : `p:${l.pid}:${l.stat}:${l.line}:${l.ev}`;
const sigOf = s => `${s.sport}|${s.type}|${s.legs.map(legKey).sort().join(',')}`;
const usOf = dec => !dec ? '' : dec >= 2 ? `+${Math.round((dec - 1) * 100)}` : `${Math.round(-100 / (dec - 1))}`;
const ymdET = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '');

export function initSheets(helpers) {
  H = helpers;
  // One click handler for every Follow button the builders draw.
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-follow]');
    if (!b) return;
    const sig = b.dataset.follow, list = load(), i = list.findIndex(s => s.sig === sig);
    if (i >= 0) list.splice(i, 1);
    else { const s = pending.get(sig); if (!s) return; list.unshift({ ...s, sig, id: `${Date.now()}${Math.random().toString(36).slice(2, 6)}`, at: new Date().toISOString() }); }
    save(list);
    document.querySelectorAll(`[data-follow="${CSS.escape(sig)}"]`).forEach(x => paintBtn(x, i < 0));
    updateCount();
  });
  updateCount();
}

function paintBtn(b, on) {
  b.classList.toggle('on', on);
  b.innerHTML = on ? '✓ Following <span class="muted">· in My Sheets</span>' : '✓ Follow this sheet';
}

// HTML for a Follow button on a ticket. sheet: { sport, type: 'props' | 'ml', title, label, setting, chance, dec, src, legs }
export function followBtn(sheet) {
  const sig = sigOf(sheet);
  pending.set(sig, sheet);
  const on = load().some(s => s.sig === sig);
  return `<button class="btn ghost sm follow-btn ${on ? 'on' : ''}" data-follow="${H.esc(sig)}">${on ? '✓ Following <span class="muted">· in My Sheets</span>' : '✓ Follow this sheet'}</button>`;
}

function updateCount() {
  const n = load().length, t = document.querySelector('.tab[data-tab="sheets"] small');
  if (t) t.textContent = n ? `${n} followed` : 'Parlays you follow';
}

// ---------------------------------------------------------------- grading
// A sheet: lost as soon as one leg misses; won when every leg hit (void legs, e.g. a player who didn't play, drop out).
function sheetState(s) {
  const r = s.legs.map(l => l.res);
  if (r.includes('miss')) return 'lost';
  if (r.every(x => x === 'hit' || x === 'void')) return r.every(x => x === 'void') ? 'void' : 'won';
  return r.some(x => x === 'live') ? 'live' : 'pending';
}
const paidDec = s => s.legs.filter(l => l.res !== 'void').reduce((t, l) => t * (l.dec || 1), 1);
const profit = s => { const st = sheetState(s); return st === 'won' ? 10 * (paidDec(s) - 1) : st === 'lost' ? -10 : 0; };

async function grade(list) {
  const open = list.flatMap(s => s.legs.filter(l => !['hit', 'miss', 'void'].includes(l.res)).map(l => ({ s, l })));
  if (!open.length) return false;
  // One scoreboard per sport and game day (US Eastern), for game status and moneyline winners.
  const days = {};
  for (const { s, l } of open) (days[`${s.sport}|${ymdET(l.date)}`] ||= []).push(l);
  const evs = {};
  await H.pool(Object.keys(days), 4, async k => {
    const [sp, ymd] = k.split('|');
    try { for (const e of (await H.getJSON(`${ESPN[sp]}/scoreboard?dates=${ymd}`)).events || []) evs[e.id] = e; } catch { }
  });
  let changed = false;
  await H.pool(open, 6, async ({ s, l }) => {
    const e = evs[l.ev], c = e?.competitions?.[0], st = c?.status?.type;
    if (!e) return;
    if (st?.state === 'pre') { l.res = 'pending'; return; }
    if (st?.state === 'in') {
      l.res = 'live';
      l.live = c.competitors.map(x => `${x.team.abbreviation} ${x.score}`).join(' – ');
      return;
    }
    if (!st?.completed) return;
    if (/postpon|cancel/i.test(st.description || '')) { l.res = 'void'; l.note = st.description; changed = true; return; }
    if (l.kind === 'ml') {
      const me = c.competitors.find(x => String(x.team.id) === String(l.teamId)), them = c.competitors.find(x => x !== me);
      l.final = `${me.team.abbreviation} ${me.score} – ${them.team.abbreviation} ${them.score}`;
      l.res = +me.score === +them.score ? 'void' : me.winner ? 'hit' : 'miss';
      changed = true;
      return;
    }
    const val = await H.graders[s.sport](l).catch(() => undefined);
    if (val == null) {
      // Not in his game log: give ESPN a few hours after the final, then it's a "did not play" (books void those legs).
      if (Date.now() - new Date(e.date) > 8 * 3600e3) { l.res = 'void'; l.note = "Didn't play"; changed = true; }
      else l.res = 'live';
      return;
    }
    l.val = val; l.res = (l.side === 'under' ? val < l.line : val > l.line) ? 'hit' : 'miss';
    changed = true;
  });
  return changed;
}

// ---------------------------------------------------------------- page
const pct = (a, b) => b ? `${Math.round(100 * a / b)}%` : '–';
const money = x => `${x < 0 ? '−' : x > 0 ? '+' : ''}$${Math.abs(x).toFixed(2)}`;

function summary(list) {
  const done = list.filter(s => ['won', 'lost'].includes(sheetState(s)));
  const won = done.filter(s => sheetState(s) === 'won').length;
  const legs = list.flatMap(s => s.legs).filter(l => l.res === 'hit' || l.res === 'miss');
  const hits = legs.filter(l => l.res === 'hit').length;
  const pl = done.reduce((t, s) => t + profit(s), 0);
  const exp = done.length ? done.reduce((t, s) => t + (s.chance || 0), 0) / done.length : 0;
  return { done, won, lost: done.length - won, legs: legs.length, hits, pl, exp, open: list.length - done.length };
}

export async function renderSheets() {
  const view = H.$('#sheets-view');
  if (!view) return;
  const draw = () => {
    updateCount();
    const all = load(), list = all.filter(s => filter === 'all' || s.sport === filter), m = summary(list);
    // Lotto tickets get their own row; the rest go by the rating they were built at.
    const bands = [...BANDS, [null, null, '🎟️ Lotto tickets']].map(([lo, hi, name]) => {
      const b = list.filter(s => lo === null ? s.setting === 'lotto' : s.setting !== 'lotto' && (s.setting ?? 0) >= lo && (s.setting ?? 0) < hi), x = summary(b);
      return b.length ? `<tr><td><b>${name}</b></td><td>${b.length}</td><td>${x.won}–${x.lost}${x.open ? ` <span class="muted">(${x.open} open)</span>` : ''}</td>
        <td><b>${pct(x.won, x.done.length)}</b></td><td class="muted">${x.done.length ? `${Math.round(x.exp * 100)}%` : '–'}</td><td>${pct(x.hits, x.legs)}</td>
        <td class="${x.pl > 0 ? 'pb-edge-good' : x.pl < 0 ? 'pb-edge-bad' : ''}">${x.done.length ? money(x.pl) : '–'}</td></tr>` : '';
    }).join('');
    const resChip = l => l.res === 'hit' ? `<span class="sh-res hit">✓ ${l.kind === 'ml' ? 'Won' : l.val}</span>`
      : l.res === 'miss' ? `<span class="sh-res miss">✗ ${l.kind === 'ml' ? 'Lost' : l.val}</span>`
      : l.res === 'void' ? `<span class="sh-res void">Void${l.note ? ` · ${H.esc(l.note)}` : ''}</span>`
      : l.res === 'live' ? `<span class="sh-res live">Live${l.live ? ` · ${H.esc(l.live)}` : ''}</span>` : '<span class="sh-res">Not started</span>';
    const legRow = l => `<div class="sh-leg"><div><b>${H.esc(l.name)}</b> <span class="muted">${H.esc(l.team)} ${l.home ? 'vs' : '@'} ${H.esc(l.opp || '')}</span><br>
        <span>${l.kind === 'ml' ? 'To win' : `${l.side === 'under' ? 'Under' : 'Over'} ${l.line} ${H.esc(l.statName || l.stat)}`}</span>
        <span class="muted"> · rated ${l.rating}${l.us ? ` · ${H.esc(l.us)}` : ''}</span>${l.final ? `<br><span class="muted">Final: ${H.esc(l.final)}</span>` : ''}</div>${resChip(l)}</div>`;
    const card = s => {
      const st = sheetState(s), dec = paidDec(s);
      const badge = { won: ['good', 'Won'], lost: ['bad', 'Lost'], live: ['mid', 'Live'], pending: ['mid', 'Not started'], void: ['mid', 'Void'] }[st];
      return `<div class="tk sh-card"><div class="tk-head"><div><div class="tk-kicker">${s.sport.toUpperCase()} · ${s.legs.length} legs · ${H.esc(s.label || '')}</div>
          <div class="tk-title">${H.esc(s.title || '')}</div><div class="muted">Followed ${new Date(s.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</div></div>
          <span class="ck-verdict ${badge[0]}">${badge[1]}</span></div>
        ${s.legs.map(legRow).join('')}
        <div class="tk-tear"></div>
        <div class="tk-stats"><div><span>${H.esc(s.src || 'Odds')}</span><b>${usOf(dec)}</b></div><div><span>Our chance</span><b>${H.chancePct(s.chance || 0)}</b></div>
          <div><span>$10 result</span><b class="${profit(s) > 0 ? 'pb-edge-good' : profit(s) < 0 ? 'pb-edge-bad' : ''}">${st === 'won' || st === 'lost' ? money(profit(s)) : `pays $${(10 * dec).toFixed(2)}`}</b></div></div>
        <div class="tk-actions"><button class="btn ghost sm" data-unfollow="${H.esc(s.id)}">Remove</button></div></div>`;
    };
    view.innerHTML = all.length ? `
      <div class="seg sh-filter">${['all', 'nba', 'nfl'].map(f => `<button data-f="${f}" class="${filter === f ? 'on' : ''}">${f === 'all' ? 'All' : f.toUpperCase()}</button>`).join('')}</div>
      <div class="nfl-avg-cards sh-cards">
        <div class="nfl-avg"><span>Sheets won</span><b>${m.won}–${m.lost}</b><small>${m.open} still open</small></div>
        <div class="nfl-avg"><span>Win rate</span><b>${pct(m.won, m.done.length)}</b><small>we expected ${m.done.length ? `${Math.round(m.exp * 100)}%` : '–'}</small></div>
        <div class="nfl-avg"><span>Legs hit</span><b>${pct(m.hits, m.legs)}</b><small>${m.hits} of ${m.legs}</small></div>
        <div class="nfl-avg"><span>$10 a sheet</span><b class="${m.pl > 0 ? 'pb-edge-good' : m.pl < 0 ? 'pb-edge-bad' : ''}">${money(m.pl)}</b><small>on ${m.done.length} settled</small></div>
      </div>
      ${bands ? `<h3 class="section-title">By rating: safest vs longshots</h3>
      <div class="table-wrap"><table class="sh-bands"><thead><tr><th>Rating set</th><th>Sheets</th><th>Won–lost</th><th>Win rate</th><th>We expected</th><th>Legs hit</th><th>$10 a sheet</th></tr></thead><tbody>${bands}</tbody></table></div>
      <p class="muted">"Rating set" is the rating you built the sheet at. "We expected" is the average chance the builder gave those sheets: if the win rate keeps landing near it, the ratings are honest.
        Small numbers swing a lot: give it a few weeks before judging a band.</p>` : ''}
      <div class="controls"><button class="btn ghost sm" id="sh-refresh">↻ Check results</button><span class="muted" id="sh-status"></span></div>
      <div class="pb-cards">${list.map(card).join('') || '<p class="empty">No sheets for this sport yet.</p>'}</div>
      <p class="muted">Saved on this device only (nothing is sent anywhere). Props are graded from the player's ESPN game log, moneylines from the final score.
        A player who doesn't play counts as void, as most books do. Profit uses the odds shown when you followed the sheet. For research, not betting advice. 21+.</p>`
      : `<p class="empty">You're not following any sheets yet. Build parlays in the NBA or NFL Parlay Builder and tap <b>✓ Follow this sheet</b> on the ones you like.
          They'll show up here, get graded after the games, and build your record by rating.</p>
        <div class="controls"><button class="btn" data-goto-tab="parlay">NBA Parlay Builder</button><button class="btn ghost" data-goto-tab="nfl-parlay">NFL Parlay Builder</button></div>`;
    view.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; draw(); });
    view.querySelectorAll('[data-unfollow]').forEach(b => b.onclick = () => { save(load().filter(s => s.id !== b.dataset.unfollow)); updateCount(); draw(); });
    view.querySelectorAll('[data-goto-tab]').forEach(b => b.onclick = () => H.showTab(b.dataset.gotoTab));
    const r = view.querySelector('#sh-refresh');
    if (r) r.onclick = refresh;
  };
  const refresh = async () => {
    const s = view.querySelector('#sh-status');
    if (s) s.textContent = 'Checking games…';
    const list = load();
    try { if (await grade(list)) save(list); else save(list); } catch { }
    draw();
    const s2 = view.querySelector('#sh-status');
    if (s2) s2.textContent = `Checked at ${new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
  };
  draw();
  if (load().length) refresh();
}
