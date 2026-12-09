import {errorResponse} from '@/lib/api';
import {InputError} from '@stakeout/core/grid';
import {labView,labAction} from '@/lib/intelligenceLab';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(value:unknown)=>Response.json(value,{headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex'}});
export async function GET(){try{return reply(await labView());}catch(e){return errorResponse(e);}}
export async function POST(req:Request){try{
 const origin=req.headers.get('origin');if(!origin||origin!==new URL(req.url).origin||req.headers.get('sec-fetch-site')==='cross-site')throw new InputError('Invalid request origin.',403);
 if(!req.headers.get('content-type')?.includes('application/json'))throw new InputError('Invalid request.');
 const raw=await req.text();if(raw.length>16000)throw new InputError('Request too large.',413);
 const body=JSON.parse(raw);if(!body||typeof body!=='object'||Array.isArray(body))throw new InputError('Invalid request.');
 return reply(await labAction(body));
}catch(e){return errorResponse(e);}}
