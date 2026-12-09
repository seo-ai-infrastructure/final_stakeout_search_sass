import 'server-only';
import {db} from '@stakeout/db';
import {discordWebhookURL,publicationEligible,publicationPayload} from './intelligenceLabAnnouncementRules';
import {labId} from './intelligenceLabRules';
const scope='intelligence-lab-announcement';
type Entry={id:string;title:string;collection?:string;youtubeId?:string|null;hidden?:boolean;archivedAt?:string};
export async function announcementStatus(){
 const configured=Boolean(discordWebhookURL(process.env.LAB_DISCORD_WEBHOOK_URL));
 const records=await db.$queryRaw<{key:string;value:string}[]>`SELECT key,value FROM "Kept" WHERE scope=${scope} ORDER BY "updatedAt" DESC LIMIT 20`;
 return {configured,recent:records.flatMap(r=>{try{const v=JSON.parse(r.value);return [{key:r.key,status:String(v.status),at:String(v.at),title:String(v.title)}];}catch{return [];}})};
}
/** Best effort after committed publication. Claim before sending, so repeated edits do not
 * duplicate the first announcement. Unknown outcomes are not automatically retried. */
export async function announceLabPublication(kind:'lesson'|'resource',entry:Entry){
 try{
  if(!labId(entry.id)||!publicationEligible(kind,entry))return;
  // Preview deploys never send production announcements.
  if(process.env.VERCEL_ENV!=='production')return;
  const url=discordWebhookURL(process.env.LAB_DISCORD_WEBHOOK_URL);if(!url)return;
  const key=kind+':'+entry.id,at=new Date().toISOString(),title=entry.title.slice(0,120);
  const claim=JSON.stringify({status:'sending',at,title});
  const n=await db.$executeRaw`INSERT INTO "Kept"(scope,key,value,"updatedAt") VALUES(${scope},${key},${claim},now()) ON CONFLICT(scope,key) DO NOTHING`;
  if(!n)return;
  let status='unknown';
  try{
   const r=await fetch(url,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(publicationPayload(kind,title,entry.collection)),signal:AbortSignal.timeout(5000)});
   status=r.ok?'sent':r.status>=400&&r.status<500?'rejected':'unknown';
  }catch{/* A timeout can occur after Discord accepted the post. Never blindly resend. */}
  await db.$executeRaw`UPDATE "Kept" SET value=${JSON.stringify({status,at,title})},"updatedAt"=now() WHERE scope=${scope} AND key=${key}`;
 }catch{/* Publication stays successful even when notification storage or Discord is unavailable. */}
}
