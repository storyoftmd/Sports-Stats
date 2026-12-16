// The "case file" behind a Parlay Builder leg (NBA and NFL):
//  • What moved the rating: every step from his raw hit rate to the final rating, with how much each one added or took away.
//  • The case: facts for and against the leg (line vs average, streaks, minutes or usage, home/away, this opponent,
//    rest, teammates out, his own status, the price), each marked + (helps) or − (hurts).

const r100 = x => Math.round(x * 100);

// steps: [{ k, after }] in order; label(step) → HTML for that row. rating = the leg's final rating.
export function breakdownHTML(steps, label, rating) {
  let prev = null;
  const rows = steps.map((s, i) => {
    const now = r100(s.after), d = prev == null ? null : now - prev;
    prev = now;
    const cls = d == null ? '' : d > 0 ? 'rb-up' : d < 0 ? 'rb-down' : 'rb-flat';
    return `<div class="rb-row"><span class="rb-l">${label(s)}</span>
      <b class="rb-v ${cls}">${d == null ? now : `${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d)}`}</b>
      <span class="rb-bar" aria-hidden="true"><i style="width:${Math.max(2, Math.min(100, now))}%"></i></span></div>`;
  }).join('');
  return `<div class="rb"><div class="rb-title">What moved the rating</div>${rows}
    <div class="rb-row rb-total"><span class="rb-l">Rating</span><b class="rb-v">${rating}</b><span class="rb-bar" aria-hidden="true"><i style="width:${rating}%"></i></span></div></div>`;
}

// facts: [{ tone: 'good' | 'bad' | 'even', html }]
export function factsHTML(facts, title = 'The case') {
  return `<div class="rb-title">${title}</div><ul class="ml-why">${facts.map(r => `<li class="ml-${r.tone}"><span class="ml-dot" aria-hidden="true">${r.tone === 'good' ? '+' : r.tone === 'bad' ? '−' : '•'}</span><span>${r.html}</span></li>`).join('')}</ul>`;
}

// Consecutive games over (or under) the line, newest first.
export function streakOf(values, line) {
  if (!values.length) return { over: 0, under: 0 };
  let n = 0;
  const over = values[0] > line;
  for (const v of values) { if ((v > line) === over) n++; else break; }
  return over ? { over: n, under: 0 } : { over: 0, under: n };
}

// The facts every leg shares: line vs average, streak, floor, home/away, this opponent, rest, price.
// o: { name, line, statName, vals (newest first, this season), avgS, avg5, home, homeVals, awayVals, vsVals, oppAbbr,
//      restDays, restNote (fn days → { tone, text } | null), il: { us, implied } | null, pModel }
export function commonFacts(o) {
  const F = [], fmt = x => (Math.round(x * 10) / 10).toString(), hit = a => a.filter(v => v > o.line).length;
  const d = o.avgS - o.line;
  F.push({ tone: d > 0.04 * o.line + 0.3 ? 'good' : d < -0.3 ? 'bad' : 'even',
    html: `<b>The line:</b> ${o.line} vs his average of <b>${fmt(o.avgS)}</b> (last 5: ${fmt(o.avg5)}). `
      + (d > 0 ? `The line sits ${fmt(d)} under his average.` : d < 0 ? `The line is ${fmt(-d)} above his average: he has to beat his usual game.` : 'Right on his average.') });
  const st = streakOf(o.vals, o.line);
  if (st.over >= 3) F.push({ tone: 'good', html: `<b>Streak:</b> over ${o.line} in <b>${st.over} straight</b> games.` });
  else if (st.under >= 2) F.push({ tone: 'bad', html: `<b>Streak:</b> under ${o.line} in his last ${st.under} games.` });
  const l10 = o.vals.slice(0, 10);
  if (l10.length >= 5) {
    const lo = Math.min(...l10), misses = l10.length - hit(l10);
    F.push({ tone: lo > o.line ? 'good' : misses >= 4 ? 'bad' : 'even', html: `<b>Floor:</b> his lowest in the last ${l10.length} was ${fmt(lo)}; `
      + (misses ? `he missed this line ${misses} time${misses === 1 ? '' : 's'}: ${l10.filter(v => v <= o.line).map(fmt).join(', ')}.` : 'he cleared it every time.') });
  }
  const side = o.home ? o.homeVals : o.awayVals;
  if (side.length >= 2) {
    const r = hit(side) / side.length, all = hit(o.vals) / Math.max(1, o.vals.length);
    F.push({ tone: r > all + 0.1 ? 'good' : r < all - 0.1 ? 'bad' : 'even',
      html: `<b>${o.home ? 'At home' : 'On the road'}:</b> averages ${fmt(side.reduce((s, v) => s + v, 0) / side.length)} and cleared ${o.line} in ${hit(side)} of ${side.length} ${o.home ? 'home' : 'road'} games this season.` });
  }
  if (o.vsVals.length) F.push({ tone: hit(o.vsVals) / o.vsVals.length >= 0.6 ? 'good' : hit(o.vsVals) / o.vsVals.length < 0.4 ? 'bad' : 'even',
    html: `<b>Against ${o.oppAbbr}:</b> ${o.vsVals.map(fmt).join(', ')} (over ${o.line} in ${hit(o.vsVals)} of ${o.vsVals.length}).` });
  else F.push({ tone: 'even', html: `<b>Against ${o.oppAbbr}:</b> hasn't faced them in the games on record.` });
  const rn = o.restDays != null ? o.restNote(o.restDays) : null;
  if (rn) F.push({ tone: rn.tone, html: `<b>Rest:</b> ${rn.text}` });
  if (o.il) F.push({ tone: o.pModel - o.il.implied >= 0.03 ? 'good' : o.pModel - o.il.implied <= -0.05 ? 'bad' : 'even',
    html: `<b>The price:</b> Island Luck ${o.il.us} implies ${r100(o.il.implied)}%; his numbers say ${r100(o.pModel)}%. `
      + (o.pModel - o.il.implied >= 0.03 ? 'The price looks generous.' : o.pModel - o.il.implied <= -0.05 ? 'The book rates him higher than his numbers do: thin value.' : 'About fair.') });
  return F;
}
