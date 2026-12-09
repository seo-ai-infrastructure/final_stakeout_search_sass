import {errorResponse} from '@/lib/api';
import {readVaultFile} from '@/lib/intelligenceLabFiles';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(_req:Request,c:{params:Promise<{id:string}>}){
 try{return await readVaultFile((await c.params).id);}
 catch(e){const res=errorResponse(e);res.headers.set('Cache-Control','private, no-store');return res;}
}
