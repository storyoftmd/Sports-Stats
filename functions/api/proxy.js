// Cloudflare Pages Function: GET /api/proxy?u=<url>
// Same job as /api/proxy in serve.ps1: fetch allow-listed ESPN / NBA data for the page and cache it at Cloudflare's edge.

const ALLOWED = /^https:\/\/(site\.api\.espn\.com|site\.web\.api\.espn\.com|sports\.core\.api\.espn\.com|content\.core\.api\.espn\.com|ak-static\.cms\.nba\.com|eu\.offering-api\.kambicdn\.com\/offering\/v2018\/islandluck|football\.esportsbattle\.com\/api)\//;

// How long (seconds) each kind of upstream data stays cached. Keep in step with Get-Ttl in serve.ps1.
function ttlFor(u) {
  if (/esports_football/.test(u)) return 45;      // esports soccer lines: matches start every few minutes
  if (/esportsbattle/.test(u)) return /\/tournaments\/\d+\/matches$/.test(u) ? 86400 : /live=1/.test(u) ? 60 : 600;   // finished tournaments never change; ones still being played are asked for with ?live=1
  if (/kambicdn/.test(u)) return 120;            // Island Luck odds (via Kambi): 2 min, odds move
  if (/injur/.test(u)) return 300;
  if (/\/news/.test(u)) return 300;
  if (/scoreboard/.test(u)) return 60;
  if (/gamelog\?season=/.test(u)) return 86400;   // past seasons only (Player vs Team): finished, never change
  if (/gamelog|schedule/.test(u)) return 600;
  if (/summary/.test(u)) return 21600;            // only finished games are looked up: their box scores don't change
  if (/standings/.test(u)) return 3600;
  if (/\/statistics/.test(u)) return 21600;       // season team / player totals
  if (/roster|depthchart/.test(u)) return 21600;
  return 86400;
}

const json = (status, obj) => new Response(JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

export async function onRequestGet({ request }) {
  const u = new URL(request.url).searchParams.get('u');
  if (!u || !ALLOWED.test(u)) return json(400, { error: 'URL not allowed' });
  const ttl = ttlFor(u);
  let up;
  try {
    up = await fetch(u, {
      headers: { 'user-agent': 'Mozilla/5.0 (CourtsideEdge stats viewer)' },
      cf: { cacheTtl: ttl, cacheEverything: true },
    });
  } catch (e) {
    return json(502, { error: `Upstream fetch failed: ${e.message}` });
  }
  if (!up.ok) return json(502, { error: `Upstream returned ${up.status} for ${u}` });
  return new Response(up.body, {
    status: 200,
    headers: {
      'content-type': up.headers.get('content-type') || 'application/octet-stream',
      // Let the visitor's browser reuse it too (up to 10 min), so going back to a player or game is instant.
      'cache-control': `public, max-age=${Math.min(ttl, 600)}`,
    },
  });
}
