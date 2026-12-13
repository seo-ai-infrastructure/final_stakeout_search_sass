import 'server-only';
import { createHash } from 'node:crypto';
import { db } from '@stakeout/db';
import type { PrivateReportConfig } from '../privateReportAccess';

// Only trusted, reviewed report packages can supply executable content.
// The snapshot and all customer media stay in the private preview database.
const approved = 'fb87d2c99fe7fa402d2116d022c72c97665389e02bfc2dea99ab78fa3a21b387';
const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const mime = new Map(Object.entries({
  png:'image/png', webp:'image/webp', svg:'image/svg+xml', woff2:'font/woff2',
  pdf:'application/pdf', mp4:'video/mp4', txt:'text/plain'
}));
const link = (s:string) => s.replace(/(["'])\/(media\/|chapters\/|frames\/|fonts\/|[\w-]+\.pdf)/g, '$1?asset=$2');

export async function premiumBundle(scope:PrivateReportConfig, request:Request, nonce:string) {
  if (process.env.VERCEL_ENV !== 'preview' || !process.env.STUDIO_PREVIEW_DATABASE_URL) return null;
  const path = new URL(request.url).searchParams.get('asset');
  const type = path && mime.get(path.split('.').pop()!);
  if (path !== null && (!type || !/^[\w-]+(?:\/[\w-]+)?\.[a-z0-9]+$/.test(path))) throw Error('Invalid asset');
  const parts = await db.$queryRaw<{path:string;content:Uint8Array}[]>`
    SELECT a.path, a.content FROM "PrivateReportBundle" a
    JOIN "GridScan" s ON s.id=a."scanId"
    WHERE a."scanId"=${scope.scanId} AND s."userId"=${scope.ownerId} AND s."targetType"='mobile_chrome'
      AND (a.path='manifest.json' OR a.path=${path ?? 'index.html'}
        OR (${path===null} AND (a.path='report.js' OR right(a.path,4)='.css')))
    ORDER BY a.path,a.offset_bytes`;
  if (!parts.length && path===null) return null;
  const read = (key:string) => Buffer.concat(parts.filter(p=>p.path===key).map(p=>p.content));
  const manifest=read('manifest.json');
  if(digest(manifest)!==approved) throw Error('Unverified bundle');
  const hashes=JSON.parse(manifest.toString());
  function file(key:string){
    const b=read(key);
    if(!b.length || digest(b)!==hashes[key]) throw Error('Unverified file');
    return b;
  }
  if (path && type) {
    const bytes=file(path);
    const range=type==='video/mp4' && request.headers.get('range')?.match(/^bytes=(\d+)-(\d*)$/);
    if(range){
      const start=Number(range[1]),end=Math.min(bytes.length-1,Number(range[2]||bytes.length-1));
      if(start>end) throw Error('Invalid range');
      return {body:new Uint8Array(bytes.subarray(start,end+1)),type,range:`bytes ${start}-${end}/${bytes.length}`};
    }
    return {body:new Uint8Array(bytes),type};
  }
  const js=link(file('report.js').toString()).replace(/<\/script/gi,'<\\/script');
  const html=link(file('index.html').toString())
    .replace(/<link rel="stylesheet" href="\/([\w-]+\.css)">/g,(_,name)=>'<style>'+link(file(name).toString())+'</style>')
    .replace('<script defer src="/report.js"></script>','')
    .replace('</body>',()=>`<script nonce="${nonce}">${js}</script></body>`);
  return {body:html,type:'text/html; charset=utf-8'};
}
