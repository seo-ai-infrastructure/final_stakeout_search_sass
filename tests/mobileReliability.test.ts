import { mobileChromeLocationLine, parseWebResults } from '../apps/worker/src/xmlParser';
import { searchLocationLine, searchedQuery, sameQuery } from '../packages/core/serpEvidence';
import { verifiedMobileFooterHunt } from '../packages/core/runLog';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mobileChromeLocationProof, coordinateBackedLocation, assessSearchTimeFix, isChromeRefreshFailure } from '../packages/core/locationProof';
import { judgeMobileCarrierExit, judgeExit, parseIpapi, parseIpinfo, possibleMobileAsn } from '../packages/core/proxyGate';
import { kindLabel } from '../packages/core/runLog';
import { nextMobileRefreshHistory, preferHealthyMobilePhones, MOBILE_REFRESH_REST_MS, type MobileRefreshHistory } from '../packages/core/mobilePhoneRecovery';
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
test('carrier fallback requires the requested ASN on the initial and replacement exits', () => {
  const verify = (requiredAsn:number, as:string, mobile=true) => judgeMobileCarrierExit({
    ipinfo:{...info,org:as}, ipapi:{...api,as,mobile}, google:null
  }, {stateCode:'NJ',point,anyState:true,requiredAsn}, () => null);
  assert.equal(verify(21928,'AS21928 T-Mobile USA').ok,true);
  assert.equal(verify(6167,'AS21928 T-Mobile USA').ok,false);
  assert.equal(verify(19108,'AS19108 Suddenlink').ok,false);
  assert.equal(verify(7018,'AS7018 AT&T',false).ok,false);
  assert.equal(verify(7018,'AS7018 AT&T',true).ok,true);
});
test('C Spire Wireless requires paired US cellular evidence and stays out of residential routing', () => {
  const network = 'AS15212 C Spire Wireless';
  const ipinfo = parseIpinfo(JSON.stringify({...info, org:network}))!;
  const response = {...api, status:'success', query:info.ip, as:network, isp:'C Spire', org:'C Spire Wireless'};
  const ipapi = parseIpapi(JSON.stringify(response))!;
  const ev = {ipinfo, ipapi, google:null};
  const opts = {stateCode:'NJ', point, anyState:true};
  const verify = (overrides: Partial<Parameters<typeof judgeMobileCarrierExit>[0]> = {}, requiredAsn?: number) =>
    judgeMobileCarrierExit({...ev, ...overrides}, {...opts, requiredAsn}, () => null);
  assert.equal(judgeExit(ev, opts).ok, false);
  assert.equal(possibleMobileAsn(15212), true);
  assert.equal(verify().ok, true);
  assert.equal(verify({}, 15212).ok, true);
  assert.equal(verify({}, 21928).ok, false);
  for (const overrides of [
    {ipinfo:null}, {ipapi:null}, {ipinfo:{...ipinfo, country:'CA'}}, {ipapi:{...ipapi, countryCode:'CA'}},
    {ipinfo:{...ipinfo, org:'C Spire Wireless'}}, {ipapi:{...ipapi, as:api.as}},
    {ipinfo:{...ipinfo, ip:'192.0.2.2'}}, {ipinfo:{...ipinfo, ip:''}, ipapi:{...ipapi, ip:''}},
    {ipapi:{...ipapi, hosting:true}}, {ipapi:{...ipapi, org:'Amazon'}},
    {ipapi:{...ipapi, mobile:false}}, {ipapi:{...ipapi, mobile:undefined}},
    {ipapi:parseIpapi(JSON.stringify({...response, mobile:'true'}))},
    {ipapi:parseIpapi(JSON.stringify({...response, hosting:undefined}))},
    {google:{host:'google.ca', lang:'en', usFooter:false}},
  ]) assert.equal(verify(overrides).ok, false, JSON.stringify(overrides));
  assert.equal(judgeMobileCarrierExit(ev, {...opts, isp:'Verizon'}, () => null).ok, false);
  for (const asn of [11272,19108]) {
    const label = 'AS' + asn + ' C Spire';
    assert.equal(possibleMobileAsn(asn), false);
    assert.equal(judgeMobileCarrierExit({ipinfo:{...ipinfo, org:label}, ipapi:{...ipapi, as:label}, google:null},
      {...opts, extraAsns:[asn]}, () => null).ok, false);
  }
});
test('Boost requires paired mobile proof and retains cloud partner labels in its receipt', () => {
  const ipinfo = {...info, org:'AS398378 Boost Mobile'};
  const ipapi = {...api, as:'AS398378 DISH Wireless', isp:'Amazon.com, Inc.', org:'AWS'};
  const ev = {ipinfo, ipapi, google:null};
  const opts = {stateCode:'NJ', point, anyState:true, provider:'voidmob' as const};
  const verify = (overrides: Partial<Parameters<typeof judgeMobileCarrierExit>[0]> = {}, requiredAsn?: number) =>
    judgeMobileCarrierExit({...ev, ...overrides}, {...opts, requiredAsn}, () => null);
  assert.equal(possibleMobileAsn(398378), true);
  assert.equal(judgeMobileCarrierExit(ev, {stateCode:'NJ', point, anyState:true}, () => null).ok, false);
  assert.equal(judgeExit(ev, {...opts, extraAsns:[398378]}).ok, false);
  // Neutral labels isolate ASN membership from the pre-existing ISP name matcher.
  const byNumber = {ipinfo:{...ipinfo, org:'AS398378'}, ipapi:{...ipapi, as:'AS398378', isp:'', org:''}, google:null};
  assert.equal(judgeExit(byNumber, opts).ok, false);
  assert.equal(judgeMobileCarrierExit(byNumber, opts, () => null).ok, true);
  const accepted = verify({}, 398378);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.network, [ipapi.as, ipapi.isp, ipapi.org, ipinfo.org].join(' · '));
  assert.equal(verify().ok, true);
  assert.equal(verify({}, 15212).ok, false);
  assert.equal(judgeMobileCarrierExit(ev, {...opts, isp:'Verizon'}, () => null).ok, false);
  for (const overrides of [
    {ipinfo:null}, {ipapi:null}, {ipinfo:{...ipinfo, country:'CA'}}, {ipapi:{...ipapi, countryCode:'CA'}},
    {ipinfo:{...ipinfo, org:'AS16509 Amazon'}}, {ipapi:{...ipapi, as:'AS17133 T-Fiber'}},
    {ipinfo:{...ipinfo, ip:'192.0.2.2'}}, {ipinfo:{...ipinfo, ip:''}, ipapi:{...ipapi, ip:''}},
    {ipapi:{...ipapi, hosting:true}}, {ipapi:{...ipapi, hosting:null}},
    {ipapi:{...ipapi, mobile:false}}, {ipapi:{...ipapi, mobile:undefined}},
    {google:{host:'google.ca', lang:'en', usFooter:false}},
  ]) assert.equal(verify(overrides).ok, false, JSON.stringify(overrides));
  for (const org of ['AWS hosting', 'Amazon Azure', 'AmazonCloud', 'AWS datacenter', 'AWS Google Cloud']) {
    assert.ok(verify({ipapi:{...ipapi, org}}).reasons.includes('DATACENTER_NETWORK'));
  }
  for (const asn of [16509,17133,21928,15212]) {
    const label = 'AS' + asn + ' Amazon';
    assert.equal(verify({ipinfo:{...ipinfo, org:label}, ipapi:{...ipapi, as:label}}).ok, false);
  }
});
test('VoidMob accepts a new mobile network only on agreeing US carrier observations', () => {
  const opts = {stateCode:'NJ', point, anyState:true, provider:'voidmob' as const};
  for (const label of ['AS17133 T-Mobile USA, Inc.', 'AS400123 Regional Wireless']) {
    const ipinfo = {...info, org:label};
    const ipapi = {...api, as:label, isp:'Regional', org:'Wireless'};
    const ev = {ipinfo, ipapi, google:null};
    const asn = Number(label.split(' ')[0].slice(2));
    const verify = (overrides: Partial<Parameters<typeof judgeMobileCarrierExit>[0]> = {}, requiredAsn?:number) =>
      judgeMobileCarrierExit({...ev,...overrides}, {...opts,requiredAsn}, () => null);
    assert.equal(possibleMobileAsn(asn),true);
    assert.equal(verify().ok,true);
    assert.equal(verify({},asn).ok,true);
    assert.equal(verify({},6167).ok,false);
    assert.equal(judgeMobileCarrierExit(ev,{stateCode:'NJ', point,anyState:true},()=>null).ok,false);
    for (const bad of [
      {ipinfo:null},{ipapi:null},{ipinfo:{...ipinfo,ip:'192.0.2.3'}},
      {ipinfo:{...ipinfo,country:'CA'}},{ipapi:{...ipapi,countryCode:'CA'}},
      {ipinfo:{...ipinfo,org:'AS21928 T-Mobile'}},{ipapi:{...ipapi,as:''}},
      {ipapi:{...ipapi,mobile:false}},{ipapi:{...ipapi,mobile:undefined}},
      {ipapi:{...ipapi,hosting:true}},{ipapi:{...ipapi,hosting:null}},
      {ipapi:{...ipapi,org:'AWS'}},{ipapi:{...ipapi,isp:'Google Cloud'}},
    ]) assert.equal(verify(bad).ok,false);
  }
  for (const asn of [7922,8047,11272,19108,5650,16509,14618,0,64512,65535,4294967295]) {
    const label = 'AS' + asn + ' Network';
    assert.equal(possibleMobileAsn(asn),false);
    assert.equal(judgeMobileCarrierExit({ipinfo:{...info,org:label},ipapi:{...api,as:label},google:null},
      {...opts,extraAsns:[asn]},()=>null).ok,false);
  }
});
test('mobile carrier exit can change IP only when replacement is independently verified', () => {
  assert.equal(check().ok, true);
  assert.equal(check({...info,ip:'192.0.2.2'},{...api,ip:'192.0.2.2'}).ok,true);
  assert.equal(check({...info,ip:'192.0.2.2'},api).ok,false);
  assert.equal(check({...info,region:'New York'}, {...api,region:'NY',regionName:'New York'}).ok,false);
  assert.equal(check({...info,country:'CA'}, {...api,countryCode:'CA'}).ok,false);
  assert.equal(check(info,{...api,hosting:true}).ok,false);
  assert.equal(check({...info,org:'AS7922 Comcast'}, {...api,as:'AS7922 Comcast',isp:'Comcast'}).ok,false);
  const residential = 'AS19108 Suddenlink';
  assert.deepEqual(check({...info,org:residential}, {...api,as:residential,isp:'Suddenlink',mobile:true}).reasons,
    ['MOBILE_CARRIER_UNVERIFIED']);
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

const startFix = fix.replace(/^gps_fix=/,'gps_search_fix=');
const searchMeta = ['rec_trigger=marker', 'gps_capture_start_elapsed_ms=3650000',
  'gps_search_started_elapsed_ms=3661000', 'gps_search_observed_elapsed_ms=3663000', startFix].join('\n');

test('mobile Chrome: matching keyword-start fix no longer requires refresh or footer', () => {
  const result = mobileChromeLocationProof(point, null, searchMeta, null, true);
  assert.equal(result.ok,true);
  if (result.ok) {
    assert.equal(result.proof.proofTiming,'keyword_start');
    assert.equal(result.proof.chromeRefreshConfirmed,false);
    assert.equal(result.proof.labelVerification,'search_time_gps');
  }
  assert.equal(mobileChromeLocationProof(point, 'Different city', searchMeta, null, true).ok,true);
  assert.equal(mobileChromeLocationProof(point, null, searchMeta, null, false).ok,false);
  assert.equal(mobileChromeLocationProof(point, footer.replace('From your device','From your IP address'), searchMeta, null,true).ok,false);
  assert.equal(mobileChromeLocationProof(point, null, searchMeta+'\nsurface_error=location_not_refreshed',null,true).ok,false);
  assert.equal(mobileChromeLocationProof(point, null, searchMeta+'\ndone_status=failed',null,true).ok,false);
  assert.equal(mobileChromeLocationProof(point, null, searchMeta.replace('rec_trigger=marker','rec_trigger=timeout'),null,true).ok,false);
});
test('mobile Chrome: a search Google placed from past activity is refused even with a matching GPS fix', () => {
  // Seen on a real point: the phone's fix was in Apollo, PA and Google answered for Spring Valley, NV.
  for (const line of ['89147, Spring Valley, NV  - Based on your past activity', 'Hartford, CT - Based on your places (Home)'])
    assert.deepEqual(mobileChromeLocationProof(point, line, searchMeta, null, true), {ok:false,reason:'LOCATION_SOURCE_UNVERIFIED'});
  assert.equal(mobileChromeLocationProof(point, footer, searchMeta, null, true).ok, true);
});
test('mobile Chrome: hAcc is diagnostic for a very close independent search-time fix; wrong and stale fixes still fail', () => {
  const coarse = searchMeta.replace('hAcc=15.0','hAcc=500.0');
  const result = mobileChromeLocationProof(point,null,coarse,null,true);
  assert.equal(result.ok,true);
  if(result.ok) {
    assert.equal(result.proof.deviceFix.accuracyM,500);
    assert.equal(result.proof.accuracyVerification,'coarse_reported_accuracy_coordinate_match');
  }
  assert.equal(mobileChromeLocationProof(point,null,coarse.replace('40.744582','40.730109'),null,true).ok,false);
  assert.equal(assessSearchTimeFix({lat:Infinity,lng:0},searchMeta).ok,false);
  assert.equal(assessSearchTimeFix(point,searchMeta.replace('3663000','3683000')).ok,false);
  assert.equal(assessSearchTimeFix(point,searchMeta.replace('+1h1m1s250ms','+1h0m1s250ms')).ok,false);
  const conflict = meta+'\n'+searchMeta.split('\n').filter(l=>!l.startsWith('gps_capture_start_elapsed_ms=')).join('\n').replace('40.744582','40.730109');
  assert.deepEqual(mobileChromeLocationProof(point,footer,conflict,null,true),{ok:false,reason:'LOCATION_GPS_OUTSIDE_TOLERANCE'});
});
test('mobile Chrome: verified device footer and correct keyword can corroborate completion fix without refresh', () => {
  const noRefresh = meta.replace('location_refreshed=1','location_refreshed=0');
  assert.equal(mobileChromeLocationProof(point,footer,noRefresh,null,true).ok,true);
  assert.equal(mobileChromeLocationProof(point,null,noRefresh,null,true).ok,false);
  assert.equal(mobileChromeLocationProof(point,footer,noRefresh,null,false).ok,false);
});
test('VoidMob Chrome IP location is diagnostic without weakening US carrier, ISP or hosting rules', () => {
  const mobile = (a=info,b=api,isp?: string) => judgeMobileCarrierExit({ipinfo:a,ipapi:b,google:null},{stateCode:'NJ',point,anyState:true,isp},()=>null);
  const outside = mobile({...info,region:'Texas'},{...api,region:'NY',regionName:'New York'});
  assert.equal(outside.ok,true);
  assert.equal(outside.stateMatched,false);
  assert.equal(mobile({...info,country:'CA'},api).ok,false);
  assert.equal(mobile(info,{...api,hosting:true}).ok,false);
  assert.equal(mobile(info,{...api,ip:'192.0.2.2'}).ok,false);
  assert.equal(mobile(info,api,'Verizon').ok,false);
  assert.equal(mobile({...info,org:'AS7922 Comcast'},{...api,as:'AS7922 Comcast',isp:'Comcast'}).ok,false);
  const dc = judgeMobileCarrierExit({ipinfo:info,ipapi:api,google:null},{stateCode:'DC',point:{lat:38.9072,lng:-77.0369},dcMetro:true,anyState:true},()=>null);
  assert.equal(dc.ok,true);
  assert.equal(dc.stateMatched,false);
});
test('mobile refresh recovery avoids 3-failure phone for five minutes without modifying device status', () => {
  let h: MobileRefreshHistory | null = null;
  for(let i=1;i<=3;i++) h=nextMobileRefreshHistory(h,'LOCATION_REFRESH_UNSUCCESSFUL',i,i*1000);
  assert.equal(h?.streak,3);
  assert.equal(h?.until,3000+MOBILE_REFRESH_REST_MS);
  assert.equal(nextMobileRefreshHistory(h,null,2,5000),null);
  assert.equal(nextMobileRefreshHistory(h,'CANCELLED',4,5000),null);
  assert.equal(nextMobileRefreshHistory(h,null,4,5000)?.until,0);
  const phones=[{imageId:'a',cooldownUntil:new Date(0)},{imageId:'b',cooldownUntil:new Date(0)}];
  assert.deepEqual(preferHealthyMobilePhones(phones,[JSON.stringify(h),null],4000),[phones[1]]);
  assert.deepEqual(preferHealthyMobilePhones(phones,[JSON.stringify(h),JSON.stringify(h)],4000),phones);
  assert.deepEqual(preferHealthyMobilePhones(phones,[JSON.stringify(h),null],303001),phones);
});
test('phone-specific refresh failures do not hold a scan when peers are succeeding', () => {
  let state=emptyCircuit();
  for (const [phone,why] of [['a','LOCATION_REFRESH_UNSUCCESSFUL'],['b','LOCATION_REFRESH_UNSUCCESSFUL'],['c',null],['d',null],['e','LOCATION_REFRESH_UNSUCCESSFUL']] as const)
    state=finishCircuit(state,event(phone,why),100).state;
  assert.equal(state.hold,undefined);
  for(let i=0;i<5;i++) state=finishCircuit(state,event('phone'+i,'LOCATION_REFRESH_UNSUCCESSFUL'),101+i).state;
  assert.equal(state.hold?.reason,'LOCATION_REFRESH_UNSUCCESSFUL');
});

test('detect the actual RPA surface_error refresh marker and leave other failures distinct', () => {
  assert.equal(isChromeRefreshFailure('RPA_SURFACE_ERROR surface_error: location_not_refreshed: no footer'),true);
  assert.equal(isChromeRefreshFailure('RPA_SURFACE_ERROR location_not_refreshed'),true);
  assert.equal(isChromeRefreshFailure('RPA_SURFACE_ERROR blocked: verify you are human'),false);
  assert.equal(isChromeRefreshFailure('RPA_SURFACE_ERROR surface_error: finder_not_opened'),false);
});

test('late real keyword marker may establish the independent search-time fix; timeout alone cannot', () => {
  const timeout = searchMeta.replace('rec_trigger=marker','rec_trigger=timeout');
  const late = timeout + '\n' + 'gps_search_marker_late=1';
  assert.equal(assessSearchTimeFix(point, timeout).ok,false);
  assert.equal(assessSearchTimeFix(point, late).ok,true);
  assert.equal(mobileChromeLocationProof(point,null,late,null,true).ok,true);
  assert.equal(mobileChromeLocationProof(point,null,late,null,false).ok,false);
  assert.equal(mobileChromeLocationProof(point,'Somewhere - From your IP address',late,null,true).ok,false);
  assert.equal(mobileChromeLocationProof(point,null,late+'\nsurface_error=finder_not_opened',null,true).ok,false);
});
test('VoidMob Chrome refresh-only circuit no longer blocks all points; unrelated circuits stay intact', () => {
  const refresh = 'LOCATION_REFRESH_UNSUCCESSFUL';
  let state=emptyCircuit();
  for(let i=0;i<5;i++) state=finishCircuit(state,event('phone'+i,refresh),100+i,true).state;
  assert.equal(state.hold,undefined);
  for(let i=0;i<5;i++) state=finishCircuit(state,event('phone'+i,refresh,110+i),110+i).state;
  assert.equal(state.hold?.reason,refresh);
  assert.equal(circuitBlocked(state,120),true);
  assert.equal(circuitBlocked(state,120,true),false);
  const released=claimCircuit(state,'retry',120,true);
  assert.equal(released.allowed,true);
  assert.equal(released.probe,false);
  assert.equal(released.state.hold,undefined);
  let ip=emptyCircuit();
  for(let i=0;i<5;i++) ip=finishCircuit(ip,event('phone'+i,'LOCATION_FROM_IP'),200+i,true).state;
  assert.equal(circuitBlocked(ip,210,true),true);
  assert.equal(claimCircuit(ip,'retry',210,true).allowed,false);
});
test('a failed refresh probe cannot reopen an obsolete VoidMob refresh-only hold', () => {
  const refresh='LOCATION_REFRESH_UNSUCCESSFUL';
  let state=emptyCircuit();
  for(let i=0;i<5;i++) state=finishCircuit(state,event('phone'+i,refresh),100+i).state;
  const ready=104+CIRCUIT_COOLDOWN_MS;
  const probe=claimCircuit(state,'probe',ready);
  assert.equal(probe.probe,true);
  const result=finishCircuit(probe.state,event('phone',refresh,ready,'probe'),ready+1,true);
  assert.equal(result.state.hold,undefined);
});

test('mobile Chrome never repeats an unverified skipped footer fallback', () => {
  const misses=[{footer:false,skipped:false},{footer:false,skipped:false}];
  assert.equal(verifiedMobileFooterHunt(misses).skip,false);
  assert.equal(verifiedMobileFooterHunt([...misses,{footer:false,skipped:true}]).skip,false);
  assert.equal(verifiedMobileFooterHunt([...misses,{footer:false,skipped:true,verifiedFallback:true}]).skip,true);
  assert.equal(verifiedMobileFooterHunt([...misses,{footer:false,skipped:true,verifiedFallback:true},{footer:false,skipped:true,verifiedFallback:false}]).skip,false);
});

test('split Google location footer corroborates precise GPS even when refresh flag and start marker are absent', () => {
  const node=(cls: string,text: string,desc='')=>'<node class="android.widget.'+cls+'" text="'+text+'" content-desc="'+desc+'" />';
  const split=(source: string, footerControl=true) => '<hierarchy>'+
    node('WebView','electrician near me - Google Search')+node('TextView','10011, New York, NY')+
    node('TextView',source)+node('TextView',' - ')+(footerControl?node('View','','Learn more about this location'):'')+'</hierarchy>';
  const captured = searchLocationLine(null,split('From your device'));
  assert.equal(captured,footer);
  assert.equal(mobileChromeLocationProof(point,captured,meta.replace('location_refreshed=1','location_refreshed=0'),null,true).ok,true);
  const ip=searchLocationLine(null,split('From your IP address'));
  assert.equal(ip,'10011, New York, NY - From your IP address');
  const rejected=mobileChromeLocationProof(point,ip,searchMeta,null,true);
  assert.equal(rejected.ok,false);
  if(!rejected.ok) assert.equal(rejected.reason,'LOCATION_FROM_IP');
  assert.equal(searchLocationLine(null,split('From your device',false)),null);
});

const keyword = 'emergency plumber';
function locationPage(place: string, source = 'From your device', control = true, query = keyword) {
  return '<hierarchy><node class="android.webkit.WebView" text="' + query + ' - Google Search">' +
    '<node class="android.widget.TextView" text="' + place + '"/>' +
    '<node class="android.widget.TextView" text="' + source + '"/>' +
    (control ? '<node class="android.view.View" content-desc="Learn more about this location"/>' : '') +
    '</node></hierarchy>';
}

// A late v3.46 keyword marker, 159-second-old search fix and a fresh completion fix.
// The optional Chrome refresh flag is absent. No customer evidence in this fixture.
const lateSearch = [
  'rec_trigger=timeout', 'gps_search_marker_late=1',
  'gps_capture_start_elapsed_ms=3400000', 'gps_search_started_elapsed_ms=3600000',
  'gps_search_observed_elapsed_ms=3601000', startFix.replace('+1h1m1s250ms', '+57m22s'),
  'gps_observed_elapsed_ms=3709000', fix, 'done_status=done',
].join('\n');

test('mobile Chrome joins a split footer even when the web parser returned a nonempty source fragment', () => {
  assert.deepEqual(assessSearchTimeFix(point, lateSearch), {ok:false, reason:'LOCATION_GPS_STALE'});
  for (const place of ['Lakeland, Florida', '33805, Florida', '33805, Lakeland, FL',
      'North Lake Wire, Lakeland, FL', 'Washington, District of Columbia', 'New York, NY 10011']) {
    const xml = locationPage(place);
    const parsed = parseWebResults(xml, [], [], 'Example');
    assert.equal(parsed.locationSource, 'From your device');
    const query = searchedQuery(xml);
    const line = mobileChromeLocationLine(parsed.locationSource, [xml, xml], keyword);
    assert.equal(line, place + ' - From your device');
    const result = mobileChromeLocationProof(point, line, lateSearch, null, query !== null && sameQuery(query, keyword));
    assert.ok(result.ok);
    assert.equal(result.proof.proofTiming, 'completion');
    assert.equal(result.proof.chromeRefreshConfirmed, false);
    assert.equal(result.proof.labelVerification, 'device_source_only');
  }
});

test('mobile Chrome rejects fragments, invalid regions, wrong searches and cross-snapshot joins', () => {
  const bare = 'From your device';
  const valid = locationPage('Lakeland, Florida');
  for (const pages of [
    [locationPage('Lakeland, Florida', bare, false)], [locationPage('Random, ZZ')],
    [locationPage('Lakeland, Florida', bare, true, 'warm up')],
    [valid.split('From your device')[0], valid.slice(valid.indexOf('<node class="android.widget.TextView" text="From'))],
    [valid.replace('android.widget.TextView','android.widget.Button')],
  ]) {
    const line = mobileChromeLocationLine(bare, pages, keyword);
    assert.equal(mobileChromeLocationProof(point,line,lateSearch,null,true).ok,false);
  }
  const line = mobileChromeLocationLine(bare, [null, valid], keyword);
  assert.equal(mobileChromeLocationProof(point,line,lateSearch,null,false).ok,false);
  for (const invalid of [lateSearch.replace('3709000','3909000'), lateSearch.replace('hAcc=15.0 et=+1h','hAcc=500.0 et=+1h'),
      lateSearch.replaceAll('40.744582','40.730109'), lateSearch + '\nblocked=1', lateSearch + '\nsurface_error=no_search']) {
    assert.equal(mobileChromeLocationProof(point,line,invalid,null,true).ok,false);
  }
});

test('mobile Chrome never hides IP evidence behind a complete device footer', () => {
  const device = locationPage('Lakeland, Florida');
  const ip = locationPage('Unknown', 'From your IP address');
  const combined = '<node class="android.widget.TextView" text="Tampa, FL - From your IP address"/>';
  for (const pages of [[device, ip], [ip, device], [device, combined], [device + combined]]) {
    const line = mobileChromeLocationLine(footer, pages, keyword);
    assert.deepEqual(mobileChromeLocationProof(point,line,searchMeta,null,true), {ok:false,reason:'LOCATION_FROM_IP'});
  }
  assert.equal(mobileChromeLocationLine('From your IP address', [device], keyword), 'From your IP address');
});
