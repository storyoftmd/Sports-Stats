// Cloudflare Worker entry (used when the site is deployed as a Worker, see wrangler.jsonc).
// Files in ./public are served directly by Cloudflare; this script only answers the two data routes,
// reusing the same code as the Pages Functions in ./functions/api.
import * as proxy from './functions/api/proxy.js';
import * as injuryReports from './functions/api/injury-reports.js';

const ROUTES = { '/api/proxy': proxy, '/api/injury-reports': injuryReports };

export default {
  async fetch(request, env, ctx) {
    const route = ROUTES[new URL(request.url).pathname];
    if (route) {
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
      return route.onRequestGet({ request, env, waitUntil: p => ctx.waitUntil(p) });
    }
    return env.ASSETS.fetch(request);
  },
};
