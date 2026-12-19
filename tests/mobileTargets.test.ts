import test from 'node:test';
import assert from 'node:assert/strict';
import { flexUser, nearestAdvertised, planMarket, mobileAttempts, mobileRejections, mobileTargets, targetStates, withCarrierFallback, planChromeMarket, carrierFallbackMode, type MobileArea } from '../packages/core/mobileTargets';
import { closestMobileHubs, voidmobCarrierUser, voidmobZipUser } from '../packages/core/voidmob';
import { judgeMobileCarrierExit } from '../packages/core/proxyGate';
import { geoReader } from '../apps/worker/src/voidmobGeo';
import { hubCooldownKey, skipUnavailableHubs } from '../packages/core/mobileTargets';

const lakeland = { lat: 28.04, lng: -81.95, stateCode: 'FL', city: 'Lakeland', zip: '33801' };
const winter = { ...lakeland, lng: -81.72, city: 'Winter Haven', zip: '33880' };
const plant = { ...lakeland, lng: -82.12, city: 'Plant City', zip: '33564' };
const grid = [plant, winter, lakeland, { ...winter, zip: '33881' }];
const fl: MobileArea = { state: 'FL', sdId: 42, nodes: 20, cities: [
  { name: 'Tampa', count: 15 }, { name: 'Plant City', count: 2 },
  { name: 'Winter Haven', count: 3 }, { name: 'Lakeland', count: 0 },
] };

test('the verified customer switch applies to US markets and never expands a prior scan grant', () => {
  for (const ttl of [-2,-1,0,21601]) assert.equal(carrierFallbackMode('FL',ttl,null),'off');
  assert.equal(carrierFallbackMode('NV',21600,null),'scan');
  assert.equal(carrierFallbackMode('FL',1,'enabled'),'scan');
  assert.equal(carrierFallbackMode('FL',-2,'enabled'),'customer');
  assert.equal(carrierFallbackMode('DC',-2,'enabled'),'customer');
  for (const state of ['','ON','GB','constructor']) assert.equal(carrierFallbackMode(state,-2,'enabled'),'off');
  for (const value of ['','0','false','enabled-other']) assert.equal(carrierFallbackMode('FL',-2,value),'off');
});

test('customer plans try the closest hub once, then the advertised subdivision, then live US carriers', async () => {
  const offline = async (): Promise<never> => { throw new Error('unexpected lookup'); };
  const local = await planChromeMarket(lakeland,offline,Object.assign(offline,{advertised:offline}),false);
  const available = [17133,15212,398378,17133,19108];
  const jobs = mobileAttempts(withCarrierFallback(local,'FL',available,'customer',42),2);
  assert.deepEqual(jobs.slice(2).map(x=>x.rung === 'MOBILE_CARRIER_FALLBACK' && x.requiredAsn),[17133,15212,398378]);
  assert.deepEqual(jobs.map(t=>t.place),['Tampa, FL','FL','US AS17133','US AS15212','US AS398378']);
  assert.equal(flexUser(jobs[0],'base','abc123',30),'base_c_US_city_Tampa_s_abc123_ttl_30m');
  assert.equal(flexUser(jobs[1],'base','abc123',30),'base_c_US_sd_42_s_abc123_ttl_30m');
  assert.equal(flexUser(jobs[2],'base','abc123',30),'base_c_US_asn_17133_s_abc123_ttl_30m');
  assert.deepEqual(jobs.map(t=>!!t.proximity),[true,true,false,false,false]);
  assert.deepEqual(withCarrierFallback(local,'FL',available,'scan').slice(0,4),local);
  assert.equal(withCarrierFallback(local,'FL',available,'off'),local);
  for(const missing of [null,[],[19108,11272]]) {
    const onlyLocal = withCarrierFallback(local,'FL',missing,'customer',42);
    assert.deepEqual(mobileAttempts(onlyLocal,3).map(t=>t.place), ['Tampa, FL','FL']);
  }
  for(const missing of [null,0,NaN,-1,0.5]) {
    assert.deepEqual(withCarrierFallback(local,'FL',[21928],'customer',missing).map(t=>t.place),['Tampa, FL','US AS21928']);
  }
  assert.deepEqual(withCarrierFallback([],'FL',[21928],'customer',42).map(t=>t.place),['FL','US AS21928']);
  assert.equal(local[0].proximity,undefined);
  assert.equal(local.length,4);
});

