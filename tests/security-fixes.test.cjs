const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');

const ROOT = path.join(__dirname, '..');

function createNextServerMock() {
  return {
    NextResponse: {
      json: (body, init) => Response.json(body, init),
      redirect: (url, init) => {
        // Mirror real NextResponse.redirect URL validation
        const validated = new URL(url).toString();
        return new Response(null, {
          status: typeof init === 'number' ? init : (init?.status || 307),
          headers: new Headers({ Location: validated, ...(init?.headers || {}) }),
        });
      },
    },
  };
}

function loadTsModule(relPath, { fetch = global.fetch, mocks = {}, env = {} } = {}) {
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  const mod = { exports: {} };
  vm.runInNewContext(code, {
    exports: mod.exports,
    module: mod,
    fetch,
    URL,
    URLSearchParams,
    Response,
    Headers,
    AbortSignal,
    AbortController,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    setTimeout,
    clearTimeout,
    process: { env: { RESOLVER_SERVICE_URL: 'https://resolver.test', ...env } },
    console: { warn() {}, error() {}, log() {} },
    require: (id) => {
      if (id in mocks) return mocks[id];
      if (id === 'next/server') return createNextServerMock();
      if (id === 'crypto') return crypto;
      throw new Error(`Unexpected require('${id}') in ${relPath}`);
    },
  });
  return mod.exports;
}

// ---------------------------------------------------------------------------
// 1. /api/lyrics/translate: RCE removal, CSRF/CT, validation, SHA-256 cache, bounded fallback
// ---------------------------------------------------------------------------

test('lyrics translate source contains no child_process, curl, or python3 execution', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/app/api/lyrics/translate/route.ts'), 'utf8');
  assert.doesNotMatch(src, /child_process|execFile|spawn|python3|\bcurl\b/);
});

