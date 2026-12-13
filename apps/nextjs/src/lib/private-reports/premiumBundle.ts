import 'server-only';
import { createHash } from 'node:crypto';
import { db } from '@stakeout/db';
import type { PrivateReportConfig } from '../privateReportAccess';

// Pin the original media archive. Application scripts are built from source.
// The snapshot and all customer media stay in the private preview database.
const approved = 'fb87d2c99fe7fa402d2116d022c72c97665389e02bfc2dea99ab78fa3a21b387';
const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const mime = new Map(Object.entries({
  png:'image/png', webp:'image/webp', woff2:'font/woff2',
  pdf:'application/pdf', mp4:'video/mp4', txt:'text/plain'
}));
export async function reviewedEvidence(scope:PrivateReportConfig){
  if(process.env.VERCEL_ENV!=='preview'||!process.env.STUDIO_PREVIEW_DATABASE_URL)return null;
  const rows=await db.$queryRaw<{content:Uint8Array}[]>`
    SELECT a.content FROM "PrivateReportBundle" a JOIN "GridScan" s ON s.id=a."scanId"
    WHERE s.id=${scope.scanId} AND s."userId"=${scope.ownerId} AND s."targetType"='mobile_chrome'
    AND a.path='reviewed.json' ORDER BY a.offset_bytes`;
  if(!rows.length)return null;
  const raw=Buffer.concat(rows.map(r=>r.content));
  return JSON.parse(raw.toString()) as {createdAt:string};
}

export async function premiumBundle(scope:PrivateReportConfig, request:Request) {
  if (process.env.VERCEL_ENV !== 'preview' || !process.env.STUDIO_PREVIEW_DATABASE_URL) return null;
  const path = new URL(request.url).searchParams.get('asset');
  const type = path && mime.get(path.split('.').pop()!);
  if (!path || (!type || !/^[\w-]+(?:\/[\w-]+)?\.[a-z0-9]+$/.test(path))) throw Error('Invalid asset');
  const parts = await db.$queryRaw<{path:string;content:Uint8Array}[]>`
    SELECT a.path, a.content FROM "PrivateReportBundle" a
    JOIN "GridScan" s ON s.id=a."scanId"
    WHERE a."scanId"=${scope.scanId} AND s."userId"=${scope.ownerId} AND s."targetType"='mobile_chrome'
      AND (a.path='manifest.json' OR a.path=${path}
      )
    ORDER BY a.path,a.offset_bytes`;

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
  return null;
}
