// Cloudflare Pages Function: GET /api/injury-reports?date=YYYY-MM-DD&part=0|1[&fresh=1]
// Same job as /api/injury-reports in serve.ps1: list which official NBA injury-report PDFs exist for one
// Eastern-time date. The NBA names them by ET time, every 15 minutes:
//   https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-09_05_30PM.pdf
// A day has 96 slots. Cloudflare's free plan allows 50 outside requests per call, so the page asks for two
// halves: part=0 (12:00 a.m.-11:45 a.m.) and part=1 (12:00 p.m.-11:45 p.m.). Results are cached at the edge.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = n => String(n).padStart(2, '0');

function nowET() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: (+p.hour) * 60 + (+p.minute) };
}

const json = (status, obj, maxAge = 0) => new Response(JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store' },
});

export async function onRequestGet({ request, waitUntil }) {
  const url = new URL(request.url);
  const et = nowET();
  const date = url.searchParams.get('date') || et.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json(400, { error: 'date must be YYYY-MM-DD' });
  const part = url.searchParams.get('part');
  const fresh = url.searchParams.get('fresh') === '1';
  const isToday = date === et.date;

  // Edge cache, keyed on date + part (fresh=1 skips the read but still refreshes the cache).
  const cacheKey = new Request(`https://cache.courtside-edge/injury-reports/${date}/${part ?? 'all'}`);
  const cache = caches.default;
  if (!fresh) { const hit = await cache.match(cacheKey); if (hit) return hit; }

  // Which 15-minute slots to check.
  let from = 0, to = 1440;
  if (part === '0') to = 720;
  else if (part === '1') from = 720;
  else if (part !== null) return json(400, { error: 'part must be 0 or 1' });
  if (date > et.date) to = from;                       // future day: nothing yet
  else if (isToday) to = Math.min(to, et.minutes + 1);  // today: only up to now

  const slots = [];
  for (let m = from; m < to; m += 15) {
    const h = Math.floor(m / 60), mm = m % 60, h12 = h % 12 || 12, ap = h < 12 ? 'AM' : 'PM';
    const file = `Injury-Report_${date}_${pad(h12)}_${pad(mm)}${ap}.pdf`;
    slots.push({ m, file, url: `https://ak-static.cms.nba.com/referee/injury/${file}`,
      time: `${pad(h)}:${pad(mm)}`, label: `${h12}:${pad(mm)} ${h < 12 ? 'a.m.' : 'p.m.'}` });
  }
  const found = await Promise.all(slots.map(s =>
    fetch(s.url, { method: 'HEAD', cf: { cacheTtl: isToday ? 60 : 86400 } }).then(r => r.ok).catch(() => false)));
  const reports = slots.filter((s, i) => found[i]).map(({ time, label, url, file }) => ({ time, label, url, file }));

  const [y, mo, d] = date.split('-').map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d));
  const body = { date, label: `${MONTHS[mo - 1]} ${d}`, weekday: DAYS[day.getUTCDay()], isToday,
    todayET: et.date, checkedAt: new Date().toISOString(), part, reports };

  const res = json(200, body, isToday ? 60 : 86400);
  waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}