test('lyrics translate blocks cross-site requests and non-JSON Content-Type', async () => {
  let calledUpstream = false;
  const route = loadTsModule('src/app/api/lyrics/translate/route.ts', {
    fetch: async () => {
      calledUpstream = true;
      return Response.json([[['halo', 'hello']], null, 'en']);
    },
  });

  const crossSiteRes = await route.POST({
    headers: new Headers({ 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' }),
    json: async () => ({ lines: ['hello'], targetLang: 'id' }),
    signal: new AbortController().signal,
  });
  assert.equal(crossSiteRes.status, 403);

  const originMismatchRes = await route.POST({
    headers: new Headers({
      'content-type': 'application/json',
      origin: 'https://evil.example',
      host: 'cloudio.app',
    }),
    json: async () => ({ lines: ['hello'], targetLang: 'id' }),
    signal: new AbortController().signal,
  });
  assert.equal(originMismatchRes.status, 403);

  const textPlainRes = await route.POST({
    headers: new Headers({ 'content-type': 'text/plain' }),
    json: async () => ({ lines: ['hello'], targetLang: 'id' }),
    signal: new AbortController().signal,
  });
  assert.equal(textPlainRes.status, 415);
  assert.equal(calledUpstream, false);
});

test('lyrics translate validates targetLang, line types, and array size bounds', async () => {
  let calledUpstream = false;
  const route = loadTsModule('src/app/api/lyrics/translate/route.ts', {
    fetch: async () => {
      calledUpstream = true;
      return Response.json([[['halo', 'hello']], null, 'en']);
    },
  });

  const mkReq = (body) => ({
    headers: new Headers({ 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }),
    json: async () => body,
    signal: new AbortController().signal,
  });

  // Injection attempt in targetLang
  const badLang = await route.POST(mkReq({ lines: ['hello'], targetLang: 'id"+__import__("os")+"' }));
  assert.equal(badLang.status, 400);

  // Non-string array entries (falsy bypass prevention)
  const nonStrings = await route.POST(mkReq({ lines: [null, 0, 'hello'], targetLang: 'id' }));
  assert.equal(nonStrings.status, 400);

  // Excessive line count
  const tooMany = await route.POST(mkReq({ lines: Array(301).fill('a'), targetLang: 'id' }));
  assert.equal(tooMany.status, 400);
  assert.equal(calledUpstream, false);
});

test('lyrics translate cache key hashes full input (no 5-line prefix collision)', async () => {
  let upstreamCalls = 0;
  const route = loadTsModule('src/app/api/lyrics/translate/route.ts', {
    fetch: async (_url, init) => {
      upstreamCalls++;
      const q = new URLSearchParams(init.body).get('q') || '';
      const translated = q.split('\n').map((l) => `ID:${l}`).join('\n');
      return Response.json([[[translated, q]], null, 'en']);
    },
  });

  const mkReq = (lines) => ({
    headers: new Headers({ 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }),
    json: async () => ({ lines, targetLang: 'id' }),
    signal: new AbortController().signal,
  });

  const res1 = await route.POST(mkReq(['a', 'b', 'c', 'd', 'e', 'line-six-A']));
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.translated[5], 'ID:line-six-A');

  const res2 = await route.POST(mkReq(['a', 'b', 'c', 'd', 'e', 'line-six-B']));
  assert.equal(res2.status, 200);
  const body2 = await res2.json();
  assert.equal(body2.translated[5], 'ID:line-six-B');
  assert.equal(upstreamCalls, 2);

  // Exact repeat hits cache
  const res3 = await route.POST(mkReq(['a', 'b', 'c', 'd', 'e', 'line-six-B']));
  assert.equal(res3.status, 200);
  assert.equal(upstreamCalls, 2);
});

test('lyrics translate bounds MyMemory fallback concurrency and max lines', async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  let myMemoryCalls = 0;

  const route = loadTsModule('src/app/api/lyrics/translate/route.ts', {
    fetch: async (url) => {
      if (String(url).includes('translate.googleapis.com')) {
        return new Response('rate limited', { status: 429 });
      }
      myMemoryCalls++;
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      const q = new URL(url).searchParams.get('q') || '';
      return Response.json({ responseData: { translatedText: `MM:${q}` } });
    },
  });

  const lines = Array.from({ length: 65 }, (_, i) => `line ${i}`);
  const res = await route.POST({
    headers: new Headers({ 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }),
    json: async () => ({ lines, targetLang: 'id' }),
    signal: new AbortController().signal,
  });

  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(myMemoryCalls, 50);
  assert.ok(maxInFlight <= 5, `expected max concurrency <= 5, got ${maxInFlight}`);
  assert.equal(data.translated[0], 'MM:line 0');
  assert.equal(data.translated[64], 'line 64');
});

// ---------------------------------------------------------------------------
// 2. /api/lyrics: linear regex (no ReDoS), length caps, no-store Data Cache, miss caching
// ---------------------------------------------------------------------------

test('lyrics route rejects overlong inputs and handles pathological title linearly', async () => {
  const fetchCalls = [];
  const route = loadTsModule('src/app/api/lyrics/route.ts', {
    mocks: {
      '@/music/ytm/client': {
        getYtClient: async () => ({
          music: {
            getLyrics: async () => null,
            search: async () => ({ songs: { contents: [] } }),
          },
        }),
      },
    },
    fetch: async (url, init) => {
      fetchCalls.push({ url: String(url), init });
      return new Response('not found', { status: 404 });
    },
  });

  const tooLong = await route.GET({
    nextUrl: new URL(`https://app.test/api/lyrics?title=${'a'.repeat(251)}`),
    signal: new AbortController().signal,
  });
  assert.equal(tooLong.status, 400);

  // Previously triggered O(n^3) backtracking in cleanTrackTitle/cleanArtistName
  const evilTitle = encodeURIComponent('[live at ' + ' '.repeat(180) + 'x');
  const evilArtist = encodeURIComponent('Artist' + ' '.repeat(170) + 'x');
  const t0 = performance.now();
  const res = await route.GET({
    nextUrl: new URL(`https://app.test/api/lyrics?title=${evilTitle}&artist=${evilArtist}`),
    signal: new AbortController().signal,
  });
  const elapsedMs = performance.now() - t0;

  assert.equal(res.status, 200);
  assert.ok(elapsedMs < 100, `expected <100ms, took ${elapsedMs.toFixed(1)}ms`);
  assert.equal(res.headers.get('cache-control'), 'public, s-maxage=60, stale-while-revalidate=120');
  for (const call of fetchCalls) {
    assert.equal(call.init.cache, 'no-store');
    assert.equal(call.init.next, undefined);
  }
});