test('a capped plan reserves both geographic attempts and skips cooled tiers independently', async () => {
  const offline = async (): Promise<never> => { throw new Error('unexpected lookup'); };
  const local = await planChromeMarket(lakeland,offline,Object.assign(offline,{advertised:offline}),false);
  const live = [21928,6167,7018,17133,398378,20057,15212];
  const plan = withCarrierFallback(local,'FL',live,'customer',42);
  const jobs = mobileAttempts(plan,1);
  assert.deepEqual(jobs.map(t=>t.place),['Tampa, FL','FL','US AS21928','US AS6167','US AS7018']);
  const noCity = await skipUnavailableHubs(plan,async()=>['unavailable','ready']);
  assert.deepEqual(mobileAttempts(noCity,1).map(t=>t.place),['FL','US AS21928','US AS6167','US AS7018','US AS17133']);
  const noState = await skipUnavailableHubs(plan,async()=>['ready','unavailable']);
  assert.deepEqual(mobileAttempts(noState,1).map(t=>t.place),['Tampa, FL','US AS21928','US AS6167','US AS7018','US AS17133']);
  assert.notEqual(hubCooldownKey(plan[0]),hubCooldownKey(plan[1]));
  assert.ok(hubCooldownKey(plan[1]));
  assert.deepEqual(mobileAttempts(plan,2),plan);
  const cooled = await skipUnavailableHubs(plan,async keys=>keys.map(()=>'unavailable'));
  const carriersOnly = withCarrierFallback([],'FL',live,'customer');
  assert.deepEqual(cooled,carriersOnly);
  assert.deepEqual(mobileAttempts(cooled,1),carriersOnly.slice(0,5));
  assert.deepEqual(mobileAttempts(cooled,2),carriersOnly);
  const scanJobs = mobileAttempts(withCarrierFallback(local,'FL',live,'scan'),1);
  assert.deepEqual(scanJobs.map(t=>t.place), [local[0].place,...carriersOnly.slice(0,4).map(t=>t.place)]);
  assert.equal(scanJobs.some(t=>t.rung==='MOBILE_CARRIER_FALLBACK' && t.customerOnly),false);
});

test('a cooling hub is removed from either end of a plan only when there are live carriers', async () => {
  const offline = async (): Promise<never> => { throw new Error('unexpected lookup'); };
  const local = await planChromeMarket(lakeland,offline,Object.assign(offline,{advertised:offline}),false);
  const plan = withCarrierFallback(local,'FL',[17133,398378],'customer');
  const blocked = hubCooldownKey(plan[0]);
  assert.ok(blocked);
  assert.equal(hubCooldownKey(plan[1]),null);
  assert.equal(hubCooldownKey({rung:'MOBILE_ZIP',place:'Tampa, FL'}),null);
  assert.notEqual(hubCooldownKey(local[1]),blocked);
  const read = async (keys:string[]) => keys.map(k=>k===blocked?'unavailable':null);
  const shortcut = await skipUnavailableHubs(plan,read);
  assert.deepEqual(shortcut,plan.slice(1));
  assert.deepEqual(mobileAttempts(shortcut,2).map(t=>t.place),['US AS17133','US AS398378']);
  assert.equal(await skipUnavailableHubs(local,offline),local);
  assert.equal(await skipUnavailableHubs(plan,offline),plan);
  assert.deepEqual(await skipUnavailableHubs(plan,async()=>[null]),plan);
  assert.deepEqual(await skipUnavailableHubs(plan,async()=>['unknown']),plan);
  const multi=withCarrierFallback(local,'FL',[17133],'scan');
  assert.deepEqual((await skipUnavailableHubs(multi,read)).map(t=>t.place),multi.slice(1).map(t=>t.place));
});

