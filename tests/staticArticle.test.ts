import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { staticArticle } from '../apps/nextjs/src/lib/staticArticle';

test('the standalone research article retains its evidence and script dependencies in the shared shell', () => {
  const source = readFileSync(new URL('../apps/nextjs/public/intelligence/aio-position-zero/index.html', import.meta.url), 'utf8');
  const article = staticArticle(source);
  assert.match(article.beforeHeader, /Skip to the article/);
  assert.match(article.header, /class="site-header"/);
  assert.doesNotMatch(article.body, /<header class="site-header"/);
  for (const id of ['article-data', 'article-media', 'archive-media', 'archive-explorer', 'main']) {
    assert.ok(article.body.includes('id="' + id + '"'), id);
  }
  assert.ok(article.styles.join('').includes('.page-shell'));
  assert.deepEqual(article.stylesheets, ['/intelligence/aio-position-zero/editorial.css']);
  assert.deepEqual(article.scripts.map((script) => script.src?.split('/').at(-1)), ['grid.js', 'article.js', 'archive-data.js', 'multigrid.js', 'explorer.js', 'reader.js']);
  assert.equal(article.scripts.find((script) => script.src?.endsWith('archive-data.js'))?.id, 'archive-data');
  assert.doesNotMatch(article.body, /<script[^>]+src=/);
  assert.doesNotMatch(article.body, /googletagmanager\.com/, 'the root layout owns the site tag');
});

test('other standalone pages preserve their public header, templates, and ordered runtimes', () => {
  for (const name of ['agency', 'wall-of-shame']) {
    const source = readFileSync(new URL('../apps/nextjs/public/' + name + '/index.html', import.meta.url), 'utf8');
    const page = staticArticle(source, { headerClass: 'gh', allowInlineRuntime: true });
    assert.match(page.header, /<header class="gh">/);
    assert.ok(page.styles.length > 0);
    assert.doesNotMatch(page.body, /<header class="gh">/);
    assert.ok(page.scripts.every((script) => !script.code?.includes("gtag('config'")), 'the root owns analytics');
    if (name === 'wall-of-shame') {
      assert.match(page.body, /id="wall-tpl"/);
      assert.ok(page.scripts.some((script) => script.type === 'module'));
      assert.ok(page.scripts.some((script) => script.code?.includes('window.__wallRender')));
    }
  }
});

test('the trusted article adapter fails clearly if its document structure or runtime contract changes', () => {
  assert.throws(() => staticArticle('<html>No article</html>'), /no body/);
  assert.throws(() => staticArticle('<body><h1>No header</h1></body>'), /no site header/);
  assert.throws(() => staticArticle('<body><header class="site-header"></header><script>alert(1)</script></body>'), /explicit runtime adapter/);
  assert.throws(() => staticArticle('<body><header class="site-header"></header><script src="https://example.com/code.js"></script></body>'), /Unexpected external/);
});