// ---------------------------------------------------------------------------
// 3. /stream-vault/* open redirect & Audius client SSRF hardening
// ---------------------------------------------------------------------------

test('stream-vault routes reject untrusted origins and allow only resolver or trusted Audius tracks', async () => {
  const vault = loadTsModule('src/audio/vault.ts');
  const audiusClient = loadTsModule('src/music/audius/client.ts', {
    fetch: async () =>
      Response.json({
        data: [
          'https://discoveryprovider2.audius.co',
          'http://169.254.169.254',
          'https://127.0.0.1',
          'https://internal.local',
          'https://evil.example:8443',
          'https://user:pass@discoveryprovider3.audius.co',
        ],
      }),
  });

  const resolverAuth = loadTsModule('src/audio/resolver-auth.ts');
  const streamVault = loadTsModule('src/app/stream-vault/stream/route.ts', {
    mocks: {
      '@/audio/vault': vault,
      '@/audio/resolver-auth': resolverAuth,
      '@/music/audius/client': audiusClient,
    },
  });
  const mediaVault = loadTsModule('src/app/stream-vault/media/[ticket]/route.ts', {
    mocks: {
      '@/audio/vault': vault,
      '@/audio/resolver-auth': resolverAuth,
      '@/music/audius/client': audiusClient,
    },
  });

  // 1. Open redirect to attacker domain blocked on both vault endpoints
  const evilTicket = vault.maskStreamUrl('https://evil.example/phish.html');
  const r1 = await streamVault.GET({
    nextUrl: new URL(`https://app.test/stream-vault/stream?vault=${encodeURIComponent(evilTicket)}`),
  });
  assert.equal(r1.status, 403);

  const r2 = await mediaVault.GET(
    { nextUrl: new URL(`https://app.test/stream-vault/media/${evilTicket}.m4a`) },
    { params: Promise.resolve({ ticket: `${evilTicket}.m4a` }) }
  );
  assert.equal(r2.status, 403);

  // 2. Embedded credentials on resolver host blocked
  const credsTicket = vault.maskStreamUrl('https://user:pass@resolver.test/stream?id=abcdefghijk');
  const rCreds = await streamVault.GET({
    nextUrl: new URL(`https://app.test/stream-vault/stream?vault=${encodeURIComponent(credsTicket)}`),
  });
  assert.equal(rCreds.status, 403);

  // 3. Valid resolver origin allowed without wildcard CORS
  const resolverTicket = vault.maskStreamUrl('https://resolver.test/stream?id=abcdefghijk&sig=ok');
  const rOk = await streamVault.GET({
    nextUrl: new URL(`https://app.test/stream-vault/stream?vault=${encodeURIComponent(resolverTicket)}`),
  });
  assert.equal(rOk.status, 307);
  assert.equal(rOk.headers.get('location'), 'https://resolver.test/stream?id=abcdefghijk&sig=ok');
  assert.equal(rOk.headers.get('access-control-allow-origin'), null);

  // 4. Verified Audius node /v1/tracks/* allowed, non-track path rejected
  const audiusTrackTicket = vault.maskStreamUrl('https://discoveryprovider2.audius.co/v1/tracks/abc123/stream?app_name=Cloudio');
  const rAudiusOk = await mediaVault.GET(
    { nextUrl: new URL(`https://app.test/stream-vault/media/${audiusTrackTicket}.m4a`) },
    { params: Promise.resolve({ ticket: `${audiusTrackTicket}.m4a` }) }
  );
  assert.equal(rAudiusOk.status, 307);

  const audiusBadPath = vault.maskStreamUrl('https://discoveryprovider2.audius.co/admin');
  const rAudiusBad = await mediaVault.GET(
    { nextUrl: new URL(`https://app.test/stream-vault/media/${audiusBadPath}.m4a`) },
    { params: Promise.resolve({ ticket: `${audiusBadPath}.m4a` }) }
  );
  assert.equal(rAudiusBad.status, 403);

  // 5. Invalid id query rejected with 400
  const rBadId = await streamVault.GET({
    nextUrl: new URL('https://app.test/stream-vault/stream?id=../../evil'),
  });
  assert.equal(rBadId.status, 400);

  // 6. validateAudiusNodeUrl rejects private/non-https/IP hosts
  assert.equal(audiusClient.validateAudiusNodeUrl('https://169.254.169.254'), null);
  assert.equal(audiusClient.validateAudiusNodeUrl('https://[::1]'), null);
  assert.equal(audiusClient.validateAudiusNodeUrl('https://localhost'), null);
  assert.equal(audiusClient.validateAudiusNodeUrl('https://node.internal'), null);
  assert.equal(audiusClient.validateAudiusNodeUrl('http://discoveryprovider.audius.co'), null);
  assert.equal(audiusClient.validateAudiusNodeUrl('https://discoveryprovider.audius.co'), 'https://discoveryprovider.audius.co');
});

