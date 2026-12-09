import {errorResponse} from '@/lib/api';
import {InputError} from '@stakeout/core/grid';
import {intelligenceLabAccess} from '@/lib/intelligenceLab';
import {uploadVaultFile} from '@/lib/intelligenceLabFiles';
import {MAX_VAULT_FILE_BYTES} from '@/lib/intelligenceLabFileRules';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export async function POST(req:Request){
 try{
  if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('sec-fetch-site')==='cross-site')throw new InputError('Invalid request origin.',403);
  if(!(await intelligenceLabAccess()).admin)throw new InputError('Admins only.',403);
  if(!req.headers.get('content-type')?.startsWith('multipart/form-data;'))throw new InputError('Choose a document.');
  const length=Number(req.headers.get('content-length'));
  if(Number.isFinite(length)&&length>MAX_VAULT_FILE_BYTES+65536)throw new InputError('File too large.',413);
  return Response.json(await uploadVaultFile(await req.formData()),{headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Robots-Tag':'noindex'}});
 }catch(e){const res=errorResponse(e);res.headers.set('Cache-Control','private, no-store');return res;}
}
