import test from 'node:test';
import assert from 'node:assert/strict';
import { checkTunnel, checkVoidmob } from '../apps/worker/src/voidmobCheck';
import { geoReader } from '../apps/worker/src/voidmobGeo';

const login = async () => ({username:'base',password:'secret',host:'proxy.voidmob.com',port:10092,proxyId:'mock',from:'mock'});
const read = geoReader(async url => Response.json({data: String(url).includes('region=') ?
  {cities:[{name:'Gulfport',available_nodes:5},{name:'Jackson',available_nodes:0}]} :
  {regions:[{name:'Mississippi',sd_id:55,available_nodes:5}]}}));
const geo = Object.assign((states: string[]) => read(states,'test'), { advertised: read.advertised });

test('connection checks separate city, region, session and country with no credentials in the results', async () => {
  const users: string[] = [];
  const result = await checkVoidmob('MS:Gulfport',geo,login,async (_,user) => {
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
  assert.equal(await checkVoidmob('MS:Gulfport_s_x',geo,blocked,blocked),'INVALID_MARKET');
  assert.equal(await checkVoidmob('MS:Jackson',geo,blocked,blocked),'NO_ADVERTISED_CITY');
  assert.equal(await checkTunnel({...await login(),host:'example.invalid'},'fake'),'UNSUPPORTED_GATEWAY');
});