// ---------------------------------------------------------------------------
// 4. /api/stream/[trackId] & /api/resolve/[trackId] security hardening
// ---------------------------------------------------------------------------

test('stream route rejects traversal IDs, sanitizes Content-Type, forces private cache and Vary: Range', async () => {
  const vault = loadTsModule('src/audio/vault.ts');
  const resolverAuth = loadTsModule('src/audio/resolver-auth.ts');
  const streamRoute = loadTsModule('src/app/api/stream/[trackId]/route.ts', {
    mocks: {
      '@/audio/vault': vault,
      '@/audio/resolver-auth': resolverAuth,
      '@/music/audius/provider': {
        audiusProvider: {
          getStream: async (id) => ({ url: `https://discoveryprovider.audius.co/v1/tracks/${id}/stream?app_name=Cloudio` }),
        },
      },
    },
    fetch: async () =>
      new Response('<svg onload=alert(1)>', {
        status: 206,
        headers: {
          'content-type': 'image/svg+xml',
          'cache-control': 'public, max-age=999999',
          'content-range': 'bytes 0-20/100',
          'content-encoding': 'gzip',
          'content-length': '21',
        },
      }),
  });

  // Path traversal rejected
  const traversalRes = await streamRoute.GET(
    { nextUrl: new URL('https://app.test/api/stream/audius:..%2F..%2Fadmin?audio=true&proxy=1'), headers: new Headers(), signal: new AbortController().signal },
    { params: Promise.resolve({ trackId: 'audius:..%2F..%2Fadmin' }) }
  );
  assert.equal(traversalRes.status, 400);

  // Malformed percent-encoding returns 400 instead of 500
  const badEncodingRes = await streamRoute.GET(
    { nextUrl: new URL('https://app.test/api/stream/ytm:abcdefghijk'), headers: new Headers(), signal: new AbortController().signal },
    { params: Promise.resolve({ trackId: '%E0%A4%A' }) }
  );
  assert.equal(badEncodingRes.status, 400);

  // Proxy response hardens headers: safe Content-Type, forced private no-store, Vary: Range, nosniff, sandbox CSP, stripped Content-Length on gzip
  const proxyRes = await streamRoute.GET(
    { nextUrl: new URL('https://app.test/api/stream/ytm:abcdefghijk?audio=true&proxy=1'), headers: new Headers({ Range: 'bytes=0-20' }), signal: new AbortController().signal },
    { params: Promise.resolve({ trackId: 'ytm:abcdefghijk' }) }
  );
  assert.equal(proxyRes.status, 206);
  assert.equal(proxyRes.headers.get('content-type'), 'audio/mp4');
  assert.equal(proxyRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(proxyRes.headers.get('vary'), 'Range');
  assert.equal(proxyRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(proxyRes.headers.get('content-security-policy'), 'sandbox');
  assert.equal(proxyRes.headers.get('content-length'), null);
});

test('resolve route blocks cross-site POST and redacts internal error messages', async () => {
  const vault = loadTsModule('src/audio/vault.ts');
  const resolverAuth = loadTsModule('src/audio/resolver-auth.ts');
  const resolveRoute = loadTsModule('src/app/api/resolve/[trackId]/route.ts', {
    mocks: {
      '@/audio/vault': vault,
      '@/audio/resolver-auth': resolverAuth,
      '@/music/audius/provider': { audiusProvider: {} },
    },
    fetch: async () => {
      throw new Error('connect ECONNREFUSED 10.0.0.42:8000 internal-secret');
    },
  });

  const crossSite = await resolveRoute.POST(
    {
      nextUrl: new URL('https://app.test/api/resolve/ytm:abcdefghijk'),
      headers: new Headers({ 'sec-fetch-site': 'cross-site' }),
    },
    { params: Promise.resolve({ trackId: 'ytm:abcdefghijk' }) }
  );
  assert.equal(crossSite.status, 403);

  const errRes = await resolveRoute.GET(
    {
      nextUrl: new URL('https://app.test/api/resolve/ytm:abcdefghijk'),
      headers: new Headers(),
    },
    { params: Promise.resolve({ trackId: 'ytm:abcdefghijk' }) }
  );
  assert.equal(errRes.status, 502);
  const body = await errRes.json();
  assert.equal(body.message, 'Stream resolution failed');
  assert.doesNotMatch(JSON.stringify(body), /10\.0\.0\.42|ECONNREFUSED|internal-secret/);
});

// ---------------------------------------------------------------------------
// 5. YTM client & catalog cache poisoning regressions
// ---------------------------------------------------------------------------

test('YTM client removes dynamic new Function evaluator', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/music/ytm/client.ts'), 'utf8');
  assert.doesNotMatch(src, /new Function|Platform\.shim\.eval/);
  assert.match(src, /retrieve_player:\s*false/);
});

test('trending and search routes do not publicly cache empty/errored responses', async () => {
  const trendingRoute = loadTsModule('src/app/api/trending/route.ts', {
    mocks: {
      '@/services/music-service': {
        musicService: { getTrending: async () => [] },
      },
    },
  });
  const emptyTrending = await trendingRoute.GET();
  assert.equal(emptyTrending.status, 502);
  assert.equal(emptyTrending.headers.get('cache-control'), 'no-store');

  const searchRoute = loadTsModule('src/app/api/search/route.ts', {
    mocks: {
      '@/services/music-service': {
        musicService: { search: async () => ({ tracks: [], artists: [], albums: [], total: 0 }) },
      },
    },
  });
  const longSearch = await searchRoute.GET({
    nextUrl: new URL(`https://app.test/api/search?q=${'x'.repeat(201)}`),
  });
  assert.equal(longSearch.status, 400);

  const emptySearch = await searchRoute.GET({
    nextUrl: new URL('https://app.test/api/search?q=noresults'),
  });
  assert.equal(emptySearch.status, 200);
  assert.equal(emptySearch.headers.get('cache-control'), 'no-store');
});

// ---------------------------------------------------------------------------
// 6. Resolver anti-hijacking: no hardcoded domain, X-Resolver-Key, HMAC signing, cross-site blocking
// ---------------------------------------------------------------------------

test('no hardcoded resolver domain remains in src/ or next.config.ts', () => {
  const filesToCheck = [
    'next.config.ts',
    'src/audio/resolver-auth.ts',
    'src/app/api/resolve/[trackId]/route.ts',
    'src/app/api/stream/[trackId]/route.ts',
    'src/app/stream-vault/stream/route.ts',
    'src/app/stream-vault/media/[ticket]/route.ts',
  ];
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.doesNotMatch(content, /resolver\.cloudiolabs\.my\.id/, `hardcoded resolver URL found in ${rel}`);
  }
});