test('Chrome tries the nearest in-state Flex city independently of the cached catalog', async () => {
  const offline = async (): Promise<never> => { throw new Error('hub selection must stay local'); };
  const inventory = Object.assign(offline, { advertised:offline, mobileAsns:async () => [] });
  const original = JSON.stringify(lakeland);
  const plan = await planChromeMarket(lakeland, offline, inventory, false);
  assert.deepEqual(plan.map(t => t.place), ['Tampa, FL','Orlando, FL','Jacksonville, FL','Miami, FL']);
  assert.equal(plan[0].rung,'MOBILE_HUB');
  assert.equal(flexUser(plan[0],'base','abc123',30),'base_c_US_city_Tampa_s_abc123_ttl_30m');
  assert.equal(flexUser(plan[1],'base','abc124',30),'base_c_US_city_Orlando_s_abc124_ttl_30m');
  assert.equal(JSON.stringify(lakeland),original);
  assert.equal(withCarrierFallback(plan,'FL',[]),plan);
  const fallback = mobileAttempts(withCarrierFallback(plan,'FL',[21928]),2);
  assert.equal(fallback.at(-1)?.rung,'MOBILE_CARRIER_FALLBACK');
});

test('the pin determines the hub, neighboring states are bounded and repeated city names are skipped', async () => {
  const offline = async (): Promise<never> => { throw new Error('unexpected network or grid read'); };
  const inventory = Object.assign(offline, {advertised:offline});
  for (const [stateCode,lat,lng,first] of [
    ['NV',36.16,-115.14,'Las Vegas, NV'], ['NV',39.53,-119.81,'Reno, NV'],
    ['MO',38.79,-90.5,'St. Louis, MO'], ['KS',39.08,-94.63,'Kansas City, KS'],
  ] as const) {
    const plan = await planChromeMarket({...lakeland,stateCode,lat,lng},offline,inventory,true);
    assert.equal(plan[0].place,first);
    const neighbors = plan.filter(t => t.state !== stateCode);
    assert.ok(neighbors.length <= 2 && neighbors.every(t => t.targetDistanceKm! <= 400));
    assert.deepEqual(plan.slice(plan.length-neighbors.length),neighbors);
    assert.equal(new Set(plan.map(t=>flexUser(t,'base','abc123',30))).size,plan.length);
    assert.ok(mobileAttempts(plan,2).length <= 10);
  }
});

test('multi-city grids use actual points and skip empty cities, with a fresh session per try', () => {
  const before = JSON.stringify(grid);
  const plan = mobileTargets(lakeland, grid, [fl]);
  assert.deepEqual(plan.map(t => t.place), ['Plant City, FL', 'Winter Haven, FL', 'Tampa, FL', 'FL']);
  const next = mobileTargets(winter, grid, [fl]);
  assert.equal(next[0].place, 'Winter Haven, FL');
  assert.equal(flexUser(next[0], 'base', 'abc123', 30), 'base_c_US_city_Winter-Haven_s_abc123_ttl_30m');
  assert.equal(flexUser(plan.at(-1)!, 'base', 'def456', 30), 'base_c_US_sd_42_s_def456_ttl_30m');
  assert.deepEqual(mobileAttempts(plan, 2).map(t => t.place), [...plan, ...plan].map(t => t.place));
  assert.equal(JSON.stringify(grid), before);
});

test('ZIP is bounded to one attempt, preserves leading zeros, and cannot inject Flex parameters', () => {
  const pin = { lat: 40.74, lng: -74.03, stateCode: 'NJ', city: 'Hoboken', zip: '07030' };
  const area = { state: 'NJ', sdId: null, nodes: 7, cities: [
    { name: 'Jersey City', count: 7 }, { name: 'Hoboken_s_attack', count: 99 },
  ] };
  const plan = mobileTargets(pin, [pin], [area], []);
  const tries = mobileAttempts(plan, 2);
  assert.deepEqual(tries.map(t => t.place), ['Jersey City, NJ', '07030', 'Jersey City, NJ']);
  assert.equal(flexUser(tries[1], 'base', 'abc123', 30), 'base_c_US_zip_07030_s_abc123_ttl_30m');
  assert.throws(() => voidmobZipUser('base','07030_asn_1','abc123'));
  assert.throws(() => voidmobZipUser('base','07030','abc_s_123'));
  assert.deepEqual(mobileTargets(pin, [pin], [{...area, nodes: 0}], []), []);
});

