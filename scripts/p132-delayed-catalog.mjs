import { createServer, request } from 'node:http';

const slowQuery = 'p132 slow search fixture';
const recoveringQuery = 'synthetic android второе';
let homeReads = 0;
let feedReads = 0;
let armed = false;
let breweryReads = 0;
let venueReads = 0;
let started = 0;
let cancelled = 0;
let forwarded = 0;
let recoveringStarted = 0;
let recoveringForwarded = 0;
let countryStarted = 0;
let countryCancelled = 0;
let countryForwarded = 0;
let ratingReads = 0;
let wishlistReads = 0;

function relay(incoming, outgoing) {
  const upstream = request({
    hostname: '127.0.0.1',
    port: 53001,
    method: incoming.method,
    path: incoming.url,
    headers: incoming.headers,
    timeout: 20_000,
  }, response => {
    outgoing.writeHead(response.statusCode, response.headers);
    response.on('error', () => outgoing.destroy());
    response.pipe(outgoing);
  });
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('error', () => {
    if (outgoing.headersSent) outgoing.destroy();
    else outgoing.writeHead(502).end();
  });
  incoming.on('error', () => upstream.destroy());
  outgoing.on('close', () => upstream.destroy());
  incoming.pipe(upstream);
}

createServer((incoming, outgoing) => {
  const url = new URL(incoming.url, 'http://localhost');
  // The extra job opens Home first, with empty local caches. Fail different
  // sections on first entry and on return so each retry has a healthy sibling.
  // AccountApi retries GET twice. Exhaust one logical read before the UI retry.
  if (process.env.P1332_RETRY_HOME === '1' && incoming.method === 'GET') {
    if (url.pathname === '/v1/me/profile/locations/countries' && url.searchParams.get('q') === 'p1332 slow country') {
      countryStarted++;
      let pending = true;
      const timer = setTimeout(() => {
        pending = false;
        countryForwarded++;
        relay(incoming, outgoing);
      }, 8000);
      outgoing.on('close', () => {
        if (pending) {
          clearTimeout(timer);
          countryCancelled++;
        }
      });
      return;
    }
    if ((url.pathname === '/v1/me/home' && ++homeReads <= 3) ||
        (url.pathname === '/v1/feed' && ++feedReads >= 2 && feedReads <= 4)) {
      outgoing.writeHead(503, { 'Content-Type': 'application/json' });
      outgoing.end(JSON.stringify({ error: { code: 'UNAVAILABLE', message: 'QA' } }));
      return;
    }
  }
  const delayedHome = process.env.P132_DELAY_HOME === '1' && url.pathname === '/v1/me/home';
  const delayedThumbnail = process.env.P132_DELAY_MEDIA === '1' &&
    url.pathname.startsWith('/v1/media/') && url.searchParams.get('size') === 'thumbnail';
  if (incoming.method === 'GET' && (delayedHome || delayedThumbnail)) {
    const timer = setTimeout(() => relay(incoming, outgoing), 3500);
    outgoing.on('close', () => clearTimeout(timer));
    return;
  }
  if (incoming.method === 'GET' && url.pathname === '/__qa__/catalog-delay') {
    outgoing.writeHead(200, { 'Content-Type': 'application/json' });
    outgoing.end(JSON.stringify({ countryStarted, countryCancelled, countryForwarded, homeReads, feedReads, started, cancelled, forwarded, recoveringStarted, recoveringForwarded, ratingReads, wishlistReads, breweryReads, venueReads }));
    return;
  }
  const query = url.searchParams.get('q');
  // Keep the normal suite untouched until the dedicated test starts.
  if (url.pathname === '/v1/positions' && query === slowQuery) armed = true;
  if (!armed) return relay(incoming, outgoing);
  if (incoming.method === 'GET') {
    if (query === recoveringQuery && url.pathname === '/v1/venues') venueReads++;
    if (query === recoveringQuery && url.pathname === '/v1/breweries' && ++breweryReads <= 3) {
      outgoing.writeHead(503, { 'Content-Type': 'application/json' });
      outgoing.end(JSON.stringify({ error: 'unavailable' }));
      return;
    }
    if (/^\/v1\/positions\/[^/]+\/statistics$/.test(url.pathname)) ratingReads++;
    if (/^\/v1\/me\/wishlist\/[^/]+$/.test(url.pathname)) wishlistReads++;
  }
  if (incoming.method === 'GET' && url.pathname === '/v1/positions' && query === recoveringQuery) {
    recoveringStarted++;
    const timer = setTimeout(() => {
      recoveringForwarded++;
      relay(incoming, outgoing);
    }, 3_000);
    outgoing.on('close', () => clearTimeout(timer));
    return;
  }
  if (incoming.method !== 'GET' || url.pathname !== '/v1/positions' || query !== slowQuery) {
    relay(incoming, outgoing);
    return;
  }
  started++;
  let pending = true;
  const timer = setTimeout(() => {
    pending = false;
    forwarded++;
    relay(incoming, outgoing);
  }, 8_000);
  outgoing.on('close', () => {
    if (pending) {
      clearTimeout(timer);
      cancelled++;
    }
  });
}).listen(53000, '127.0.0.1');