test('resolver auth sends X-Resolver-Key, signs redirects with Python-compatible HMAC, and blocks cross-site GET/Referer', async () => {
  const env = {
    RESOLVER_SERVICE_URL: 'https://resolver.test',
    RESOLVER_API_KEY: 'super-secret-api-key',
    STREAM_SECRET: 'super-secret-hmac',
    STREAM_TOKEN_TTL: '600',
  };
  const vault = loadTsModule('src/audio/vault.ts', { env });
  const resolverAuth = loadTsModule('src/audio/resolver-auth.ts', { env });

  // 1. HMAC token matches Python hmac.new(secret, f"{id}:{exp}", sha256) urlsafe_b64 without padding
  const fixedExp = 1700000600;
  const expectedSig = crypto
    .createHmac('sha256', env.STREAM_SECRET)
    .update(`abcdefghijk:${fixedExp}`)
    .digest('base64url');
  assert.equal(
    resolverAuth.generateResolverStreamToken('abcdefghijk', fixedExp, env.STREAM_SECRET),
    expectedSig
  );

  // 2. /api/resolve forwards X-Resolver-Key header and blocks cross-site GET + foreign Referer + null Origin
  let capturedHeaders = null;
  const resolveRoute = loadTsModule('src/app/api/resolve/[trackId]/route.ts', {
    env,
    mocks: {
      '@/audio/vault': vault,
      '@/audio/resolver-auth': resolverAuth,
      '@/music/audius/provider': { audiusProvider: {} },
    },
    fetch: async (_url, init) => {
      capturedHeaders = init.headers;
      return Response.json({ url: 'https://resolver.test/stream?id=abcdefghijk&exp=123&sig=abc', expiresAt: 123 });
    },
  });

  const crossGet = await resolveRoute.GET(
    {
      nextUrl: new URL('https://cloudio.app/api/resolve/ytm:abcdefghijk'),
      headers: new Headers({ 'sec-fetch-site': 'cross-site' }),
    },
    { params: Promise.resolve({ trackId: 'ytm:abcdefghijk' }) }
  );
  assert.equal(crossGet.status, 403);

  const foreignReferer = await resolveRoute.GET(
    {
      nextUrl: new URL('https://cloudio.app/api/resolve/ytm:abcdefghijk'),
      headers: new Headers({ host: 'cloudio.app', referer: 'https://leecher.example/player' }),
    },
    { params: Promise.resolve({ trackId: 'ytm:abcdefghijk' }) }
  );
  assert.equal(foreignReferer.status, 403);

  const nullOrigin = await resolveRoute.POST(
    {
      nextUrl: new URL('https://cloudio.app/api/resolve/ytm:abcdefghijk'),
      headers: new Headers({ host: 'cloudio.app', origin: 'null' }),
    },
    { params: Promise.resolve({ trackId: 'ytm:abcdefghijk' }) }
  );
  assert.equal(nullOrigin.status, 403);

  const okRes = await resolveRoute.GET(
    {
      nextUrl: new URL('https://cloudio.app/api/resolve/ytm:abcdefghijk'),
      headers: new Headers({ host: 'cloudio.app', 'sec-fetch-site': 'same-origin' }),
    },
    { params: Promise.resolve({ trackId: 'ytm:abcdefghijk' }) }
  );
  assert.equal(okRes.status, 200);
  assert.equal(capturedHeaders['X-Resolver-Key'], 'super-secret-api-key');

  // 3. /stream-vault/stream?id=... produces signed HMAC redirect with exp & sig (no unsigned bypass)
  const streamVault = loadTsModule('src/app/stream-vault/stream/route.ts', {
    env,
    mocks: {
      '@/audio/vault': vault,
      '@/audio/resolver-auth': resolverAuth,
      '@/music/audius/client': { isTrustedAudiusOrigin: async () => false },
    },
  });

  const signedRedirect = await streamVault.GET({
    nextUrl: new URL('https://cloudio.app/stream-vault/stream?id=abcdefghijk&refresh=1'),
    headers: new Headers({ host: 'cloudio.app', 'sec-fetch-site': 'same-origin' }),
  });
  assert.equal(signedRedirect.status, 307);
  const loc = new URL(signedRedirect.headers.get('location'));
  assert.equal(loc.origin, 'https://resolver.test');
  assert.equal(loc.searchParams.get('id'), 'abcdefghijk');
  assert.equal(loc.searchParams.get('refresh'), '1');
  const expParam = Number(loc.searchParams.get('exp'));
  const sigParam = loc.searchParams.get('sig');
  assert.ok(Number.isFinite(expParam) && expParam > Math.floor(Date.now() / 1000));
  assert.equal(
    sigParam,
    crypto.createHmac('sha256', env.STREAM_SECRET).update(`abcdefghijk:${expParam}`).digest('base64url')
  );

  // 4. Fallback when only RESOLVER_API_KEY is set (no STREAM_SECRET): calls authenticated /resolve
  const keyOnlyEnv = {
    RESOLVER_SERVICE_URL: 'https://resolver.test',
    RESOLVER_API_KEY: 'only-api-key',
  };
  let keyOnlyHeader = null;
  const keyOnlyFetch = async (_url, init) => {
    keyOnlyHeader = init.headers?.['X-Resolver-Key'];
    return Response.json({ url: 'https://resolver.test/stream?id=abcdefghijk&exp=999&sig=from-resolver' });
  };
  const keyOnlyAuth = loadTsModule('src/audio/resolver-auth.ts', { env: keyOnlyEnv, fetch: keyOnlyFetch });
  const keyOnlyVault = loadTsModule('src/app/stream-vault/stream/route.ts', {
    env: keyOnlyEnv,
    fetch: keyOnlyFetch,
    mocks: {
      '@/audio/vault': vault,
      '@/audio/resolver-auth': keyOnlyAuth,
      '@/music/audius/client': { isTrustedAudiusOrigin: async () => false },
    },
  });
  const keyOnlyRes = await keyOnlyVault.GET({
    nextUrl: new URL('https://cloudio.app/stream-vault/stream?id=abcdefghijk'),
    headers: new Headers(),
  });
  assert.equal(keyOnlyRes.status, 307);
  assert.equal(keyOnlyHeader, 'only-api-key');
  assert.equal(keyOnlyRes.headers.get('location'), 'https://resolver.test/stream?id=abcdefghijk&exp=999&sig=from-resolver');

  // 5. Missing RESOLVER_SERVICE_URL returns 503 cleanly
  const unconfiguredEnv = { RESOLVER_SERVICE_URL: '' };
  const unconfiguredAuth = loadTsModule('src/audio/resolver-auth.ts', { env: unconfiguredEnv });
  const unconfiguredResolve = loadTsModule('src/app/api/resolve/[trackId]/route.ts', {
    env: unconfiguredEnv,
    mocks: {
      '@/audio/vault': vault,
      '@/audio/resolver-auth': unconfiguredAuth,
      '@/music/audius/provider': { audiusProvider: {} },
    },
  });
  const res503 = await unconfiguredResolve.GET(
    {
      nextUrl: new URL('https://cloudio.app/api/resolve/ytm:abcdefghijk'),
      headers: new Headers(),
    },
    { params: Promise.resolve({ trackId: 'ytm:abcdefghijk' }) }
  );
  assert.equal(res503.status, 503);
});