test('border grid includes neighboring state, excludes distant grid members and deduplicates city aliases', () => {
  const ks = { lat: 39.08, lng: -94.63, stateCode: 'KS', city: 'Kansas City', zip: '66101' };
  const mo = { ...ks, lng: -94.57, stateCode: 'MO', zip: '64105' };
  assert.deepEqual(targetStates(ks, [ks, mo, lakeland], []), ['KS','MO']);
  const areas = ['KS','MO'].map(state => ({ state, sdId: null, nodes: 2, cities: [{ name: 'Kansas City', count: 2 }] }));
  const plan = mobileTargets(ks, [mo, ks], areas, []);
  assert.deepEqual(plan.map(t => t.place), ['Kansas City, KS']);
});

test('offline hubs remain available for unknown inventory, and region fallback survives failed city lookup', () => {
  const offline = closestMobileHubs(lakeland);
  const plan = mobileTargets(lakeland, grid, []);
  assert.deepEqual(plan.map(t => t.place), ['Lakeland, FL', '33801', 'Plant City, FL', 'Tampa, FL', 'Orlando, FL']);
  assert.equal(mobileAttempts(plan, 2).filter(t => t.rung === 'MOBILE_GRID_FALLBACK').length, 2);
  assert.ok(offline.every(h => h.inState));
  assert.equal(mobileTargets(lakeland, grid, [{ ...fl, cities: null }]).at(-1)?.place, 'FL');
  assert.deepEqual(mobileTargets(lakeland, grid, [{ ...fl, nodes: 0 }], offline.filter(h => h.inState)), []);
});

test('concurrent phones share country and region reads, with nullable subdivision and key isolation', async () => {
  const urls: string[] = [];
  const read = geoReader(async (url, options) => {
    const address = String(url);
    urls.push(address);
    assert.ok(options?.headers);
    return Response.json({ success: true, data: address.includes('&region=') ?
      { cities: [{name: 'New York City', available_nodes: 8}] } :
      { regions: [{name: 'New York', available_nodes: 8, sd_id: null}] } });
  });
  const replies = await Promise.all(Array.from({length: 15}, () => read(['NY'], 'first')));
  assert.equal(urls.length, 2);
  assert.equal(urls[1], 'https://dashboard.voidmob.com/api/v1/geo?country=us&region=New+York');
  assert.equal(replies[0][0].sdId, null);
  assert.equal(replies[0][0].cities?.[0].count, 8);
  await read(['NY'], 'second');
  assert.equal(urls.length, 4);
});

test('bad provider responses are unknown, rate limits back off, and zero supply is explicit', async () => {
  let calls = 0;
  const read = geoReader(async () => {
    calls++;
    return Response.json({}, {status:429, headers:{'Retry-After':'60'}});
  });
  assert.deepEqual(await read(['FL'], 'key'), []);
  assert.deepEqual(await read(['NY'], 'key'), []);
  assert.equal(calls, 1);
  const bad = geoReader(async () => Response.json({success:false,data:{regions:[]}}));
  assert.deepEqual(await bad(['FL'], 'key'), []);
  const empty = geoReader(async () => Response.json({ data: { regions: [{name:'Florida', sd_id:'42', available_nodes:0}] } }));
  assert.deepEqual(await empty(['FL'], 'key'), [{state:'FL',nodes:0,sdId:42,cities:[]}]);
});

test('final rejection fits worker log lines without credentials or session IDs', () => {
  const attempts = [...Array(8).fill('MOBILE_HUB:private:UPDATE_FAILED'), 'MOBILE_STATE_FALLBACK:private:EXIT_NOT_STICKY+ISP_MISMATCH'];
  assert.equal(mobileRejections(attempts), 'EXIT_NOT_STICKY=1,ISP_MISMATCH=1,UPDATE_FAILED=8');
});

test('an available target must still pass independent mobile network verification', () => {
  const opts = {stateCode: 'FL', point: lakeland, anyState: true};
  const ipinfo = {ip:'192.0.2.1', country:'US', region:'Florida', city:'Tampa', org:'AS21928 T-Mobile USA'};
  const check = (overrides: Partial<typeof ipinfo>) => judgeMobileCarrierExit(
    {ipinfo:{...ipinfo, ...overrides}, ipapi:null, google:null}, opts, () => null);
  assert.equal(check({}).ok, true);
  assert.equal(check({country:'CA'}).ok, false);
  assert.equal(check({org:'AS7922 Comcast'}).ok, false);
  assert.equal(check({org:'AS16509 Amazon'}).ok, false);
});

