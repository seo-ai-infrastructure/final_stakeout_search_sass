import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OneBoxBeacon, OneBoxKey } from '../apps/nextjs/src/components/OneBoxBeacon';
import { reportOneBox, reportPackReading } from '../apps/nextjs/src/lib/reportMapStyle';
import { paintOneBoxMarker } from '../apps/nextjs/src/lib/oneBoxMarker';
import { combinedReading } from '../apps/nextjs/src/lib/combinedMap';

const panel = {
  status: 'COMPLETED', rankFound: null, topCompetitors: ['Maple Plumbing'],
  proxyMeta: { rankFrom: 'single_business', finderShown: false },
};

test('the main report uses the Reporting 2.0 crown for both owners and the map key', () => {
  for (const own of [true, false]) {
    const icon = renderToStaticMarkup(createElement(OneBoxBeacon, { own }));
    assert.ok(icon.includes(own ? 'ov-you' : 'ov-them'));
    assert.match(icon, /ov-shield/);
    assert.ok(icon.includes(own ? '>YOU<' : '>RIVAL<'));
    const key = renderToStaticMarkup(createElement(OneBoxKey, { own, count: 3 }));
    assert.ok(key.includes(icon));
    assert.ok(key.includes(own ? 'Your OneBox (3)' : 'Competitor OneBox (3)'));
  }
});

test('the tracked business anchors the YOU label when comparing competitors', () => {
  const result = reportOneBox(panel, 'mobile_chrome', 'Ada Heating');
  assert.equal(reportPackReading(panel, 1).kind, 'own_onebox');
  assert.equal(result?.description, 'Competitor OneBox · Maple Plumbing');
  const home = { ...panel, rankFound: 1, topCompetitors: ['Ada Heating'] };
  assert.equal(reportPackReading(home, null).kind, 'other_onebox');
  assert.equal(reportOneBox(home, 'mobile_chrome', 'Ada Heating')?.description, 'Your OneBox · Ada Heating');
  const mixed = { ...home, insights: { you: { pos: 7 } } };
  assert.equal(reportOneBox(mixed, 'mobile_chrome', 'Ada Heating'), null);
});

test('MapLibre clones the right badge and preserves the combined AI position', () => {
  const templates = { querySelector: (selector: string) => ({ cloneNode: (deep: boolean) => deep && selector }) };
  const combined = combinedReading({
    rank: null, rankFrom: 'single_business', aiPos: 2, cited: true, hasAiOverview: true,
  });
  for (const own of [true, false]) {
    const content: unknown[] = [];
    const marker = {
      replaceChildren: (child: unknown) => content.splice(0, content.length, child),
      append: (child: { textContent: string }) => content.push(child.textContent),
      style: {}, classList: new Set(), ownerDocument: { createElement: () => ({ style: {} }) },
    };
    paintOneBoxMarker(marker as unknown as HTMLElement, templates as unknown as HTMLElement, own, combined);
    assert.deepEqual(content, [own ? '.ov-you' : '.ov-them', '#2']);
    assert.ok(marker.classList.has('report-onebox-pin'));
    paintOneBoxMarker(marker as unknown as HTMLElement, templates as unknown as HTMLElement, own, null);
    assert.deepEqual(content, [own ? '.ov-you' : '.ov-them']);
  }
});
