import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractReadableArticleText,
  validatePublicWebUrl,
  verifyPublicHostDns,
} from './webSotGuard';
import {
  fetchOpenWebSoil,
  searchFullOpenWeb,
  unwrapBingApiclickUrl,
} from './openWebService';

test('validatePublicWebUrl permits any public http/https domain and blocks internal/unsafe targets', () => {
  const allowed = [
    'https://example.com',
    'https://docs.prisma.io/orm/prisma-schema/overview',
    'http://info.cern.ch/hypertext/WWW/TheProject.html',
    'https://www.aljazeera.net/news/',
    'https://raw.githubusercontent.com/prisma/prisma/main/package.json',
  ];
  for (const url of allowed) {
    const res = validatePublicWebUrl(url);
    assert.equal(res.valid, true, `Expected public URL to be allowed: ${url}`);
    assert.ok(res.host);
  }

  const blocked = [
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'ftp://example.com/file',
    'https://localhost/admin',
    'http://127.0.0.1/secret',
    'https://[::1]/secret',
    'http://169.254.169.254/latest/meta-data/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'https://10.0.0.5/internal',
    'https://172.16.0.1/internal',
    'https://192.168.1.1/router',
    'http://redis/keys',
    'https://service.local/api',
    'https://user:pass@example.com/private',
    'https://example.com:8443/alt-port',
  ];
  for (const url of blocked) {
    const res = validatePublicWebUrl(url);
    assert.equal(res.valid, false, `Expected unsafe/internal URL to be blocked: ${url}`);
  }
});

test('verifyPublicHostDns blocks loopback/private addresses and resolves public hosts', async () => {
  const blockedLocal = await verifyPublicHostDns('127.0.0.1');
  assert.equal(blockedLocal.ok, false);

  const blockedHost = await verifyPublicHostDns('localhost');
  assert.equal(blockedHost.ok, false);

  const allowedPublic = await verifyPublicHostDns('example.com');
  assert.equal(allowedPublic.ok, true);
});

test('extractReadableArticleText strips chrome/scripts and preserves clean article content', () => {
  const html = `
    <html>
      <head>
        <title>Open Web Article</title>
        <meta name="description" content="A sample scientific explanation." />
        <style>body { color: black; }</style>
        <script>console.log("ignore me");</script>
      </head>
      <body>
        <nav><a href="/">Home</a><a href="/about">About</a></nav>
        <main>
          <article>
            <h1>Why Ice Floats on Water</h1>
            <p>Solid ice is less dense than liquid water because hydrogen bonds form an open crystalline lattice.</p>
            <p>Because density of ice is about 0.92 grams per cubic centimeter, buoyant force lifts it to the surface.</p>
          </article>
        </main>
        <footer>Copyright 2026</footer>
      </body>
    </html>
  `;
  const parsed = extractReadableArticleText(html);
  assert.equal(parsed.title, 'Open Web Article');
  assert.equal(parsed.description, 'A sample scientific explanation.');
  assert.match(parsed.text, /hydrogen bonds form an open crystalline lattice/);
  assert.doesNotMatch(parsed.text, /ignore me|Copyright 2026/);
});

test('unwrapBingApiclickUrl unwraps public publisher URLs and rejects private targets', () => {
  const pub = unwrapBingApiclickUrl(
    'http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3a%2f%2fwww.sciencedaily.com%2freleases%2f2026.htm'
  );
  assert.equal(pub, 'https://www.sciencedaily.com/releases/2026.htm');

  const ssrfAttempt = unwrapBingApiclickUrl(
    'http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=http%3a%2f%2f169.254.169.254%2flatest%2fmeta-data%2f'
  );
  assert.equal(ssrfAttempt, null);
});

test('fetchOpenWebSoil fetches an arbitrary non-Wikipedia public URL live (example.com)', async () => {
  const res = await fetchOpenWebSoil({ rawUrl: 'https://example.com' });
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  if (res.body.ok) {
    assert.equal(res.body.mode, 'direct_url');
    assert.equal(res.body.sourceHost, 'example.com');
    assert.match(res.body.title, /Example Domain/i);
    assert.match(res.body.extract, /illustrative examples|documentation/i);
  }
});

test('searchFullOpenWeb and fetchOpenWebSoil return multi-domain live results for open-world queries', async () => {
  const search = await searchFullOpenWeb({ rawQuery: 'why does ice float on water', lang: 'en' });
  assert.equal(search.ok, true);
  assert.ok(search.results.length >= 2, `Expected multiple open web results, got ${search.results.length}`);
  const uniqueHosts = new Set(search.results.map((r) => r.sourceHost));
  assert.ok(uniqueHosts.size >= 2, `Expected multi-domain results, got hosts: ${[...uniqueHosts].join(', ')}`);

  const soil = await fetchOpenWebSoil({ rawQuery: 'why does ice float on water', lang: 'en' });
  assert.equal(soil.status, 200);
  assert.equal(soil.body.ok, true);
  if (soil.body.ok) {
    assert.equal(soil.body.mode, 'open_web_search');
    assert.ok(soil.body.extract.length >= 100);
    assert.ok(soil.body.extraSources.length >= 2);
  }
});
