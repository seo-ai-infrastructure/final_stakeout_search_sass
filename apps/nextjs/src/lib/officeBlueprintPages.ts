import { lookup } from 'node:dns/promises';
import { get } from 'node:https';
import { BlockList, isIP } from 'node:net';

type Link = { url: string; anchor: string; rel: string };
export type BlueprintPage = {
  [key: string]: unknown;
  url: string;
  status: 'read' | 'blocked' | 'unavailable';
  title: string | null;
  relationship: 'first_party' | 'external' | 'unclassified';
  note: string;
  capturedAt: string;
  description?: string | null;
  canonical?: string | null;
  robots?: string | null;
  headings?: string[];
  schemaTypes?: string[];
  links?: Link[];
  targetLinks?: Link[];
  excerpt?: string;
};

const PAGE_LIMIT = 8;
const BYTE_LIMIT = 500_000;
const denied = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3], ['168.63.129.16', 32],
] as const) denied.addSubnet(network, prefix);
for (const [network, prefix] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
] as const) denied.addSubnet(network, prefix, 'ipv6');

function publicAddress(ip: string) {
  if (isIP(ip) === 4) return !denied.check(ip, 'ipv4');
  // Accept globally routable unicast only, excluding translation, tunneling and reserved space.
  return isIP(ip) === 6 && /^[23][\da-f]{3}:/i.test(ip) && !ip.includes('%') && !denied.check(ip, 'ipv6');
}

function publicUrl(value?: string | null, base?: URL) {
  if (!value || value.length > 2048 || /[\x00-\x1f\\]/.test(value)) return null;
  try {
    const url = new URL(value, base);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || isIP(url.hostname) ||
        !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname) ||
        /\.(local|internal|localhost|lan|home|corp|arpa|onion|invalid)$/i.test(url.hostname)) return null;
    url.search = '';
    url.hash = '';
    return url.href.length <= 2048 ? url : null;
  } catch { return null; }
}
const host = (url: URL) => url.hostname.replace(/^www\./, '');

