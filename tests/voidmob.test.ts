import test from 'node:test';
import assert from 'node:assert/strict';
import { phoneProxyBindingStatus, MOBILE_HUBS, closestMobileHubs, mobileHubs, mobileProvider, voidmobCity, voidmobUser, voidmobRegionUser, parseVoidmobUsage, parseFlexLogin, voidmobConfigured } from '../packages/core/voidmob';
import { US_STATE_NAMES } from '../packages/core/proxySeller';

test('every state has hub cities', () => {
  for (const code of Object.keys(US_STATE_NAMES)) assert.ok(MOBILE_HUBS[code]?.length, code);
});

test('VoidMob spellings and the Flex username', () => {
  assert.equal(voidmobCity('New York'), 'New-York');
  assert.equal(voidmobCity('St. Louis'), 'St-Louis');
  assert.equal(voidmobCity('Salt Lake City'), 'Salt-Lake-City');
  assert.equal(voidmobUser('vm_abc', 'Tampa', 'a1b2c3d4e5f6', 30), 'vm_abc_c_US_city_Tampa_s_a1b2c3d4e5f6_ttl_30m');
  assert.equal(voidmobUser(' vm_abc ', 'Fort Worth', 'a1b2c3d4e5f6', 5000), 'vm_abc_c_US_city_Fort-Worth_s_a1b2c3d4e5f6_ttl_1440m');
  assert.throws(() => voidmobUser('vm_abc', 'Tampa', 'bad id!'), /PROXY_SESSION_ID_INVALID/);
});

test('hubs: the nearest big city in the point’s own state first (Lakeland → Tampa, New Kensington → Pittsburgh)', () => {
  const fl = mobileHubs({ lat: 28.0395, lng: -81.9498, stateCode: 'FL' });
  assert.deepEqual(fl.filter((h) => h.inState).map((h) => h.city), ['Tampa', 'Orlando', 'Jacksonville', 'Miami']);
  const pa = mobileHubs({ lat: 40.5698, lng: -79.7648, stateCode: 'pa' });
  assert.equal(pa[0].city, 'Pittsburgh');
  assert.ok(pa[0].km !== null && pa[0].km < 40);
  // Then at most two hubs over the state line, nearest first, within 400 km; none when switched off.
  const over = pa.filter((h) => !h.inState);
  assert.ok(over.length <= 2 && over.every((h) => h.state !== 'PA' && h.km !== null && h.km <= 400));
  assert.equal(mobileHubs({ lat: 40.5698, lng: -79.7648, stateCode: 'PA' }, { crossState: false }).some((h) => !h.inState), false);
  // Without a position, the state's hubs in their usual order.
  assert.deepEqual(mobileHubs({ stateCode: 'FL' }).map((h) => h.city), MOBILE_HUBS.FL);
});

test('mobile provider: VoidMob when set up, Decodo mobile as the alternative, nothing without a login', () => {
  const vm = { VOIDMOB_USERNAME: 'u', VOIDMOB_PASSWORD: 'p' };
  const dm = { DECODO_MOBILE_USERNAME: 'u', DECODO_MOBILE_PASSWORD: 'p' };
  assert.equal(mobileProvider({}), null);
  assert.equal(mobileProvider(vm), 'voidmob');
  assert.equal(mobileProvider(dm), 'decodo');
  assert.equal(mobileProvider({ ...vm, ...dm }), 'voidmob');
  assert.equal(mobileProvider({ ...vm, ...dm, MOBILE_PROVIDER: 'decodo' }), 'decodo');
  assert.equal(mobileProvider({ ...vm, MOBILE_PROVIDER: 'decodo' }), 'voidmob');
});

