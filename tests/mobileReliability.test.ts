import test from 'node:test';
import assert from 'node:assert/strict';
import { mobileChromeLocationProof, coordinateBackedLocation } from '../packages/core/locationProof';
import { judgeMobileCarrierExit, judgeExit, parseIpapi } from '../packages/core/proxyGate';
import { kindLabel } from '../packages/core/runLog';
import { emptyCircuit, finishCircuit, claimCircuit, circuitBlocked, circuitReason, CIRCUIT_COOLDOWN_MS, CIRCUIT_WINDOW_MS } from '../apps/worker/src/mobileCircuitState';

const point = { lat: 40.744582, lng: -74.015976 };
const footer = '10011, New York, NY - From your device';
const fix = 'gps_fix=last location=Location[gps 40.744582,-74.015976 hAcc=15.0 et=+1h1m1s250ms]';
const meta = ['location_refreshed=1','gps_capture_start_elapsed_ms=3650000','gps_observed_elapsed_ms=3662000',fix].join('\n');

test('mobile Chrome: neighborhood and ZIP are labels, the same-run device fix is the proof', () => {
  for (const label of [footer, 'Woodley Park, Washington, DC - From your device', 'Manhattan - From your device', '10001 - From your device']) {
    const result = mobileChromeLocationProof(point, label, meta);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.proof.fixDistanceM, 0);
  }
  assert.equal(coordinateBackedLocation(point, '90210, Beverly Hills, CA - From your device', meta), null);
  assert.equal(mobileChromeLocationProof(point, null, meta, '07030, Hoboken, NJ').ok, true);
  assert.deepEqual(mobileChromeLocationProof(point, 'Unverified label', meta, '07030, Hoboken, NJ'), {ok:false,reason:'LOCATION_SOURCE_UNVERIFIED'});
  assert.deepEqual(mobileChromeLocationProof(point, footer.replace('From your device','From your IP address'), meta), {ok:false,reason:'LOCATION_FROM_IP'});
  assert.deepEqual(mobileChromeLocationProof(point, null, meta), {ok:false,reason:'LOCATION_SOURCE_UNVERIFIED'});
});
test('mobile Chrome: actionable reasons distinguish all independent proof failures', () => {
  const cases = [
    [meta.replace('location_refreshed=1','location_refreshed=0'),'LOCATION_REFRESH_UNSUCCESSFUL'],
    [meta.replace('gps_observed_elapsed_ms=','missing_clock='),'LOCATION_GPS_CLOCK_MISMATCH'],
    [meta.replace('3662000','3661000'),'LOCATION_GPS_CLOCK_MISMATCH'],
    [meta.replace('3662000','3800000'),'LOCATION_GPS_STALE'],
    [meta.replace('hAcc=15.0','hAcc=500.0'),'LOCATION_GPS_INACCURATE'],
    [meta.replace('40.744582','40.730109'),'LOCATION_GPS_OUTSIDE_TOLERANCE'],
    [meta.replace(fix,''),'LOCATION_GPS_MISSING'],
    [meta + '\nblocked=failed','LOCATION_CAPTURE_FAILED'],
    [meta + '\n' + fix.replace('gps ', 'fused ').replace('40.744582','40.730109'),'LOCATION_GPS_OUTSIDE_TOLERANCE'],
  ];
  for (const [receipt, reason] of cases) {
    assert.deepEqual(mobileChromeLocationProof(point, footer, receipt), {ok:false,reason});
    assert.notEqual(kindLabel(reason), reason);
  }
});

