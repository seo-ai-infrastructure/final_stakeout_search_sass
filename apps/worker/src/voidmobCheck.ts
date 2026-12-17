import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { connect, type TLSSocket } from 'node:tls';
import { voidmobCity, voidmobRegionUser, voidmobUser, type FlexLogin } from '@stakeout/core/voidmob';
import { checkTransport, duoTransports, type CheckPost } from './voidmobTransport';
import { voidmobGeo } from './voidmobGeo';
import { voidmobLogin } from './voidmobLogin';

/** An operator can request a one-time connection check with a state and
 * advertised city. No phone, scan, web search or customer data is involved.
 * The gateway, TLS endpoint and port are fixed. Only return status labels. */
export function checkTunnel(login: FlexLogin, username: string): Promise<string> {
  if (login.host !== 'proxy.voidmob.com' || login.port !== 10092) return Promise.resolve('UNSUPPORTED_GATEWAY');
  return new Promise(resolve => {
    const servername = 'ipinfo.io';
    const destination = servername + ':443';
    const req = request({
      hostname: login.host, port: login.port, agent: false, method: 'CONNECT', path: destination,
      headers: { Host: destination, 'Proxy-Authorization': 'Basic ' + Buffer.from(username + ':' + login.password).toString('base64') },
    });
    let secure: TLSSocket | undefined;
    let phase = 'GATEWAY';
    const timer = setTimeout(() => finish(phase + '_TIMEOUT'), 12000);
    function finish(status: string) {
      clearTimeout(timer);
      resolve(status);
      secure?.destroy();
      req.destroy();
    }
    req.once('error', () => finish('GATEWAY_ERROR'));
    req.once('connect', (response, socket, head) => {
      if (response.statusCode !== 200) {
        socket.destroy();
        finish('CONNECT_' + (response.statusCode ?? 'UNKNOWN'));
        return;
      }
      phase = 'TLS';
      if (head.length) socket.unshift(head);
      secure = connect({socket, servername, rejectUnauthorized: true});
      secure.once('secureConnect', () => finish('TLS_OK'));
      secure.once('error', () => finish('TLS_ERROR'));
      secure.once('close', () => finish('TLS_CLOSED'));
    });
    req.end();
  });
}

export async function checkVoidmob(
  input: string, duoPost?: CheckPost, geo = voidmobGeo, login = voidmobLogin, tunnel = checkTunnel,
) {
  const duo = input.startsWith('duo:');
  const match = /^([A-Z]{2}):([a-zA-Z0-9 .'-]{1,60})$/.exec(duo ? input.slice(4) : input);
  if (!match) return 'INVALID_MARKET';
  const [, state, name] = match;
  const area = (await geo([state])).find(a => a.state === state && a.nodes > 0);
  const city = area?.cities?.find(c => c.count > 0 && c.name === name);
  if (!city || !/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(voidmobCity(city.name))) return 'NO_ADVERTISED_CITY';
  const auth = await login();
  const session = () => randomBytes(6).toString('hex');
  const base = auth.username.trim();
  const checks: [string, string][] = [
    ['citySticky', voidmobUser(base, city.name, session())],
    ['city', base + '_c_US_city_' + voidmobCity(city.name)],
    ['usSticky', base + '_c_US_s_' + session() + '_ttl_30m'],
    ['us', base + '_c_US'],
  ];
  if (area?.sdId) checks.push(['stateSticky', voidmobRegionUser(base, area.sdId, session())]);
  const statuses = [];
  if (duo) {
    if (!duoPost || auth.host !== 'proxy.voidmob.com' || auth.port !== 10092) return 'UNSUPPORTED_GATEWAY';
    const options = duoTransports('http');
    const record = {host:auth.host,port:auth.port,user:checks[0][1],password:auth.password};
    for (const route of options) {
      const status = await checkTransport(duoPost, record, route);
      statuses.push(route.protocol + '/' + route.ip_scan_channel + '=' + status);
    }
    // Country-only and state controls never become phone settings.
    for (const [selector,user] of checks.filter(([mode]) => mode === 'usSticky' || mode === 'stateSticky')) {
      statuses.push(selector + '=' + await checkTransport(duoPost,{...record,user},options[0]));
    }
    return statuses.join(' ');
  }
  for (const [selector, username] of checks) {
    const status = await tunnel(auth, username);
    statuses.push(selector + '=' + status);
  }
  return statuses.join(' ');
}
