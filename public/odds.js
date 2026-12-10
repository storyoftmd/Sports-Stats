// Odds Calculator tab: converter, parlay builder with payout + true odds, no-vig fair line, and expected value.
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SLIP_KEY = 'courtside-edge.slip.v1';

// ---- conversions (decimal odds is the common currency)
function parseOdds(raw) {
  const s = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!s) return null;
  if (/^[+-]?\d+(\.\d+)?$/.test(s) && (s.startsWith('+') || s.startsWith('-') || Math.abs(+s) >= 100)) {
    const a = +s;
    if (Math.abs(a) < 100) return null;
    return a > 0 ? 1 + a / 100 : 1 + 100 / -a;                       // American
  }
  if (/^\d+\/\d+$/.test(s)) { const [n, d] = s.split('/').map(Number); return d ? 1 + n / d : null; } // fractional
  if (/^\d+(\.\d+)?$/.test(s) && +s > 1) return +s;                   // decimal
  return null;
}
const toAmerican = d => d >= 2 ? `+${Math.round((d - 1) * 100)}` : `${Math.round(-100 / (d - 1))}`;
const toFraction = d => {
  const x = d - 1; let best = [Math.round(x), 1], err = Math.abs(x - best[0]);
  for (let q = 2; q <= 100; q++) { const p = Math.round(x * q), e = Math.abs(x - p / q); if (e < err - 1e-9) { best = [p, q]; err = e; } }
  return `${best[0]}/${best[1]}`;
};
const pct = p => `${(p * 100).toFixed(1)}%`;
const money = v => `${v < 0 ? '-' : ''}$${Math.abs(v).toFixed(2)}`;
const probToDec = p => 1 / p;

// ---- 1. converter
function renderConverter() {
  const d = parseOdds($('#oc-conv').value);
  $('#oc-conv-out').innerHTML = d ? `
    <div class="oc-stat"><span>American</span><b>${toAmerican(d)}</b></div>
    <div class="oc-stat"><span>Decimal</span><b>${d.toFixed(3)}</b></div>
    <div class="oc-stat"><span>Fractional</span><b>${toFraction(d)}</b></div>
    <div class="oc-stat"><span>Implied chance</span><b>${pct(1 / d)}</b></div>
    <div class="oc-stat"><span>$100 bet wins</span><b>${money(100 * (d - 1))}</b></div>`
    : `<p class="muted">Type odds like <b>-110</b>, <b>+250</b>, <b>2.5</b> or <b>3/2</b>.</p>`;
}

