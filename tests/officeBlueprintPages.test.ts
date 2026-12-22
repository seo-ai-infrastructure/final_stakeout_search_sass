import test from 'node:test';
import assert from 'node:assert/strict';
import { collectBlueprintPages } from '../apps/nextjs/src/lib/officeBlueprintPages';

const resolve = async () => ['2001:4860:4860::8888', '8.8.8.8'];
const origin = 'https://firm.test/';
const ref = 'https://ref.test/find';
const example = `<html><head><title>Office &amp; Services</title><meta content="About us" name="description"/>
  <link rel="canonical" href="/canonical/"><meta name="robots" content="noindex"/>
  <script type="application/ld+json">{"@graph":[{"@type":["LegalService","Place"]}]}</script>
  <script type="application/ld+json">invalid</script></head><body><main>
  <h1>Services</h1>Our public information
  <script>avoid this</script><div hidden>private data</div>
  <a href="/contact?key=private">Contact</a>
  <a href="/contact#details">More</a>
  <a href="https://unknown.test/">Other</a>
  <a href="/logout/">Sign Out</a><a href="/file.pdf">File</a>
  <a href="/services/">Read about services</a>
  </main></body></html>`;

test('public evidence includes observed fields, direct inbound anchor, no scripts, no query tracking or external discovery', async () => {
  const visited: string[] = [];
  const result = await collectBlueprintPages(origin + '?utm_source=gbp#test', [ref], {
    resolve, read: async (url, address) => {
      visited.push(url.href);
      assert.equal(address, '8.8.8.8');
      return { status: 200, html: url.href === ref
        ? '<a rel="nofollow sponsored" href="https://www.firm.test/?track=agency">Firm profile</a>' : example };
    },
  });
  assert.deepEqual(visited.sort(), [origin, origin + 'contact', origin + 'services/', ref].sort());
  const [page, reference] = result;
  assert.equal(page.relationship, 'first_party');
  assert.equal(page.status, 'read');
  assert.equal(page.url, origin);
  assert.equal(page.title, 'Office & Services');
  assert.equal(page.description, 'About us');
  assert.equal(page.canonical, origin + 'canonical/');
  assert.equal(page.robots, 'noindex');
  assert.deepEqual(page.headings, ['H1 Services']);
  assert.deepEqual(page.schemaTypes, ['LegalService', 'Place']);
  assert.match(page.excerpt!, /Our public information/);
  assert.doesNotMatch(JSON.stringify(result), /private|avoid this|track=agency/);
  assert.equal(reference.relationship, 'external');
  assert.deepEqual(reference.targetLinks, [{ url: 'https://www.firm.test/', anchor: 'Firm profile', rel: 'nofollow sponsored' }]);
});

test('only permitted HTTPS hosts resolve, and no mixed public/private DNS answer is contacted', async () => {
  for (const ip of ['127.0.0.1', '169.254.169.254', '10.0.0.1', '192.0.2.1', '192.168.1.1', '172.16.0.1', '100.64.1.1',
    '198.19.0.1', '::ffff:7f00:1', 'fc00::1', 'fe80::1', '::1', '2001:db8::1', '64:ff9b::1', '2002::1']) {
    let requests = 0;
    const resolved: string[] = [];
    const pages = await collectBlueprintPages(origin,
      ['https://127.0.0.1/', 'https://[::1]/', 'https://user:pass@firm.test/', 'https://intra.local/', 'http://a.test', 'https://a.test:1234/', 'file:///path'], {
        resolve: async name => { resolved.push(name); return ['8.8.8.8', ip]; },
        read: async () => { requests++; return { status: 200, html: example }; },
      });
    assert.deepEqual(resolved, ['firm.test']);
    assert.equal(pages.length, 1);
    assert.equal(pages[0].status, 'unavailable');
    assert.equal(requests, 0);
  }
});

test('rejects off-domain redirects and validates the pinned IP again on same-host redirects', async () => {
  for (const location of ['https://third.test/other', 'https://127.0.0.1/', '/rebinding']) {
    let resolutions = 0, requests = 0;
    const [page] = await collectBlueprintPages(origin, [], {
      resolve: async () => ++resolutions === 1 ? ['8.8.8.8'] : ['10.0.0.1'],
      read: async () => { requests++; return { status: 302, location }; },
    });
    assert.equal(page.status, 'unavailable');
    assert.equal(requests, 1);
    assert.equal(resolutions, location === '/rebinding' ? 2 : 1);
  }
});

test('failures stay visible, never retry challenge pages and cap total research pages', async () => {
  let requests = 0;
  const rows = await collectBlueprintPages(origin, Array.from({ length: 15 }, (_, i) => ref + '/' + i), {
    resolve,
    read: async url => {
      requests++;
      if (url.pathname === '/find/0') return { status: 403 };
      if (url.pathname === '/find/1') return { status: 200, html: '<title>Access Denied</title>' };
      if (url.pathname === '/find/2') throw new Error('private network note');
      return { status: 200, html: example, truncated: true };
    },
  });
  assert.equal(requests, 8);
  assert.equal(rows.length, 8);
  assert.deepEqual(rows.slice(0, 4).map(p => p.status), ['read', 'blocked', 'blocked', 'unavailable']);
  assert.match(rows[0].note, /truncated/);
  assert.doesNotMatch(JSON.stringify(rows), /private network note/);
});
