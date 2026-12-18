import test from 'node:test';
import assert from 'node:assert/strict';
import { findTransport, targetTransportFinder, type CheckPost, type Transport } from '../apps/worker/src/voidmobTransport';

const login = {host:'proxy.voidmob.com', port:10092, user:'dummy', password:'fake'};
const initial: Transport = {protocol:'http', ip_scan_channel:'ip2location'};
const noLeaseError = async () => {};
const good = {data:{success:true, country:'US', ip:'192.0.2.1'}};

test('an unavailable city does not exhaust transport checks for another city or carrier', async () => {
  const calls: unknown[] = [];
  const post: CheckPost = async (_, r) => {
    calls.push(r.user);
    return r.user === 'dummy' ? {data:{success:false}} : good;
  };
  const find = targetTransportFinder(post, 'http', false);
  const city = {rung:'MOBILE_HUB', place:'St. Louis, MO'};
  assert.equal(await find(city, login, initial, noLeaseError), null);
  assert.equal(await find({...city}, {...login, user:'another-session'}, initial, noLeaseError), null);
  const next = {protocol:'socks5',ip_scan_channel:'ip2location'};
  assert.deepEqual(await find({...city,place:'Springfield, MO'}, {...login,user:'other'}, initial, noLeaseError), next);
  const country = {rung:'MOBILE_CARRIER_FALLBACK',place:'US'};
  for (const requiredAsn of [17133,398378]) {
    assert.deepEqual(await find({...country,requiredAsn}, {...login,user:'carrier'}, initial, noLeaseError), next);
  }
  assert.deepEqual(calls,['dummy','dummy','dummy','other','carrier','carrier']);
});

test('skip the actual refused route when a previous target switched the default', async () => {
  const calls: string[] = [];
  const post: CheckPost = async (_, r) => { calls.push(r.protocol + '/' + r.ip_scan_channel); return good; };
  const find = targetTransportFinder(post,'http',false);
  assert.deepEqual(await find({rung:'MOBILE_HUB',place:'Other'},login,
    {protocol:'socks5',ip_scan_channel:'ip2location'},noLeaseError),initial);
  assert.deepEqual(calls,['http/ip2location']);
});

test('a check error retries the identical sticky request once and rechecks ownership', async () => {
  const calls: Record<string,unknown>[] = [];
  let leases = 0;
  const post: CheckPost = async (_, r) => {
    calls.push(r);
    if (calls.length === 1) throw new Error('timeout');
    return good;
  };
  const result = await findTransport(post,login,'http',async () => { leases++; },true);
  assert.deepEqual(result,{protocol:'http',ip_scan_channel:'ipapi'});
  assert.equal(calls.length,2);
  assert.deepEqual(calls[0],calls[1]);
  assert.equal(leases,2);
});

test('stop at two errors, never retry a negative response, abort on lease loss', async () => {
  for (const response of [null,{success:false},{success:true,ip:'::1',country:'US'},
    {success:true,ip:'192.0.2.1',country:'CA'}]) {
    let calls=0;
    const post: CheckPost = async () => {
      calls++;
      if (response === null) throw new Error('timeout');
      return {data:response};
    };
    assert.equal(await findTransport(post,login,'http',noLeaseError,true),null);
    assert.equal(calls,response === null ? 2 : 1);
  }
  let calls = 0;
  await assert.rejects(findTransport(async () => {calls++; throw new Error('timeout');},login,'http',
    async () => {if (calls) throw new Error('lease lost');}),/lease lost/);
  assert.equal(calls,1);
});