// ---- 2. parlay
let legs = [];
const newLeg = (label = '', odds = '-110', mine = '') => ({ id: crypto.randomUUID(), label, odds, mine });
function renderLegs() {
  $('#oc-legs').innerHTML = legs.map((l, i) => `<div class="oc-leg" data-id="${l.id}">
      <span class="oc-n">${i + 1}</span>
      <input class="oc-label" placeholder="Leg (e.g. Brown over 24.5 pts)" value="${esc(l.label)}" data-k="label">
      <input class="oc-odds" placeholder="-110" value="${esc(l.odds)}" data-k="odds" inputmode="text" title="Book odds: American, decimal or fractional">
      <input class="oc-mine" placeholder="your %" value="${esc(l.mine)}" data-k="mine" inputmode="decimal" title="Optional: your own estimate that this leg hits, e.g. 60">
      <button class="btn ghost sm" data-del="${l.id}" aria-label="Remove leg">✕</button></div>`).join('');
  $('#oc-legs').querySelectorAll('input').forEach(inp => inp.oninput = () => {
    const l = legs.find(x => x.id === inp.closest('.oc-leg').dataset.id); l[inp.dataset.k] = inp.value; renderParlay(false);
  });
  $('#oc-legs').querySelectorAll('[data-del]').forEach(b => b.onclick = () => { legs = legs.filter(l => l.id !== b.dataset.del); if (!legs.length) legs.push(newLeg()); renderLegs(); });
  renderParlay(false);
}
function renderParlay(redrawLegs = true) {
  if (redrawLegs) return renderLegs();
  const stake = +$('#oc-stake').value || 0;
  const parsed = legs.map(l => ({ ...l, d: parseOdds(l.odds), p: l.mine.trim() ? Math.min(99.9, Math.max(0.1, +l.mine)) / 100 : null }));
  legs.forEach((l, i) => $(`.oc-leg[data-id="${l.id}"] .oc-odds`)?.classList.toggle('bad', !!l.odds.trim() && !parsed[i].d));
  const ok = parsed.filter(l => l.d);
  if (!ok.length) { $('#oc-parlay-out').innerHTML = `<p class="muted">Add each leg's odds to see the payout.</p>`; return; }
  const dec = ok.reduce((m, l) => m * l.d, 1);
  const implied = 1 / dec;
  const allMine = ok.every(l => l.p != null);
  const mineP = allMine ? ok.reduce((m, l) => m * l.p, 1) : null;
  const ev = mineP != null ? stake * (mineP * dec - 1) : null;
  $('#oc-parlay-out').innerHTML = `
    <div class="oc-stat big"><span>${ok.length}-leg parlay pays</span><b>${toAmerican(dec)}</b><small>${dec.toFixed(2)} decimal</small></div>
    <div class="oc-stat"><span>To win on ${money(stake)}</span><b class="win">${money(stake * (dec - 1))}</b><small>${money(stake * dec)} total back</small></div>
    <div class="oc-stat"><span>Book's implied chance</span><b>${pct(implied)}</b><small>about 1 in ${Math.round(dec)}</small></div>
    ${mineP != null ? `
    <div class="oc-stat"><span>Your chance (your %s multiplied)</span><b>${pct(mineP)}</b><small>fair price ${toAmerican(probToDec(mineP))}</small></div>
    <div class="oc-stat"><span>Expected value</span><b class="${ev >= 0 ? 'win' : 'loss'}">${ev >= 0 ? '+' : ''}${money(ev)}</b><small>${ev >= 0 ? 'Positive: priced better than your estimate' : 'Negative: book is paying less than it should'}</small></div>`
    : `<p class="muted oc-hint">Add "your %" on every leg (for example from the slip's L10 hit rates) to see your real chance and expected value.</p>`}
    ${ok.length < legs.filter(l => l.odds.trim()).length ? `<p class="loss oc-hint">Some odds couldn't be read and were left out.</p>` : ''}`;
}
function importSlip() {
  let slip = [];
  try { slip = JSON.parse(localStorage.getItem(SLIP_KEY)) || []; } catch { }
  if (!slip.length) { $('#oc-import-msg').textContent = 'Your slip is empty. Add legs from Player Form or Tonight\'s best spots first.'; return; }
  const filled = legs.filter(l => l.label.trim() || (l.odds.trim() && l.odds.trim() !== '-110'));
  legs = [...filled, ...slip.map(s => newLeg(`${s.name} ${s.side} ${s.line} ${s.stat}`, '-110', ''))];
  $('#oc-import-msg').textContent = `Added ${slip.length} leg${slip.length === 1 ? '' : 's'} from your slip. Set each leg's real odds (defaulted to -110).`;
  renderLegs();
}

// ---- 3. no-vig fair odds
function renderNoVig() {
  const a = parseOdds($('#oc-nv-a').value), b = parseOdds($('#oc-nv-b').value);
  if (!a || !b) { $('#oc-nv-out').innerHTML = `<p class="muted">Enter both sides, e.g. Over -115 and Under -105.</p>`; return; }
  const pa = 1 / a, pb = 1 / b, tot = pa + pb;
  $('#oc-nv-out').innerHTML = `
    <div class="oc-stat"><span>Book's cut (vig)</span><b>${pct(tot - 1)}</b></div>
    <div class="oc-stat"><span>Side A true chance</span><b>${pct(pa / tot)}</b><small>fair ${toAmerican(tot / pa)}</small></div>
    <div class="oc-stat"><span>Side B true chance</span><b>${pct(pb / tot)}</b><small>fair ${toAmerican(tot / pb)}</small></div>`;
}

// ---- 4. single-bet EV / break-even
function renderEV() {
  const d = parseOdds($('#oc-ev-odds').value), p = (+$('#oc-ev-p').value) / 100, stake = +$('#oc-ev-stake').value || 0;
  if (!d) { $('#oc-ev-out').innerHTML = `<p class="muted">Enter the odds you're getting.</p>`; return; }
  const be = 1 / d;
  const has = p > 0 && p < 1;
  const ev = has ? stake * (p * d - 1) : null;
  $('#oc-ev-out').innerHTML = `
    <div class="oc-stat"><span>Break-even hit rate</span><b>${pct(be)}</b><small>needs to hit this often to profit</small></div>
    ${has ? `<div class="oc-stat"><span>Expected value</span><b class="${ev >= 0 ? 'win' : 'loss'}">${ev >= 0 ? '+' : ''}${money(ev)}</b><small>per ${money(stake)} bet</small></div>
    <div class="oc-stat"><span>Edge</span><b class="${p >= be ? 'win' : 'loss'}">${p >= be ? '+' : ''}${((p - be) * 100).toFixed(1)} pts</b><small>your % minus break-even</small></div>` : ''}`;
}

export function initOdds() {
  if (!$('#tab-odds')) return;
  $('#oc-conv').oninput = renderConverter;
  $('#oc-stake').oninput = () => renderParlay(false);
  $('#oc-add').onclick = () => { legs.push(newLeg()); renderLegs(); $('#oc-legs .oc-leg:last-child .oc-label')?.focus(); };
  $('#oc-import').onclick = importSlip;
  $('#oc-clear').onclick = () => { legs = [newLeg(), newLeg()]; $('#oc-import-msg').textContent = ''; renderLegs(); };
  ['#oc-nv-a', '#oc-nv-b'].forEach(s => $(s).oninput = renderNoVig);
  ['#oc-ev-odds', '#oc-ev-p', '#oc-ev-stake'].forEach(s => $(s).oninput = renderEV);
  legs = [newLeg(), newLeg()];
  renderConverter(); renderLegs(); renderNoVig(); renderEV();
}