test('a provider outage in the state cannot resurrect distant, unqueried cities', () => {
  const boise = { lat: 43.615, lng: -116.20, city: 'Boise', zip: '83702', stateCode: 'ID' };
  assert.deepEqual(mobileTargets(boise, [], [{state:'ID', sdId:70, nodes:0, cities:[]}]), []);
});

test('New York City retains the provider spelling and matches New York on a border grid', () => {
  const ny = { lat: 40.74, lng: -74.0, city: 'New York', zip: '10001', stateCode: 'NY' };
  const area = { state:'NY', nodes:3, sdId:null, cities:[{name:'New York City',count:3}] };
  const target = mobileTargets(ny, [], [area])[0];
  assert.equal(target.rung, 'MOBILE_GRID_CITY');
  assert.match(flexUser(target, 'base', 'abc123', 30), /_city_New-York-City_s_/);
});

test('ZIP cannot displace state fallback or grow the attempt budget', () => {
  const cities = ['Tampa','Orlando','Plant City','Winter Haven'].map(name => ({name, count:5}));
  const plan = mobileTargets(lakeland, [], [{ ...fl, cities }]);
  assert.equal(mobileAttempts(plan, 1).length, 5);
  assert.equal(mobileAttempts(plan, 1).at(-1)?.rung, 'MOBILE_STATE_FALLBACK');
  assert.ok(mobileAttempts(plan, 2).length <= 10);
});

test('numeric strings, unknown totals and missing subdivision IDs still permit city targeting', async () => {
  const read = geoReader(async url => Response.json({success:true, data: String(url).includes('&region=') ?
    { cities: [{name:'Lakeland',available_nodes:'6'}, {name:'Tampa',available_nodes:'0'}, {name:'Unknown',available_nodes:null}] } :
    { regions: [{name:'Florida',sd_id:null}] }}));
  const areas = await read(['FL'],'key');
  assert.deepEqual(areas, [{state:'FL',nodes:6,sdId:null,cities:[{name:'Lakeland',count:6},{name:'Tampa',count:0}]}]);
  assert.deepEqual(mobileTargets(lakeland,grid,areas).map(t=>t.place), ['Lakeland, FL']);
});

test('a missing state in the directory uses an explicit city query without inventing a region ID', async () => {
  const read = geoReader(async url => Response.json({data: String(url).includes('&region=Florida') ?
    [{city:'Winter Haven',available_nodes:'2'}] : { regions: [{name:'Nevada',sd_id:'10',available_nodes:5}] }}));
  assert.deepEqual(await read(['FL'],'key'), [{state:'FL',nodes:2,sdId:null,cities:[{name:'Winter Haven',count:2}]}]);
});

test('empty lower-case directory uses the matching subdivision and city query from the same catalog', async () => {
  const urls: string[] = [];
  const read = geoReader(async input => {
    const url = new URL(String(input));
    urls.push(url.search);
    const data = !url.search ? {countries:[{code:'us', available_nodes:300}]} :
      url.searchParams.get('country') === 'us' ? {regions:[]} :
      url.searchParams.has('region') ? {cities:[{name:'Lakeland',available_nodes:5}]} :
        {regions:[{name:'Florida',sd_id:99,available_nodes:16}]};
    return Response.json({success:true,data});
  });
  const result = await Promise.all(Array.from({length:15}, () => read(['FL'],'test')));
  assert.deepEqual(urls, ['?country=us','','?country=US','?country=US&region=Florida']);
  assert.equal(result[0][0].sdId, 99);
  assert.equal(result[0][0].cities?.[0].name, 'Lakeland');
});

test('zero US supply after a missing state prevents city guesses', async () => {
  const read = geoReader(async input => Response.json({data:new URL(String(input)).search ?
    {regions:[]} : {countries:[{code:'US',available_nodes:0}]}}));
  const areas = await read(['FL'],'test');
  assert.deepEqual(mobileTargets(lakeland, grid, areas, []), []);
});

