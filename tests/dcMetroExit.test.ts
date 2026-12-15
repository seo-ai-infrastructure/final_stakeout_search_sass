import test from 'node:test';
import assert from 'node:assert/strict';
import { judgeExit, judgeDcMetroExit, dcMetroPoint, parseIpapi, parseIpinfo } from '../packages/core/proxyGate';
import { dcMetroLocationProof } from '../packages/core/locationProof';

const point = { lat: 38.9072, lng: -77.0369 };
const nearby = { lat: 38.9907, lng: -77.0261 };
const cityCoords = (city: string, state: string) => {
  if (city === 'Silver Spring' && state === 'MD') return nearby;
  if (city === 'Washington' && state === 'DC') return point;
  if (city === 'Norfolk' && state === 'VA') return { lat: 36.85, lng: -76.29 };
  return null;
};
const ev = () => ({
  ipinfo: { ip: '203.0.113.10', country: 'US', region: 'Maryland', city: 'Silver Spring', org: 'AS21928 T-Mobile USA, Inc.', coordinates: nearby },
  ipapi: { ip: '203.0.113.10', countryCode: 'US', region: 'MD', regionName: 'Maryland', city: 'Silver Spring', isp: 'T-Mobile USA', org: 'T-Mobile', as: 'AS21928 T-Mobile USA', hosting: false, proxy: false, coordinates: nearby },
  google: { host: 'www.google.com', lang: 'en-US', usFooter: true },
});
const decide = (e: Parameters<typeof judgeDcMetroExit>[0]) => judgeDcMetroExit(e, { point }, cityCoords);

test('a verified nearby Maryland carrier is eligible only through the DC metro gate', () => {
  assert.equal(judgeExit(ev(), { stateCode: 'DC' }).ok, false);
  const v = decide(ev());
  assert.equal(v.ok, true);
  assert.equal(v.nearbyMetro?.rule, 'dc_mobile_metro');
  assert.equal(v.nearbyMetro?.sources.length, 2);
  assert.equal(v.nearbyMetro?.sources[0].state, 'MD');
  assert.ok(v.nearbyMetro!.sources.every(s => s.distanceKm < 10));
  assert.equal(judgeExit(ev(), { stateCode: 'NY' }).ok, false);
});

test('nearby Virginia works, but a distant Virginia carrier does not', () => {
  const e = ev();
  Object.assign(e.ipinfo, { region: 'Virginia', city: 'Arlington', coordinates: { lat: 38.8816, lng: -77.0910 } });
  Object.assign(e.ipapi, { region: 'VA', regionName: 'Virginia', city: 'Arlington', coordinates: e.ipinfo.coordinates });
  assert.ok(decide(e).nearbyMetro);
  e.ipapi.coordinates = { lat: 36.85, lng: -76.29 };
  assert.equal(decide(e).ok, false);
  assert.ok(decide(e).reasons.includes('DC_METRO_EXIT_TOO_FAR'));
});

test('normal DC passes through the existing gate, distant points gain no exception', () => {
  const e = ev();
  Object.assign(e.ipinfo, { region: 'District of Columbia', city: 'Washington', coordinates: point });
  Object.assign(e.ipapi, { region: 'DC', regionName: 'District of Columbia', city: 'Washington', coordinates: point });
  assert.equal(decide(e).ok, true);
  assert.equal(decide(e).nearbyMetro, undefined);
  assert.equal(dcMetroPoint({ lat: 39.95, lng: -75.16 }), false);
  assert.equal(judgeDcMetroExit(ev(), { point: { lat: 39.95, lng: -75.16 } }, cityCoords).ok, false);
});

