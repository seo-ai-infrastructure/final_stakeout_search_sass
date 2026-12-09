export const MAX_VAULT_FILE_BYTES=3*1024*1024;
export function vaultFileType(filename:string,bytes:Uint8Array):string|null{
 if(!bytes.length||bytes.length>MAX_VAULT_FILE_BYTES)return null;
 const lower=filename.toLowerCase();
 if(lower.endsWith('.pdf')&&bytes.length>=5&&[37,80,68,70,45].every((v,i)=>bytes[i]===v))return 'application/pdf';
 if(lower.endsWith('.xlsx')&&bytes.length>=4&&[80,75,3,4].every((v,i)=>bytes[i]===v))return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
 return null;
}
export function attachmentDisposition(filename:string){
 const plain=filename.replace(/[^\x20-\x7e]|["\\]/g,'_');
 return 'attachment; filename="'+plain+'"; filename*=UTF-8\'\''+encodeURIComponent(filename).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
}