test('a missing state and empty city feed select the closest live US market with distance', async () => {
  const urls: string[] = [];
  const read = geoReader(async input => {
    const url = new URL(String(input));
    urls.push(url.search);
    const state = url.searchParams.get('region');
    const data = !url.search ? {countries:[{code:'us',available_nodes:60}]} :
      !state ? {regions:[{name:'New York',available_nodes:55},{name:'Georgia',available_nodes:5},{name:'Alabama',available_nodes:0}]} :
      state === 'Georgia' ? {cities:[{name:'Atlanta',available_nodes:5},{name:'Valdosta',available_nodes:0}]} :
      state === 'New York' ? {cities:[{name:'New York City',available_nodes:55}]} : {cities:[]};
    return Response.json({success:true,data});
  });
  const inventory = Object.assign((states: string[]) => read(states,'test'), {advertised: () => read.advertised('test')});
  const plans = await Promise.all(Array.from({length:15}, () => planMarket(lakeland, grid, inventory)));
  assert.deepEqual(await inventory(['FL']), [{state:'FL',sdId:null,nodes:0,cities:[]}]);
  assert.equal(urls.length, 7);
  assert.ok(!urls.some(u => /Alabama/.test(u)));
  assert.equal(new Set(urls).size, urls.length);
  for (const plan of plans) {
    assert.deepEqual(plan.map(t => t.place), ['Atlanta, GA','New York City, NY']);
    assert.equal(plan[0].rung, 'MOBILE_NEAREST_US_CITY');
    assert.ok(plan[0].targetDistanceKm! > 600 && plan[0].targetDistanceKm! < 700);
    assert.equal(flexUser(plan[0], 'mobile', 'abc123', 30), 'mobile_c_US_city_Atlanta_s_abc123_ttl_30m');
  }
});

test('a local candidate prevents US expansion, a dead US pool has no route, and an API outage retains local fallback', async () => {
  const inventory = (areas: MobileArea[]) => Object.assign(async () => areas,
    {advertised: async (): Promise<MobileArea[]> => { throw new Error('unnecessary expansion'); }});
  assert.equal((await planMarket(lakeland, grid, inventory([fl])))[0].place,'Plant City, FL');
  assert.equal((await planMarket(lakeland, grid, inventory([])))[0].rung,'MOBILE_GRID_FALLBACK');
  const zero = Object.assign(async () => [{...fl,nodes:0,cities:[]}], {advertised: async () => []});
  assert.deepEqual(await planMarket(lakeland, grid, zero), []);
});

test('the closest live market changes with each pin and ignores unmapped or unsafe cities', () => {
  const markets = [
    {state:'NY',sdId:1,nodes:100,cities:[{name:'New York City',count:100}]},
    {state:'GA',sdId:2,nodes:7,cities:[{name:'Atlanta',count:4},{name:'Unknown City',count:1},{name:'City_s_XYZ',count:2}]},
    {...fl,nodes:0},
  ];
  const nj = {lat:40.735,lng:-74.03,city:'Hoboken',stateCode:'NJ',zip:'07030'};
  assert.deepEqual(nearestAdvertised(lakeland,markets).map(t=>t.place), ['Atlanta, GA','New York City, NY']);
  const first = nearestAdvertised(nj,markets)[0];
  assert.equal(first.place,'New York City, NY');
  assert.ok(first.targetDistanceKm! < 5);
});

