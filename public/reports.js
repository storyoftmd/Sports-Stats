// List the day's official NBA injury reports. The server checks a day in two halves (morning / afternoon-evening)
// so each request stays inside Cloudflare's free-plan limits; this asks for both and merges them.
export async function fetchReportList(date = '', fresh = false) {
  const get = async part => {
    const r = await fetch(`/api/injury-reports?date=${date}&part=${part}${fresh ? '&fresh=1' : ''}`);
    if (!r.ok) { let m = r.statusText; try { m = (await r.json()).error || m; } catch { } throw new Error(m); }
    return r.json();
  };
  const [am, pm] = await Promise.all([get(0), get(1)]);
  const seen = new Set();
  const reports = [...am.reports, ...pm.reports]
    .filter(x => !seen.has(x.url) && seen.add(x.url))
    .sort((a, b) => a.time.localeCompare(b.time));
  return { ...pm, reports };
}
