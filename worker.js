// Cloudflare Worker entry (used when the site is deployed as a Worker, see wrangler.jsonc).
// Files in ./public are served directly by Cloudflare; this script only answers the two data routes,
// reusing the same code as the Pages Functions in ./functions/api.
import * as proxy from './functions/api/proxy.js';
import * as injuryReports from './functions/api/injury-reports.js';

const ROUTES = { '/api/proxy': proxy, '/api/injury-reports': injuryReports };

// The home page is sent through here (run_worker_first in wrangler.jsonc) to stamp this release's version on its
// script and stylesheet links (the "__V__" in index.html). Each release then has its own file addresses, so a phone
// or Cloudflare's edge can never mix an old app.js with a new page right after an update.
async function stampedPage(request, env) {
  const res = await env.ASSETS.fetch(request);
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !type.includes('text/html')) return res;
  const v = String(env.CF_VERSION_METADATA?.id || 'dev').slice(0, 8);
  const headers = new Headers(res.headers);
  headers.delete('content-length'); headers.delete('etag');
  headers.set('cache-control', 'no-cache');
  return new Response((await res.text()).replaceAll('__V__', v), { status: res.status, headers });
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (path === '/' || path === '/index.html') return stampedPage(request, env);
    const route = ROUTES[path];
    if (route) {
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
      return route.onRequestGet({ request, env, waitUntil: p => ctx.waitUntil(p) });
    }
    return env.ASSETS.fetch(request);
  },
};