test('live city names alone cannot establish mobile service; unknown results still require phone checks', async () => {
  const requests: string[] = [];
  const read = geoReader(async input => {
    const url = new URL(String(input));
    requests.push(url.pathname + url.search);
    const city = url.searchParams.get('city');
    const data = url.pathname.endsWith('/carriers') ? {carriers:[
      {name:'Cable',asn:7922,available_nodes:10},{name:'Wireless',asn:'6167',available_nodes:2},
      {name:'Mixed',asn:7018,available_nodes:1},
    ]} : {isps:[{name:city === 'Gulfport' ? 'Cable' : city === 'Jackson' ? 'Wireless' :
      city === 'Orlando' ? 'Mixed' : 'Unknown',available_nodes:1}]};
    return Response.json({data});
  });
  const mobileAsns = (state?:string, city?:string) => read.mobileAsns(state,city,'key');
  const both = {state:'MS',nodes:12,sdId:22,cities:[{name:'Gulfport',count:10},{name:'Jackson',count:2}]};
  const inventory = Object.assign(async () => [{...fl,nodes:0,cities:[]}], {advertised:async () => [both],mobileAsns});
  const plans = await Promise.all(Array.from({length:15}, () => planMarket(lakeland,grid,inventory)));
  assert.equal(requests.length,3);
  assert.ok(requests.includes('/api/v1/geo/carriers?country=us'));
  assert.ok(requests.includes('/api/v1/geo?country=us&region=Mississippi&city=Gulfport'));
  for (const plan of plans) assert.deepEqual(plan.map(t=>t.place),['Jackson, MS']);
  assert.deepEqual(await mobileAsns('FL','Orlando'),[7018]);
  assert.deepEqual(await mobileAsns('FL','Tampa'),[6167,7018]);
  assert.equal(flexUser(plans[0][0], 'base', 'abc123', 30),'base_c_US_city_Jackson_asn_6167_s_abc123_ttl_30m');
});

test('carrier lookup failure preserves the existing route, with phone verification still required',async () => {
  const read = geoReader(async () => Response.json({}, {status:503}));
  assert.equal(await read.mobileAsns('NY','New York','test'),null);
});

test('a complete US catalog without live mobile candidates blocks every fallback before city reads', async () => {
  const requests: string[] = [];
  const read = geoReader(async input => {
    const url = new URL(String(input));
    requests.push(url.pathname + url.search);
    return Response.json({data: url.pathname.endsWith('/carriers') ? {carriers: [
      {name:'Residential',asn:19108,available_nodes:45},
      {name:'Wireless',asn:'6167',available_nodes:'0'},
    ]} : {isps:[{name:'Different display name',available_nodes:1}]}});
  });
  const plans = await Promise.all([[fl], [], [{...fl,cities:null}], [{...fl,nodes:0,cities:[]}]].map(areas =>
    planMarket(lakeland, grid, Object.assign(async () => areas, {
      advertised: async () => [fl],
      mobileAsns: (state?:string, city?:string) => read.mobileAsns(state,city,'key'),
    }))));
  assert.deepEqual(plans, [[],[],[],[]]);
  assert.deepEqual(requests, ['/api/v1/geo/carriers?country=us']);
});

test('eligible, empty, incomplete and failed catalogs preserve the independent phone check', async () => {
  const cable = {name:'Cable',asn:7922,available_nodes:10};
  for (const carriers of [[], [cable,{name:'Mixed',asn:7018,available_nodes:1}], [cable,{name:'Unknown',available_nodes:2}],
    [cable,{name:'Wireless',asn:6167}], [cable,{}], null]) {
    const read = geoReader(async () => carriers ? Response.json({data:{carriers}}) : Response.json({}, {status:503}));
    const inventory = Object.assign(async () => [fl], {
      advertised: async () => [], mobileAsns: () => read.mobileAsns(undefined,undefined,'key'),
    });
    assert.equal((await planMarket(lakeland, grid, inventory))[0].place, 'Plant City, FL');
  }
});

test('a carrier with zero nodes cannot qualify a city even when another carrier is live elsewhere', async () => {
  const read = geoReader(async input => Response.json({data: String(input).includes('/carriers') ? {carriers:[
    {name:'Offline',asn:6167,available_nodes:0}, {name:'Live',asn:21928,available_nodes:3},
  ]} : {isps:[{name:'Offline',available_nodes:1}]}}));
  assert.deepEqual(await read.mobileAsns('FL','Tampa','key'),[]);
});

