import {errorResponse} from '@/lib/api';
import {InputError} from '@stakeout/core/grid';
import {labRoom} from '@/lib/intelligenceLabRules';
import {labChatView,labChatAction} from '@/lib/intelligenceLab';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(v:unknown)=>Response.json(v,{headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Robots-Tag':'noindex'}});
const fail=(e:unknown)=>{const res=errorResponse(e);res.headers.set('Cache-Control','private, no-store');return res;};
export async function GET(req:Request){try{const room=labRoom(new URL(req.url).searchParams.get('room'));if(!room)throw new InputError('Unknown room.');return reply(await labChatView(room));}catch(e){return fail(e);}}
export async function POST(req:Request){try{
 if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('sec-fetch-site')==='cross-site')throw new InputError('Invalid request origin.',403);
 if(!req.headers.get('content-type')?.includes('application/json'))throw new InputError('Invalid request.');
 const raw=await req.text();if(raw.length>12000)throw new InputError('Request too large.',413);
 const b=JSON.parse(raw);if(!b||typeof b!=='object'||Array.isArray(b))throw new InputError('Invalid request.');
 const room=labRoom(b.room);if(!room)throw new InputError('Unknown room.');
 return reply(await labChatAction(room,b));
}catch(e){return fail(e);}}
