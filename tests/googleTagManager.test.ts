import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { GTM_ID, GTM_OFF, gtmInline } from '../apps/nextjs/src/lib/googleTagManager';

const PUBLIC = join(__dirname, '..', 'apps', 'nextjs', 'public');
const pages = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const f = join(dir, n); return statSync(f).isDirectory() ? pages(f) : n.endsWith('.html') ? [f] : []; });

// The rule: every page carries the Google tag once, first in <head>. A new static page must too.
test('google tag: every static page carries it exactly once, right after <head>', () => {
  for (const f of pages(PUBLIC)) {
    const path = '/' + relative(PUBLIC, f).split('\\').join('/');
    const html = readFileSync(f, 'utf8');
    const n = html.split('googletagmanager.com/gtm.js?id=' + GTM_ID).length - 1;
    if (GTM_OFF.some((p) => path.startsWith(p))) { assert.equal(n, 0, path + ' is a private page and must not carry the tag'); continue; }
    assert.equal(n, 1, path + ' must carry the Google tag exactly once (copy it from another page under public/)');
    assert.match(html, /<head>\s*(<!--[\s\S]*?-->\s*)?<script async src="https:\/\/www\.googletagmanager\.com\/gtm\.js/, path + ': the tag goes immediately after <head>');
  }
});

test('google tag: the app layout loads it in <head>, off private paths', () => {
  const layout = readFileSync(join(__dirname, '..', 'apps', 'nextjs', 'src', 'app', 'layout.tsx'), 'utf8');
  assert.match(layout, /<head>[\s\S]*gtmInline\(\)[\s\S]*<\/head>/);
  const js = gtmInline();
  assert.ok(js.includes('gtm.js?id=' + GTM_ID) && js.includes('/share') && js.includes('stakeoutsearch'));
  assert.ok(js.includes("gtag('config','AW-17280163819',{groups:'ads',allow_enhanced_conversions:true,allow_ad_personalization_signals:false})") && js.includes('gtag/js?id=AW-17280163819'), 'the Google Ads tag loads beside it, in its own group');
  assert.doesNotThrow(() => new Function('location', 'document', 'window', 'dataLayer', js));
});
