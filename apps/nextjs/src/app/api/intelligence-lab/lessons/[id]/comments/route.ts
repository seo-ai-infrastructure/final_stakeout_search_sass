import {errorResponse} from '@/lib/api';
import {InputError} from '@stakeout/core/grid';
import {labLessonComments,labLessonCommentAction} from '@/lib/intelligenceLab';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(value:unknown)=>Response.json(value,{headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Robots-Tag':'noindex'}});
const fail=(e:unknown)=>{const res=errorResponse(e);res.headers.set('Cache-Control','private, no-store');return res;};
type Context={params:Promise<{id:string}>};
export async function GET(_req:Request,c:Context){try{return reply(await labLessonComments((await c.params).id));}catch(e){return fail(e);}}
export async function POST(req:Request,c:Context){try{
 if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('sec-fetch-site')==='cross-site')throw new InputError('Invalid request origin.',403);
 if(!req.headers.get('content-type')?.includes('application/json'))throw new InputError('Invalid request.');
 const raw=await req.text();if(raw.length>12000)throw new InputError('Request too large.',413);
 const body=JSON.parse(raw);if(!body||typeof body!=='object'||Array.isArray(body))throw new InputError('Invalid request.');
 return reply(await labLessonCommentAction((await c.params).id,body));
}catch(e){return fail(e);}}