type ResponseData = { status: number; location?: string; html?: string; truncated?: boolean };
type Reader = {
  resolve: (hostname: string) => Promise<string[]>;
  read: (url: URL, address: string, signal: AbortSignal) => Promise<ResponseData>;
};
const publicReader: Reader = {
  resolve: async hostname => (await lookup(hostname, { all: true })).map(record => record.address),
  read: (url, address, signal) => new Promise((resolve, reject) => {
    // Connect to the validated address directly. Host and TLS certificate verification use
    // the original public hostname. A second DNS lookup could otherwise change the target.
    const req = get({
      hostname: address, servername: url.hostname, path: url.pathname, port: 443, agent: false, signal,
      rejectUnauthorized: true, maxHeaderSize: 16384,
      headers: { Host: url.hostname, Accept: 'text/html,application/xhtml+xml', 'Accept-Encoding': 'identity',
        'User-Agent': 'StakeoutSearchBot/1.0 (+https://www.stakeoutsearch.com; public website review)' },
    }, res => {
      const status = res.statusCode ?? 0;
      if (status !== 200 || !/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(res.headers['content-type'] ?? '') ||
          (res.headers['content-encoding'] ?? 'identity') !== 'identity') {
        resolve({ status, location: res.headers.location });
        res.destroy();
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      const finish = (truncated: boolean) => resolve({ status, html: Buffer.concat(chunks).toString('utf8'), truncated });
      res.on('error', reject);
      res.on('data', (chunk: Buffer) => {
        chunks.push(chunk.subarray(0, BYTE_LIMIT - size));
        size += chunk.length;
        if (size >= BYTE_LIMIT) { finish(true); res.destroy(); }
      });
      res.on('end', () => finish(false));
    });
    req.on('error', reject);
  }),
};

// Use the HTML parser bundled with the pinned Next.js version. Never execute page scripts.
type Element = {
  text: string; rawText: string; tagName: string;
  getAttribute(key: string): string | undefined;
  querySelectorAll(key: string): Element[];
  querySelector(key: string): Element | null;
  remove(): void;
};
const { parse } = require('next/dist/compiled/node-html-parser') as { parse(html: string): Element };

function clean(value: string | undefined, length: number) {
  return (value ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, length);
}

function pageDetails(html: string, url: URL, business: URL | null) {
  const root = parse(html);
  const schema = new Set<string>();
  for (const node of root.querySelectorAll('script[type="application/ld+json"]').slice(0, 16)) {
    if (node.rawText.length > 100_000) continue;
    try {
      JSON.parse(node.rawText, (k, v) => {
        if (k === '@type') for (const item of Array.isArray(v) ? v : [v]) {
          if (typeof item === 'string' && schema.size < 15) schema.add(clean(item, 80));
        }
        return v;
      });
    } catch { /* Invalid or truncated embedded markup is not structured evidence. */ }
  }
  for (const node of root.querySelectorAll('script,style,template,noscript,svg,[hidden]')) node.remove();
  const title = clean(root.querySelector('title')?.text, 200) || null;
  const meta = (name: string) => clean(root.querySelector('meta[name="' + name + '"]')?.getAttribute('content'), 320) || null;
  const base = publicUrl(root.querySelector('base[href]')?.getAttribute('href'), url) ?? url;
  const canonical = publicUrl(root.querySelector('link[rel="canonical"]')?.getAttribute('href'), base)?.href ?? null;
  const headings = root.querySelectorAll('h1,h2,h3').slice(0, 12).map(n => n.tagName + ' ' + clean(n.text, 150));
  const links = new Map<string, Link>();
  for (const node of root.querySelectorAll('a[href]').slice(0, 350)) {
    const href = node.getAttribute('href');
    if (!href || href.startsWith('#')) continue;
    const linked = publicUrl(href, base);
    if (!linked || linked.href === url.href || links.has(linked.href)) continue;
    links.set(linked.href, {
      url: linked.href, anchor: clean(node.text || node.getAttribute('aria-label'), 120),
      rel: clean(node.getAttribute('rel'), 80),
    });
  }
  const all = [...links.values()];
  const targetLinks = business && host(url) !== host(business)
    ? all.filter(link => host(new URL(link.url)) === host(business)).slice(0, 5) : [];
  const weight = (item: Link) => /\b(service|contact|about|team|office|provider|doctor|attorney|qualifications?|credential|license|location|menu|products?|pricing|projects?|practice|case|results?|portfolio|faq)s?\b/i.test(item.anchor + ' ' + item.url) ? 1 : 0;
  const ranked = all.sort((a, b) => weight(b) - weight(a));
  const excerpt = clean((root.querySelector('main') ?? root.querySelector('body') ?? root).text, 700);
  return { title, description: meta('description'), canonical, robots: meta('robots'), headings,
    schemaTypes: [...schema], targetLinks, links: ranked.slice(0, 12), excerpt };
}

async function inspect(start: URL, business: URL | null, reader: Reader, deadline: number): Promise<BlueprintPage> {
  const capturedAt = new Date().toISOString();
  const relationship = !business ? 'unclassified' : host(start) === host(business) ? 'first_party' : 'external';
  const missing = (note: string, status: 'blocked' | 'unavailable' = 'unavailable'): BlueprintPage => ({
    url: start.href, title: null, capturedAt, relationship, status, note,
  });
  const controller = new AbortController();
  const signal = controller.signal;
  const remaining = Math.min(9_000, deadline - Date.now());
  if (remaining <= 0) return missing('Website inspection window ended.');
  const timer = setTimeout(() => controller.abort(), remaining);
  const stop = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Error('Timeout')), { once: true }));
  try {
    let page = start;
    for (let hop = 0; hop < 3; hop++) {
      const addresses = await Promise.race([reader.resolve(page.hostname), stop]);
      if (!addresses.length || !addresses.every(publicAddress)) return missing('No public destination was confirmed.');
      const address = addresses.find(ip => isIP(ip) === 4) ?? addresses[0];
      const result = await Promise.race([reader.read(page, address, signal), stop]);
      if (result.status >= 300 && result.status < 400) {
        const next = publicUrl(result.location, page);
        if (!next || host(next) !== host(start)) return missing('Redirect left the verified website or used an unsupported URL.');
        page = next;
        continue;
      }
      if ([401, 403, 406, 429, 451, 503].includes(result.status)) return missing('Access was declined by the site.', 'blocked');
      if (result.status !== 200 || !result.html) return missing('Public HTML was unavailable.');
      const details = pageDetails(result.html, page, business);
      if (/captcha|verify you are|access denied|enable javascript|just a moment\.\.\./i.test(details.title + ' ' + details.excerpt) &&
          details.excerpt.length < 450) return missing('This page required a browser challenge.', 'blocked');
      return { url: page.href, status: 'read', relationship, capturedAt, ...details,
        note: 'Static HTML sample. Query strings omitted. External pages require an independence check.' +
          (result.truncated ? ' Response truncated at the size limit.' : '') };
    }
    return missing('Redirect limit reached.');
  } catch { return missing('The website timed out or could not be read.'); }
  finally { clearTimeout(timer); }
}

/** Called only on an explicit request to inspect public sites. Treat every extract as untrusted input. */
export async function collectBlueprintPages(website: string | null, references: string[], reader: Reader = publicReader): Promise<BlueprintPage[]> {
  const deadline = Date.now() + 20_000;
  const target = publicUrl(website);
  const queue = new Map<string, URL>();
  if (target) queue.set(target.href, target);
  for (const reference of references.slice(0, 7)) {
    const link = publicUrl(reference);
    if (link) queue.set(link.href, link);
  }
  const pages = await Promise.all([...queue.values()].map(url => inspect(url, target, reader, deadline)));
  if (!target || pages[0].status !== 'read') return pages;
  const seen = new Set([...queue.keys(), ...pages.map(page => page.url)]);
  const internal: URL[] = [];
  for (const { url } of pages[0].links ?? []) {
    if (pages.length + internal.length >= PAGE_LIMIT || internal.length >= 4) break;
    const link = publicUrl(url);
    if (!link || host(link) !== host(target) || seen.has(link.href) ||
        /\.(?:pdf|png|jpg|gif|webp|svg|mp\d|zip|xml|docx?)$|\/(?:admin|login|logout|account|api|cart|checkout|unsubscribe)(?:\/|$)/i.test(link.pathname)) continue;
    seen.add(link.href);
    internal.push(link);
  }
  return [...pages, ...await Promise.all(internal.map(url => inspect(url, target, reader, deadline)))];
}
