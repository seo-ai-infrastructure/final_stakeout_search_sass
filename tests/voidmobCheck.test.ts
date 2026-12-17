import test from 'node:test';
import assert from 'node:assert/strict';
import { checkTunnel, checkVoidmob } from '../apps/worker/src/voidmobCheck';
import { findTransport, checkTransport, type CheckPost } from '../apps/worker/src/voidmobTransport';
import { geoReader } from '../apps/worker/src/voidmobGeo';

const login = async () => ({username:'base',password:'secret',host:'proxy.voidmob.com',port:10092,proxyId:'mock',from:'mock'});
const read = geoReader(async url => Response.json({data: String(url).includes('region=') ?
  {cities:[{name:'Gulfport',available_nodes:5},{name:'Jackson',available_nodes:0}]} :
  {regions:[{name:'Mississippi',sd_id:55,available_nodes:5}]}}));
const geo = Object.assign((states: string[]) => read(states,'test'), { advertised: read.advertised, supportsCity: read.supportsCity });

test('connection checks separate city, region, session and country with no credentials in the results', async () => {
  const users: string[] = [];
  const result = await checkVoidmob('MS:Gulfport',undefined,geo,login,async (_,user) => {
    users.push(user);
    return user.includes('_city_') ? 'CONNECT_502' : 'TLS_OK';
  });
  assert.equal(result,'citySticky=CONNECT_502 city=CONNECT_502 usSticky=TLS_OK us=TLS_OK stateSticky=TLS_OK');
  assert.match(users[0],/^base_c_US_city_Gulfport_s_[0-9a-f]{12}_ttl_30m$/);
  assert.equal(users[1],'base_c_US_city_Gulfport');
  assert.equal(users[3],'base_c_US');
  assert.match(users[4],/^base_c_US_sd_55_s_[0-9a-f]{12}_ttl_30m$/);
});

test('no arbitrary gateway, destination or unadvertised market can receive a connection check', async () => {
  const blocked = async (): Promise<never> => { throw new Error('must not connect'); };
  assert.equal(await checkVoidmob('MS:Gulfport_s_x',undefined,geo,blocked,blocked),'INVALID_MARKET');
  assert.equal(await checkVoidmob('MS:Jackson',undefined,geo,blocked,blocked),'NO_ADVERTISED_CITY');
  assert.equal(await checkTunnel({...await login(),host:'example.invalid'},'fake'),'UNSUPPORTED_GATEWAY');
});

test('server-only checks compare one sticky login without updating any saved record or exposing the response', async () => {
  const calls: Record<string,unknown>[] = [];
  const post: CheckPost = async (endpoint, payload) => {
    assert.equal(endpoint,'/api/v1/proxy/check');
    assert.ok(!('proxy_id' in payload) && !('id' in payload));
    calls.push(payload);
    return {data:{success:payload.protocol === 'socks5',country:'us',ip:'192.0.2.1', password:'secret'}};
  };
  const result = await checkVoidmob('duo:MS:Gulfport',post,geo,login);
  assert.equal(result, 'http/ip2location=UNAVAILABLE socks5/ip2location=US_OK http/ipapi=UNAVAILABLE socks5/ipapi=US_OK usSticky=UNAVAILABLE stateSticky=UNAVAILABLE');
  assert.equal(new Set(calls.slice(0,4).map(c => c.user)).size, 1);
  assert.equal(calls.length,6);
});

test('only verified US IPv4 transport is eligible, explicit protocol is honored and lease loss aborts', async () => {
  const record = {host:'proxy.voidmob.com',port:10092,user:'dummy',password:'fake'};
  const calls: unknown[] = [];
  const post: CheckPost = async (_, payload) => {
    calls.push(payload.protocol);
    return {data:{success:true,country:'US',ip:payload.protocol === 'socks5' ? '192.0.2.1' : '::1'}};
  };
  assert.deepEqual(await findTransport(post,record,'http',async () => {}),{protocol:'socks5',ip_scan_channel:'ip2location'});
  assert.equal(await findTransport(post,record,'http',async () => {},true),null);
  await assert.rejects(findTransport(post,record,'http',async () => {throw new Error('lease lost');}),/lease lost/);
  assert.deepEqual(calls,['socks5','http']);
  const route = {protocol:'socks5' as const,ip_scan_channel:'ipapi' as const};
  assert.equal(await checkTransport(async () => ({data:{success:true,country:'CA',ip:'192.0.2.2'}}),record,route),'UNVERIFIED_COUNTRY');
  assert.equal(await checkTransport(async () => {throw new Error('secret');},record,route),'CHECK_ERROR');
});