test('sticky attempts use distinct live carrier choices without changing the location or attempt budget', async () => {
  const read = geoReader(async input => Response.json({data: String(input).includes('/carriers') ? {carriers:[
    {name:'ISP',asn:19108,available_nodes:9},{name:'ISP',asn:21928,available_nodes:3},
    {name:'ISP',asn:21928,available_nodes:2},{name:'ISP',asn:6167,available_nodes:1},
  ]} : {isps:[{name:'ISP',available_nodes:4}]}}));
  const inventory = Object.assign(async () => [fl], {
    advertised: async () => [], mobileAsns: (state?:string, city?:string) => read.mobileAsns(state,city,'key'),
  });
  const plan = await planMarket(lakeland,grid,inventory);
  const attempts = mobileAttempts(plan,2);
  assert.equal(attempts.length,8);
  assert.equal(flexUser(attempts[0],'base','abc123',30),'base_c_US_city_Plant-City_asn_21928_s_abc123_ttl_30m');
  assert.equal(flexUser(attempts[4],'base','def456',30),'base_c_US_city_Plant-City_asn_6167_s_def456_ttl_30m');
  assert.equal(flexUser(attempts[7],'base','ghi789',30),'base_c_US_sd_42_asn_6167_s_ghi789_ttl_30m');
  assert.throws(() => voidmobZipUser('base','07030','abc123',30,19108), /PROXY_ASN_INVALID/);
});

test('an approved US fallback is last, bounded and always targets a specific live candidate', () => {
  const normal = mobileTargets(lakeland, grid, [fl]);
  for (const missing of [null, [], [19108,8047]]) {
    assert.equal(withCarrierFallback(normal,'FL',missing), normal);
  }
  const plan = withCarrierFallback(normal,'FL',[19108,21928]);
  const attempts = mobileAttempts(plan,2);
  assert.deepEqual(attempts.slice(0,-1), normal);
  assert.equal(attempts.length,5);
  const last = attempts.at(-1)!;
  assert.equal(last.rung,'MOBILE_CARRIER_FALLBACK');
  assert.equal(last.place,'US AS21928');
  assert.equal(last.targetDistanceKm,undefined);
  assert.equal(flexUser(last,'base','abc123',30),'base_c_US_asn_21928_s_abc123_ttl_30m');
  assert.throws(() => voidmobCarrierUser('base',19108,'abc123'),/PROXY_ASN_INVALID/);
  assert.throws(() => voidmobCarrierUser('base',Number.NaN,'abc123'),/PROXY_ASN_INVALID/);
  assert.equal(mobileAttempts(withCarrierFallback([], 'FL', [6167]),2).length,1);
  assert.equal(mobileAttempts(normal,2).length,8);
});

test('VoidMob can select a new carrier from inventory without a hardcoded network list', async () => {
  const read = geoReader(async () => Response.json({data:{carriers:[
    {name:'T-Mobile',asn:'17133',available_nodes:12},{name:'Boost',asn:398378,available_nodes:1},
    {name:'Regional wireless',asn:400123,available_nodes:2},{name:'Cable',asn:19108,available_nodes:9},
    {name:'Fiber',asn:11272,available_nodes:2},{name:'Offline',asn:400124,available_nodes:0},
  ]}}));
  const ids = await read.mobileAsns(undefined,undefined,'key');
  assert.deepEqual(ids,[17133,398378,400123]);
  const plan = withCarrierFallback([], 'NV', ids);
  assert.deepEqual(plan.map(t => flexUser(t,'base','abc123',30)),
    [17133,398378,400123].map(asn => 'base_c_US_asn_' + asn + '_s_abc123_ttl_30m'));
  for (const invalid of [0,-1,1.25,Number.NaN,Number.POSITIVE_INFINITY,4294967295])
    assert.throws(() => voidmobCarrierUser('base',invalid,'abc123'),/PROXY_ASN_INVALID/);
});

test('a failed US carrier can fall through to each other live eligible network once', () => {
  const normal = mobileTargets(lakeland, grid, [fl]);
  const plan = withCarrierFallback(normal, 'FL', [19108,21928,21928,6167,8047,22394,7018,20057]);
  const attempts = mobileAttempts(plan,2);
  assert.deepEqual(attempts.slice(0, normal.length), normal);
  const fallbacks = attempts.slice(normal.length);
  assert.deepEqual(fallbacks.map(t => flexUser(t,'base','abc123',30)),
    [21928,6167,22394,7018,20057].map(asn => 'base_c_US_asn_' + asn + '_s_abc123_ttl_30m'));
  const singleRound = mobileAttempts(plan,1);
  assert.equal(singleRound.length,5);
  assert.equal(singleRound[0].place,normal[0].place);
  assert.equal(singleRound.at(-1)?.rung,'MOBILE_CARRIER_FALLBACK');
});