test('all network, region, carrier and available-source safeguards remain in force', () => {
  for (const bad of [
    (e: ReturnType<typeof ev>) => { e.ipapi.hosting = true; },
    (e: ReturnType<typeof ev>) => { e.ipapi.ip = '203.0.113.11'; },
    (e: ReturnType<typeof ev>) => { e.ipapi.countryCode = 'CA'; },
    (e: ReturnType<typeof ev>) => { e.ipinfo.region = 'New York'; },
    (e: ReturnType<typeof ev>) => { e.ipapi.regionName = 'New York'; },
    (e: ReturnType<typeof ev>) => { e.ipapi.as = 'AS6167 Verizon Wireless'; },
    (e: ReturnType<typeof ev>) => { e.ipapi.as = ''; e.ipapi.isp = 'Comcast'; },
    (e: ReturnType<typeof ev>) => { e.ipinfo.org = ''; },
    (e: ReturnType<typeof ev>) => { e.ipinfo.org = 'AS7922 Comcast'; e.ipapi.as = 'AS7922 Comcast'; },
    (e: ReturnType<typeof ev>) => { e.google.host = 'google.ca'; },
  ]) {
    const e = ev(); bad(e); assert.equal(decide(e).ok, false);
  }
  assert.equal(judgeDcMetroExit(ev(), { point, isp: 'Verizon' }, cityCoords).ok, false);
  assert.ok(decide({ ...ev(), ipapi: null }).nearbyMetro);
  assert.ok(decide({ ...ev(), ipinfo: null }).nearbyMetro);
});

test('city lookup is a conservative fallback when a geolocation source omits coordinates', () => {
  const e = ev();
  const { coordinates: _a, ...ipinfo } = e.ipinfo;
  const { coordinates: _b, ...ipapi } = e.ipapi;
  assert.equal(decide({ ...e, ipinfo, ipapi }).nearbyMetro?.sources[0].locationBasis, 'city_centroid');
  assert.equal(decide({ ...e, ipinfo: { ...ipinfo, city: 'Unknown' }, ipapi }).ok, false);
  assert.deepEqual(parseIpinfo(JSON.stringify({ ip: '203.0.113.10', loc: '38.99,-77.02' }))?.coordinates, { lat: 38.99, lng: -77.02 });
  assert.deepEqual(parseIpapi(JSON.stringify({ status: 'success', query: '203.0.113.10', lat: 38.99, lon: -77.02 }))?.coordinates, { lat: 38.99, lng: -77.02 });
});

const footer = 'Washington, DC - From your device';
const fix = 'gps_fix=last location=Location[fused 38.9072,-77.0369 hAcc=15.0 et=+1h1m1s250ms]';
const meta = ['location_refreshed=1', 'gps_capture_start_uptime=3650.00', 'gps_observed_uptime=3662.00', fix].join('\n');

test('confirmed GPS, not exact proxy ZIP, is the precise location anchor', () => {
  const proof = dcMetroLocationProof(point, footer, meta, cityCoords);
  assert.ok(proof);
  assert.equal(proof.observedZip, null);
  assert.equal(proof.fixDistanceM, 0);
  assert.equal(proof.fixAgeMs, 750);
  assert.ok(dcMetroLocationProof(point, '20005, Washington, DC - From your device', meta, cityCoords));
});
test('metro exit cannot waive phone location verification', () => {
  for (const label of ['Norfolk, VA - From your device', 'Washington, DC - From your IP address', 'Unknown, MD - From your device', '90210, Beverly Hills, CA - From your device', null])
    assert.equal(dcMetroLocationProof(point, label, meta, cityCoords), null);
  for (const broken of [meta.replace('location_refreshed=1', 'location_refreshed=0'), meta.replace('3662.00', '3800.00'), meta.replace('hAcc=15.0', 'hAcc=500.0'), meta.replace('38.9072,-77.0369', '38.92,-77.0369'), 'location_refreshed=1'])
    assert.equal(dcMetroLocationProof(point, footer, broken, cityCoords), null);
});

test('DC neighborhoods and differing or unavailable ZIP labels are regional, not a GPS target', () => {
  for (const label of ['Woodley Park, Washington, DC', 'Shaw, Washington, DC', 'H Street Corridor, Washington, DC', '20540, Washington, DC', 'Washington, DC 20003']) {
    const proof = dcMetroLocationProof(point, label + ' - From your device', meta, cityCoords);
    assert.ok(proof, label);
    assert.equal(proof.fixDistanceM, 0);
    assert.equal(proof.observedState, 'DC');
  }
  assert.equal(dcMetroLocationProof(point, 'Shaw, Washington, DC - From your IP address', meta, cityCoords), null);
  assert.equal(dcMetroLocationProof(point, 'Shaw, Washington, DC - From your device', meta.replace('38.9072,-77.0369','38.92,-77.0369'), cityCoords), null);
});
