import 'server-only';
import {createHash,randomUUID} from 'node:crypto';
import {db} from '@stakeout/db';
import {InputError} from '@stakeout/core/grid';
import {bucket,r2} from '@stakeout/core/r2';
import {PutObjectCommand,GetObjectCommand,DeleteObjectCommand} from '@aws-sdk/client-s3';
import {intelligenceLabAccess} from './intelligenceLab';
import {getSignedInUser} from './auth';
import {announceLabPublication} from './intelligenceLabAnnouncements';
import {labId,labText,type LabAttachment,type LabEntry} from './intelligenceLabRules';
import {vaultFileType,MAX_VAULT_FILE_BYTES,attachmentDisposition} from './intelligenceLabFileRules';

const scope='intelligence-lab-resource',fileScope='intelligence-lab-file';
type StoredFile=LabAttachment&{id:string;bucket:string;objectKey:string};
type StoredEntry=LabEntry&{ownerId:string};
async function record<T>(s:string,id:string):Promise<T|null>{
 const rows=await db.$queryRaw<{value:string}[]>`SELECT value FROM "Kept" WHERE scope=${s} AND key=${id}`;
 return rows[0]?JSON.parse(rows[0].value) as T:null;
}
export async function uploadVaultFile(form:FormData){
 const access=await intelligenceLabAccess();
 if(!access.admin)throw new InputError('Admins only.',403);
 const user=await getSignedInUser(),file=form.get('file');
 if(!file||typeof file==='string'||!file.size||file.size>MAX_VAULT_FILE_BYTES)throw new InputError('Choose a PDF or Excel workbook up to 3 MB.',400);
 const data=Buffer.from(await file.arrayBuffer()),filename=file.name.normalize('NFC').replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,200);
 const contentType=vaultFileType(filename,data);
 if(!contentType)throw new InputError('Only PDF and XLSX documents are accepted. The file signature must match its extension.',400);
 const title=labText(form.get('title'),120)||filename.replace(/\.(pdf|xlsx)$/i,''),description=labText(form.get('description'),4000),kind=['sop','research','recording','release'].includes(String(form.get('kind')))?String(form.get('kind')):'sop';
 const id=randomUUID(),objectKey='intelligence-lab/vault/'+id+'/'+randomUUID(),storageBucket=process.env.COURSE_R2_BUCKET_NAME?.trim()||bucket;
 const attachment:LabAttachment={filename,size:data.length,contentType,sha256:createHash('sha256').update(data).digest('hex')};
 const fileRecord:StoredFile={...attachment,id,bucket:storageBucket,objectKey};
 const entry:StoredEntry={id,title,body:description,kind,author:'Lab team',ownerId:user.id,createdAt:new Date().toISOString(),file:attachment,link:'/api/intelligence-lab/files/'+id};
 await r2().send(new PutObjectCommand({Bucket:storageBucket,Key:objectKey,Body:data,ContentType:contentType,CacheControl:'private, no-store',ContentDisposition:attachmentDisposition(filename)}));
 try{
  await db.$transaction([
   db.$executeRaw`INSERT INTO "Kept"(scope,key,value,"updatedAt") VALUES(${fileScope},${id},${JSON.stringify(fileRecord)},now())`,
   db.$executeRaw`INSERT INTO "Kept"(scope,key,value,"updatedAt") VALUES(${scope},${id},${JSON.stringify(entry)},now())`
  ]);
 }catch(e){await r2().send(new DeleteObjectCommand({Bucket:storageBucket,Key:objectKey})).catch(()=>undefined);throw e;}
 await announceLabPublication('resource',entry);
 return {id,title,file:attachment};
}
export async function readVaultFile(id:string){
 const access=await intelligenceLabAccess();
 if(!access.member)throw new InputError('Intelligence Lab membership is required.',403);
 if(!labId(id))throw new InputError('Resource unavailable.',404);
 const [entry,file]=await Promise.all([record<StoredEntry>(scope,id),record<StoredFile>(fileScope,id)]);
 if(!entry||entry.id!==id||(entry.hidden||entry.archivedAt)&&!access.admin||!entry.file||!file||file.id!==id||!file.objectKey.startsWith('intelligence-lab/vault/'+id+'/')||file.sha256!==entry.file.sha256||file.size!==entry.file.size||file.size>MAX_VAULT_FILE_BYTES)throw new InputError('Resource unavailable.',404);
 const obj=await r2().send(new GetObjectCommand({Bucket:file.bucket,Key:file.objectKey}));
 if(!obj.Body||obj.ContentLength!==file.size)throw new InputError('Resource unavailable.',404);
 const data=Buffer.from(await obj.Body.transformToByteArray());
 if(data.length!==file.size||createHash('sha256').update(data).digest('hex')!==file.sha256||vaultFileType(file.filename,data)!==file.contentType)throw new InputError('Resource failed its integrity check.',503);
 return new Response(new Uint8Array(data),{headers:{'Content-Type':file.contentType,'Content-Length':String(data.length),'Content-Disposition':attachmentDisposition(file.filename),'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex','Referrer-Policy':'no-referrer'}});
}

/** Delete only an immutable object belonging to this exact Vault entry. Metadata is removed
 * by the caller after storage confirms deletion. Safe to retry when object is already absent. */
export async function deleteVaultObject(id:string){
 if(!(await intelligenceLabAccess()).admin)throw new InputError('Admins only.',403);
 if(!labId(id))throw new InputError('Resource unavailable.',404);
 const file=await record<StoredFile>(fileScope,id);
 const storageBucket=process.env.COURSE_R2_BUCKET_NAME?.trim()||bucket;
 if(!file||file.id!==id||file.bucket!==storageBucket||!file.objectKey.startsWith('intelligence-lab/vault/'+id+'/')||!labId(file.objectKey.slice(('intelligence-lab/vault/'+id+'/').length)))throw new InputError('File storage record could not be verified. Resource remains hidden.',409);
 await r2().send(new DeleteObjectCommand({Bucket:file.bucket,Key:file.objectKey}));
}