test("VoidMob: the package's own Flex login, read from VoidMob's reply (a new package only needs its ID)", () => {
  // The reply documented for POST /v1/proxies/:id/flex_credentials (values made up).
  const reply = { success: true, data: { proxy: { id: 'prx_1', status: 'active', gateway: { host: 'proxy.voidmob.com', port: 10092, protocol: 'http', username: 'vm_base', password: 'pw' } } } };
  assert.deepEqual(parseFlexLogin(reply, 'prx_1'), { proxyId: 'prx_1', host: 'proxy.voidmob.com', port: 10092, username: 'vm_base', password: 'pw' });
  // Gateway not set up yet, an error reply, or a login missing a part: nothing usable.
  assert.equal(parseFlexLogin({ success: true, data: { proxy: { id: 'prx_1', gateway: null } } }, 'prx_1'), null);
  assert.equal(parseFlexLogin({ success: false, error: { code: 'PROXY_EXHAUSTED' } }, 'prx_1'), null);
  assert.equal(parseFlexLogin({ data: { proxy: { gateway: { username: 'vm_base', password: '' } } } }, 'prx_1'), null);
  assert.equal(parseFlexLogin(null, 'prx_1'), null);
  // Host and port fall back to VoidMob's Flex gateway.
  assert.deepEqual(parseFlexLogin({ data: { proxy: { gateway: { username: ' vm_base ', password: 'pw' } } } }, 'prx_2'), { proxyId: 'prx_2', host: 'proxy.voidmob.com', port: 10092, username: 'vm_base', password: 'pw' });
  // Set up with the API key and package ID alone, or with a fixed login.
  assert.equal(voidmobConfigured({ VOIDMOB_API_KEY: 'k', VOIDMOB_PROXY_ID: 'prx_1' }), true);
  assert.equal(mobileProvider({ VOIDMOB_API_KEY: 'k', VOIDMOB_PROXY_ID: 'prx_1' }), 'voidmob');
  assert.equal(voidmobConfigured({ VOIDMOB_API_KEY: 'k' }), false);
  assert.equal(voidmobConfigured({ VOIDMOB_PROXY_ID: 'prx_1' }), false);
});

test('VoidMob Chrome selects closest hubs from the pin, not the scan centre or state border', () => {
  const fl = closestMobileHubs({ lat: 28.0395, lng: -81.9498, stateCode: 'FL' });
  assert.equal(fl[0].city, 'Tampa');
  const hoboken = closestMobileHubs({ lat: 40.744, lng: -74.033, stateCode: 'NJ' });
  assert.ok(hoboken.some(h => h.city === 'New York' && h.state === 'NY'));
  const arlington = closestMobileHubs({ lat: 38.8816, lng: -77.091, stateCode: 'VA' });
  assert.ok(arlington.some(h => h.city === 'Washington' && h.state === 'DC'));
  const border = closestMobileHubs({ lat: 39.05, lng: -94.58, stateCode: 'KS' }, { crossState: false });
  assert.ok(border.every(h => h.state === 'KS'));
});
test('VoidMob state fallback uses only the documented numeric subdivision selector', () => {
  assert.equal(voidmobRegionUser('vm_base', 123, 'a1b2c3d4', 30), 'vm_base_c_US_sd_123_s_a1b2c3d4_ttl_30m');
  assert.throws(() => voidmobRegionUser('vm_base', 0, 'a1b2c3d4'), /PROXY_REGION_ID_INVALID/);
  assert.equal(parseFlexLogin({ data: { proxy: { id: 'prx_old', gateway: { username: 'u', password: 'p' } } } }, 'prx_new'), null);
});

test('VoidMob usage: valid zero is supported but a missing or invalid balance is not a fresh meter reading', () => {
  assert.deepEqual(parseVoidmobUsage({ data: { usage: { remaining_bytes: 0, total_gb_allocated: 10, daily_bytes: 22 } } }),
    { leftBytes: 0, todayBytes: 22, limitBytes: 10 * 1073741824 });
  assert.equal(parseVoidmobUsage({ data: { usage: { remaining_bytes: null, total_gb_allocated: 10 } } }), null);
  assert.equal(parseVoidmobUsage({ success: false, data: { usage: { remaining_bytes: 0, total_gb_allocated: 10 } } }), null);
});


test('VoidMob phone proxy binding: absent readback never claims verification or blocks a valid exit', () => {
  assert.equal(phoneProxyBindingStatus('expected', null), 'unavailable');
  assert.equal(phoneProxyBindingStatus('expected', ''), 'unavailable');
  assert.equal(phoneProxyBindingStatus('expected', 'expected'), 'verified');
  assert.equal(phoneProxyBindingStatus('expected', 'other'), 'mismatch');
});

test('VoidMob phone proxy binding: an observed mismatch requires positive confirmation after rebind', () => {
  assert.equal(phoneProxyBindingStatus('expected', null, true), 'mismatch');
  assert.equal(phoneProxyBindingStatus('expected', 'other', true), 'mismatch');
  assert.equal(phoneProxyBindingStatus('expected', 'expected', true), 'verified');
});
