import { isIPv4 } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';

type Protocol = 'http' | 'socks5';
export type Transport = {protocol: Protocol; ip_scan_channel: 'ip2location' | 'ipapi'};
type Login = {host: string; port: number; user: string; password: string};
export type CheckPost = (endpoint: string, payload: Record<string, unknown>) => Promise<{
  data?: {success?: boolean; country?: string; ip?: string};
}>;

export function duoTransports(preferred: Protocol, lockProtocol = false): Transport[] {
  const alternate = preferred === 'http' ? 'socks5' : 'http';
  const protocols: Protocol[] = lockProtocol ? [preferred] : [preferred, alternate];
  return (['ip2location','ipapi'] as const).flatMap(ip_scan_channel =>
    protocols.map(protocol => ({protocol, ip_scan_channel})));
}

/** DuoPlus can echo login details. Never return its response or error text. */
export async function checkTransport(post: CheckPost, login: Login, route: Transport) {
  try {
    const {host, port, user, password} = login;
    const {data} = await post('/api/v1/proxy/check', {host,port,user,password,...route});
    if (data?.success !== true || !data.ip) return 'UNAVAILABLE';
    if (!isIPv4(data.ip)) return 'UNSUPPORTED_IP';
    return /^(us|usa|united states)$/i.test(data.country?.trim() ?? '') ? 'US_OK' : 'UNVERIFIED_COUNTRY';
  } catch {
    return 'CHECK_ERROR';
  }
}

/** After an explicit DuoPlus availability refusal, test the same sticky
 * session. A cached route may have replaced the original default.
 * A successful check only permits the normal record update and phone checks. */
export async function findTransport(
  post: CheckPost, login: Login, preferred: Protocol, assertOwned: () => Promise<void>, lockProtocol = false,
  refused: Transport = {protocol:preferred, ip_scan_channel:'ip2location'},
) {
  for (const route of duoTransports(preferred,lockProtocol)) {
    if (route.protocol === refused.protocol && route.ip_scan_channel === refused.ip_scan_channel) continue;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await wait(250);
      await assertOwned();
      const status = await checkTransport(post, login, route);
      console.info('[voidmob-transport]', route.protocol, route.ip_scan_channel, status);
      if (status === 'US_OK') return route;
      if (status !== 'CHECK_ERROR') break;
    }
  }
  return null;
}

/** Bound extra checks to one round per distinct target within one pin.
 * Repeated sessions for the same city share this budget, other cities and
 * nationwide carriers get their own. No credentials are used as keys. */
export function targetTransportFinder(post: CheckPost, preferred: Protocol, lockProtocol: boolean) {
  const checked = new Set<string>();
  return async (target: {rung:string; state?:string; place?:string; requiredAsn?:number},
    login: Login, refused: Transport, assertOwned: () => Promise<void>) => {
    const key = JSON.stringify([target.rung, target.state, target.place, target.requiredAsn]);
    if (checked.has(key)) return null;
    checked.add(key);
    return findTransport(post, login, preferred, assertOwned, lockProtocol, refused);
  };
}
