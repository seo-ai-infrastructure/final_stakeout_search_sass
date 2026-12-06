import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseConversationGoogleLink, validConversationCenter } from '../apps/nextjs/src/lib/conversationLocations';

test('a Google place link uses the place coordinates, not the camera center', () => {
  const result = parseConversationGoogleLink('https://www.google.com/maps/place/Example+Plumbing/@29.1,-80.2,12z/data=!4m6!3m5!1s0x123:0x456!8m2!3d28.0395!4d-81.9498!16s%2Fg%2F11c5wk8bxd');
  assert.equal(result?.name, 'Example Plumbing');
  assert.equal(result?.kgmid, '/g/11c5wk8bxd');
  assert.deepEqual(result?.center, { lat: 28.0395, lng: -81.9498 });
});

test('camera-only links and conflicting place coordinates require choosing a center', () => {
  assert.equal(parseConversationGoogleLink('https://www.google.com/maps/place/Example/@29.1,-80.2,12z')?.center, null);
  assert.equal(parseConversationGoogleLink('https://www.google.com/maps/place/Example/data=!3d28.1!4d-81.9!3d29.1!4d-82.9')?.center, null);
  assert.equal(parseConversationGoogleLink('https://www.google.com/maps/dir/Start/End/data=!3d28.1!4d-81.9')?.center, null);
});

test('only supported Google URLs can enter the listing-link flow', () => {
  for (const value of [
    'https://google.com.evil.example/maps/place/Test/data=!3d28!4d-81',
    'https://evilgoogle.com/maps/place/Test',
    'https://example.com/?url=https://google.com/maps/place/Test',
    'https://user:password@www.google.com/maps/place/Test',
    'https://www.google.com:8443/maps/place/Test',
    'javascript:alert(1)',
    'https://www.google.com/account',
  ]) assert.equal(parseConversationGoogleLink(value), null, value);
  assert.ok(parseConversationGoogleLink('maps.app.goo.gl/Example123'));
  assert.ok(parseConversationGoogleLink('https://share.google/Example123'));
});

test('Place IDs remain distinct from Google knowledge graph IDs', () => {
  const result = parseConversationGoogleLink('https://www.google.com/maps/search/?api=1&query=Example+Business&query_place_id=ChIJExample123');
  assert.equal(result?.placeId, 'ChIJExample123');
  assert.equal(result?.kgmid, undefined);
  assert.equal(result?.center, null);
  assert.equal(result?.name, 'Example Business');
});

test('missing or invalid coordinates cannot silently become zero coordinates', () => {
  for (const [lat, lng] of [[null, null], ['', ''], [undefined, undefined], ['28', '-81'], [NaN, 0], [0, Infinity], [86, 0], [0, 181]]) {
    assert.equal(validConversationCenter(lat, lng), null);
  }
  assert.deepEqual(validConversationCenter(0, 0), { lat: 0, lng: 0 });
  assert.equal(parseConversationGoogleLink('https://www.google.com/maps/place/Test/data=!3d900!4d-81')?.center, null);
});
