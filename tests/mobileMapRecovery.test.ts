import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leaderboardTarget, listingLabel } from '../packages/core/listingLabel';
import { meteredOnlyRecovery, needsMapsRecovery } from '../packages/core/mobileRecovery';
import { verifiedMapsSearch, recoveryListCovered } from '../apps/worker/src/xmlParser';

test('numeric Maps labels stay plain text, distinct from the base location', () => {
  const name = listingLabel('&#119832;&#119828;&#119813;&#119842;&#119857;&#119842;&#119853; - Union City');
  assert.equal(name, 'YUFixit - Union City');
  assert.equal(listingLabel('&#x1d418; &#x26; &#x1F600;'), 'Y & 😀');
  assert.equal(listingLabel('&#0; &#xD800; &#9999999;'), '&#0; &#xD800; &#9999999;');
  assert.equal(listingLabel('&#38;#65;'), '&#65;');
  assert.equal(leaderboardTarget(name.toLowerCase(), 'yufixit', true), false);
  assert.equal(leaderboardTarget('yufixit', 'yufixit', true), true);
});

test('only a refunded mobile retry without a second route uses per-job backoff', () => {
  const scan = { targetType:'mobile_maps', network:'mobile', laneOnly:false, proxyRegion:null };
  const pin = { isRefunded:true, scan };
  assert.equal(meteredOnlyRecovery(pin, false), true);
  assert.equal(meteredOnlyRecovery(pin, true), false);
  assert.equal(meteredOnlyRecovery({ ...pin, isRefunded:false }, false), false);
  for (const overrides of [{network:'residential'}, {laneOnly:true}, {targetType:'mobile_apple'}, {proxyRegion:'NJ'}])
    assert.equal(meteredOnlyRecovery({ ...pin, scan:{ ...scan, ...overrides } }, false), false);
  assert.equal(needsMapsRecovery(null), false);
  assert.equal(needsMapsRecovery({attempts:[{reason:'PROXY_EXIT_CHANGED'}]}), false);
  assert.equal(needsMapsRecovery({attempts:[{reason:'UNRECOGNIZED_RESULT_LAYOUT'}]}), true);
});

test('require the exact Maps search with a named result in the same window', () => {
  const pkg = 'com.google.android.apps.maps';
  const box = '<node package="'+pkg+'" resource-id="'+pkg+':id/search_omnibox_text_box" content-desc="Mac repair" />';
  const list = '<node resource-id="'+pkg+':id/search_list_layout"><node><node resource-id="'+pkg+':id/title" text="Example Shop"/></node></node>';
  const xml = '<hierarchy><node>'+box+list+'</node></hierarchy>';
  assert.equal(verifiedMapsSearch(xml,'mac repair'), true);
  assert.equal(verifiedMapsSearch(xml,'mac repair near me'), false);
  assert.equal(verifiedMapsSearch(xml.replace('id/title','id/call'),'mac repair'), false);
  assert.equal(verifiedMapsSearch(xml.replace('search_list_layout','explore_tab_home_title_card'),'mac repair'), false);
  assert.equal(verifiedMapsSearch(xml.replace(box,box+'</node><node>'),'mac repair'), false);
});

test('a still-moving series of six names is not a complete native list', () => {
  const names = ['A','B','C','D','E','F'];
  const shots = Array.from({length:16}, (_, n) => '<hierarchy><node resource-id="search_list_layout"><node resource-id="title" text="F" bounds="[1,'+n+'][4,20]"/></node></hierarchy>');
  assert.equal(recoveryListCovered(shots.slice(0,13), names),false);
  assert.equal(recoveryListCovered(shots, names),false);
  assert.equal(recoveryListCovered(shots, Array.from({length:15}, (_,i)=>String(i))),true);
  shots[14]=shots[15]=shots[13];
  assert.equal(recoveryListCovered(shots, names),true);
  assert.equal(recoveryListCovered(shots, []),false);
});