const info = { ip:'192.0.2.1', country:'US', region:'New Jersey', city:'Newark', org:'AS21928 T-Mobile USA' };
const api = { ip:'192.0.2.1', countryCode:'US', region:'NJ', regionName:'New Jersey', city:'Newark', isp:'T-Mobile', org:'T-Mobile', as:'AS21928 T-Mobile USA', hosting:false, proxy:false, mobile:true };
const check = (ipinfo = info, ipapi = api) => judgeMobileCarrierExit({ipinfo, ipapi, google:null}, {stateCode:'NJ',point}, () => null);
test('mobile carrier exit can change IP only when replacement is independently verified', () => {
  assert.equal(check().ok, true);
  assert.equal(check({...info,ip:'192.0.2.2'},{...api,ip:'192.0.2.2'}).ok,true);
  assert.equal(check({...info,ip:'192.0.2.2'},api).ok,false);
  assert.equal(check({...info,region:'New York'}, {...api,region:'NY',regionName:'New York'}).ok,false);
  assert.equal(check({...info,country:'CA'}, {...api,countryCode:'CA'}).ok,false);
  assert.equal(check(info,{...api,hosting:true}).ok,false);
  assert.equal(check({...info,org:'AS7922 Comcast'}, {...api,as:'AS7922 Comcast',isp:'Comcast'}).ok,false);
  assert.equal(check({...info,org:'AS7018 AT&T'}, {...api,as:'AS7018 AT&T',isp:'AT&T',mobile:false}).ok,false);
  assert.equal(check({...info,org:'AS7018 AT&T'}, {...api,as:'AS7018 AT&T',isp:'AT&T',mobile:true}).ok,true);
  assert.equal(parseIpapi(JSON.stringify({...api,status:'success',query:api.ip}))?.mobile,true);
  assert.equal(judgeExit({ipinfo:{...info,org:'AS7922 Comcast'},ipapi:{...api,as:'AS7922 Comcast',isp:'Comcast'},google:null},{stateCode:'NJ'}).ok,true);
});
test('narrow DC mobile metro exception requires positive carrier and proximity', () => {
  const dc = {lat:38.9072,lng:-77.0369};
  const dcInfo = {...info,region:'Virginia',city:'Arlington',coordinates:{lat:38.8816,lng:-77.091}};
  const dcApi = {...api,region:'VA',regionName:'Virginia',city:'Arlington',coordinates:dcInfo.coordinates};
  const judge = (a = dcInfo,b = dcApi) => judgeMobileCarrierExit({ipinfo:a,ipapi:b,google:null},{stateCode:'DC',point:dc,dcMetro:true},()=>null);
  assert.equal(judge().ok,true);
  assert.equal(judge({...dcInfo,coordinates:{lat:36,lng:-80}},dcApi).ok,false);
  assert.equal(judge({...dcInfo,org:'AS7922 Comcast'},{...dcApi,as:'AS7922 Comcast',isp:'Comcast'}).ok,false);
});
const reason = 'LOCATION_GPS_STALE';
const event = (phone: string, why: string | null | undefined, started = 0, token = 'none') => ({phone, reason:why,started,token});
test('circuit trips on 3 of 5 matching technical failures on different phones, excluding cancellations', () => {
  let state = emptyCircuit();
  for (const [phone, why] of [['a',reason],['a',reason],['b',null],['b',undefined],['c',reason]] as const) {
    state = finishCircuit(state,event(phone,why),100).state;
  }
  assert.equal(state.hold?.reason,reason);
  assert.equal(state.attempts.length,4);
  assert.equal(circuitBlocked(state,101),true);
  let single = emptyCircuit();
  for(let i=0;i<5;i++) single = finishCircuit(single,event('same',reason),100+i).state;
  assert.equal(single.hold,undefined);
  assert.equal(finishCircuit(single,event('other',reason),100+CIRCUIT_WINDOW_MS+10).state.hold,undefined);
  assert.equal(circuitReason('CANCELLED'),undefined);
  assert.equal(circuitReason('DEVICE_LEASE_LOST'),undefined);
  assert.equal(circuitReason('PROXY_MOBILE_EXIT_RECHECK_FAILED'),'PROXY_MOBILE_EXIT_RECHECK_FAILED');
});
test('circuit admits one recovery probe, not older in-flight results; a failed probe waits again', () => {
  let state = emptyCircuit();
  for (let i=0;i<3;i++) state=finishCircuit(state,event('phone'+i,reason),100).state;
  const ready = 100 + CIRCUIT_COOLDOWN_MS;
  assert.equal(claimCircuit(state,'early',ready-1).allowed,false);
  const probe = claimCircuit(state,'probe',ready);
  assert.equal(probe.allowed,true);
  assert.equal(probe.probe,true);
  assert.equal(claimCircuit(probe.state,'another',ready+1).allowed,false);
  assert.equal(finishCircuit(probe.state,event('old',null),ready+2).state,probe.state);
  const reopened=finishCircuit(probe.state,event('probe-phone',reason,ready,'probe'),ready+3);
  assert.equal(reopened.transition,'reopened');
  assert.equal(circuitBlocked(reopened.state,ready+4),true);
  const later=ready+3+CIRCUIT_COOLDOWN_MS;
  const success=claimCircuit(reopened.state,'probe2',later);
  const closed=finishCircuit(success.state,event('phone2',null,later,'probe2'),later+1);
  assert.equal(closed.transition,'closed');
  assert.equal(closed.state.hold,undefined);
  assert.equal(finishCircuit(closed.state,event('old',reason,0),later+2).state.attempts.length,0);
});
