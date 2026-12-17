import 'server-only';
import {randomUUID} from 'node:crypto';
import {db} from '@stakeout/db';
import {InputError} from '@stakeout/core/grid';
import {getSignedInUser} from './auth';
import {isAgent} from './acting';
import {youtubeIdOf} from './webinar';
import {announceLabPublication,announcementStatus} from './intelligenceLabAnnouncements';
import {grantActive,releaseAllowed,safeLabLink,labText,labId,defaultLabConfig,labRoom,labContentKind,labContentVisible,LAB_CONTENT_KINDS,labLessonOrder,isLabLesson,type LabLessonComments,type LabArchivedEntry,type LabContentKind,type LabRoom,type LabChatView,type LabGrant,type LabConfig,type LabEntry,type LabView,type DiscordRequest} from './intelligenceLabRules';

const S={member:'intelligence-lab-member',config:'intelligence-lab-config',meeting:'intelligence-lab-meeting',resource:'intelligence-lab-resource',lesson:'intelligence-lab-lesson',comment:'intelligence-lab-lesson-comment',post:'intelligence-lab-post',idea:'intelligence-lab-idea',vote:'intelligence-lab-vote',feedback:'intelligence-lab-feedback',report:'intelligence-lab-report',discord:'intelligence-lab-discord',rate:'intelligence-lab-rate'} as const;
type Row={key:string;value:string};
type User=Awaited<ReturnType<typeof getSignedInUser>>;
function decode<T>(row:Row|undefined):T|null{try{return row?JSON.parse(row.value) as T:null;}catch{return null;}}
async function get<T>(scope:string,key:string){return decode<T>((await db.$queryRaw<Row[]>`SELECT key,value FROM "Kept" WHERE scope=${scope} AND key=${key}`)[0]);}
async function rows(scope:string,limit=200){return db.$queryRaw<Row[]>`SELECT key,value FROM "Kept" WHERE scope=${scope} ORDER BY "updatedAt" DESC,key LIMIT ${limit}`;}
async function put(scope:string,key:string,value:unknown){await db.$executeRaw`INSERT INTO "Kept"(scope,key,value,"updatedAt") VALUES(${scope},${key},${JSON.stringify(value)},now()) ON CONFLICT(scope,key) DO UPDATE SET value=EXCLUDED.value,"updatedAt"=now()`;}
async function config():Promise<LabConfig>{const v=await get<LabConfig>(S.config,'all');return {forecast:v?.forecast==='lab'?'lab':'public',discordLink:safeLabLink(v?.discordLink,'discord'),discordInvite:safeLabLink(v?.discordInvite,'discord-invite')};}
async function viewer(){
 if(isAgent())throw new InputError('Use your signed-in member account.',403);
 const user=await getSignedInUser(),admin=user.role==='ADMIN',grant=await get<LabGrant>(S.member,user.id);
 return {user,admin,grant,member:admin||Boolean(user.emailVerifiedAt&&grantActive(grant))};
}
export async function intelligenceLabAccess(){const v=await viewer();return {admin:v.admin,member:v.member,expiresAt:v.grant?.until??null};}
export async function canReadForecastReport(){
 const v=await viewer(),settings=await config();
 return releaseAllowed(settings.forecast,v.admin,v.member);
}
async function requireMember(){const v=await viewer();if(!v.member)throw new InputError('Intelligence Lab membership is required.',403);return v;}
function adminOnly(admin:boolean){if(!admin)throw new InputError('Not available.',404);}
const required=(v:unknown,max:number,label:string)=>{const s=labText(v,max);if(!s)throw new InputError(label+' is required.');return s;};
function when(v:unknown){if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT/.test(v)||!Number.isFinite(Date.parse(v)))throw new InputError('Enter a valid date and time.');return new Date(v).toISOString();}
function author(user:User,admin:boolean){return admin?'Lab team':labText(user.name,60)||'Lab member';}
type StoredEntry=LabEntry&{ownerId:string};
function publicEntry(e:StoredEntry):LabEntry{const {ownerId:_private,...rest}=e;return rest;}
const contentScope=(kind:LabContentKind)=>S[kind];
const entries=async(scope:string,archived=false,limit=200)=> (await db.$queryRaw<Row[]>`SELECT key,value FROM "Kept" WHERE scope=${scope} AND (coalesce(value::jsonb->>'archivedAt','')<>'')=${archived} ORDER BY "updatedAt" DESC,key LIMIT ${limit}`).flatMap(r=>{const v=decode<StoredEntry>(r);return v&&labId(v.id)&&typeof v.title==='string'&&typeof v.body==='string'?[v]:[];});
/** Only existing content is edited; a concurrent delete cannot resurrect it. */
async function updateEntry(scope:string,e:StoredEntry){
 const updated=await db.$executeRaw`UPDATE "Kept" SET value=${JSON.stringify(e)},"updatedAt"=now() WHERE scope=${scope} AND key=${e.id}`;
 if(!updated)throw new InputError('This item has been deleted.',404);
}
async function deleteContent(admin:boolean,kind:LabContentKind,id:string){
 adminOnly(admin);
 const scope=contentScope(kind),entry=await get<StoredEntry>(scope,id);
 if(!entry||entry.id!==id)throw new InputError('Not available.',404);
 // Remove uploaded vault objects only through the validated, Lab-specific helper.
 // If storage fails, the item remains hidden and can be retried by an admin.
 if(kind==='resource'&&entry.file){
  entry.hidden=true;
  await updateEntry(scope,entry);
  const {deleteVaultObject}=await import('./intelligenceLabFiles');
  await deleteVaultObject(id);
 }
 await db.$transaction([
  db.$executeRaw`DELETE FROM "Kept" WHERE scope=${scope} AND key=${id}`,
  db.$executeRaw`DELETE FROM "Kept" WHERE scope=${S.report} AND split_part(key,':',1)=${id}`,
  ...(kind==='lesson'?[
   db.$executeRaw`DELETE FROM "Kept" WHERE scope=${S.report} AND split_part(key,':',1) IN (SELECT key FROM "Kept" WHERE scope=${S.comment} AND value::jsonb->>'lessonId'=${id})`,
   db.$executeRaw`DELETE FROM "Kept" WHERE scope=${S.comment} AND value::jsonb->>'lessonId'=${id}`
  ]:[]),
  ...(kind==='idea'?[db.$executeRaw`DELETE FROM "Kept" WHERE scope=${S.vote} AND split_part(key,':',1)=${id}`]:[]),
  ...(kind==='resource'&&entry.file?[db.$executeRaw`DELETE FROM "Kept" WHERE scope='intelligence-lab-file' AND key=${id}`]:[])
 ]);
}
async function throttle(userId:string){
 const updated=await db.$queryRaw<{key:string}[]>`INSERT INTO "Kept"(scope,key,value,"updatedAt") VALUES(${S.rate},${userId},'1',now()) ON CONFLICT(scope,key) DO UPDATE SET "updatedAt"=now() WHERE "Kept"."updatedAt" < now()-interval '2 seconds' RETURNING key`;
 if(!updated.length)throw new InputError('Please wait a moment before another submission.',429);
}
export async function labView():Promise<LabView>{
 const v=await requireMember();
 const [settings,meetings,resources,lessons,posts,ideas,feedback,discord,votes]=await Promise.all([
  config(),entries(S.meeting),entries(S.resource),entries(S.lesson),entries(S.post),entries(S.idea),entries(S.feedback),get<DiscordRequest>(S.discord,v.user.id),
  db.$queryRaw<{idea:string;count:bigint;voted:boolean}[]>`SELECT split_part(key,':',1) AS idea,count(*) AS count,bool_or(split_part(key,':',2)=${v.user.id}) AS voted FROM "Kept" WHERE scope=${S.vote} GROUP BY 1`
 ]);
 const byIdea=new Map(votes.map(r=>[r.idea,r]));
 const show=(e:StoredEntry)=>labContentVisible(e,v.admin);
 const view:LabView={admin:v.admin,expiresAt:v.grant?.until??null,
  config:{...settings,discordLink:v.admin||discord?.status==='approved'?settings.discordLink:null},
  meetings:meetings.filter(show).sort((a,b)=>String(a.startsAt).localeCompare(String(b.startsAt))).map(publicEntry),resources:resources.filter(show).map(publicEntry),lessons:lessons.filter(show).map(publicEntry).filter(isLabLesson),
  posts:posts.filter(show).map(publicEntry),ideas:ideas.filter(show).map(e=>({...publicEntry(e),votes:Number(byIdea.get(e.id)?.count??0),voted:byIdea.get(e.id)?.voted??false})).sort((a,b)=>b.votes-a.votes),
  feedback:feedback.filter(e=>show(e)&&(v.admin||e.ownerId===v.user.id)).map(publicEntry),discord};
 if(v.admin){
  const [grants,requests,reports,paid]=await Promise.all([rows(S.member,1000),rows(S.discord,1000),rows(S.report,500),
    db.$queryRaw<{email:string;tier:string;paidAt:Date}[]>`SELECT email,tier,paid_at AS "paidAt" FROM lab_seats WHERE paid_at IS NOT NULL AND email IS NOT NULL ORDER BY paid_at DESC LIMIT 300`.catch(()=>[])]);
  const ids=[...new Set([...grants,...requests].map(r=>r.key))];
  const users=ids.length?await db.user.findMany({where:{id:{in:ids}},select:{id:true,email:true,name:true}}):[];
  const byUser=new Map(users.map(u=>[u.id,u])),byRequest=new Map(requests.map(r=>[r.key,decode<DiscordRequest>(r)]));
  const archiveGroups=await Promise.all(LAB_CONTENT_KINDS.map(async contentKind=>({contentKind,items:await entries(contentScope(contentKind),true,201)})));
  const archive:LabArchivedEntry[]=archiveGroups.flatMap(({contentKind,items})=>items.slice(0,200).map(e=>({contentKind,entry:publicEntry(e),...(contentKind==='idea'?{votes:Number(byIdea.get(e.id)?.count??0)}:{})}))).sort((a,b)=>String(b.entry.archivedAt).localeCompare(String(a.entry.archivedAt)));
  view.management={announcements:await announcementStatus().catch(()=>({configured:false,recent:[]})),archive,archiveMore:archiveGroups.some(g=>g.items.length>200),members:grants.flatMap(r=>{const u=byUser.get(r.key),g=decode<LabGrant>(r);return u&&g?[{email:u.email,name:u.name,until:g.until,revoked:Boolean(g.revoked),discord:byRequest.get(r.key)??null}]:[];}),
   paidSeats:paid.map(p=>({email:p.email,tier:p.tier,paidAt:p.paidAt.toISOString()})),
   reports:reports.flatMap(r=>{const x=decode<{kind:string;entryId:string;at:string}>(r);return x?[{id:r.key,...x}]:[];}),
   discordRequests:requests.flatMap(r=>{const u=byUser.get(r.key),request=decode<DiscordRequest>(r);return u&&request?[{email:u.email,request}]:[];})};
 }
 return view;
}
export async function labAction(b:Record<string,unknown>){
 const v=await requireMember(),action=b.action;
 if(!v.admin)await throttle(v.user.id);
 const make=(title:string,body:string):StoredEntry=>({id:randomUUID(),title,body,author:author(v.user,v.admin),ownerId:v.user.id,createdAt:new Date().toISOString()});
 if(action==='post'||action==='idea'||action==='feedback'){
  const scope=action==='post'?S.post:action==='idea'?S.idea:S.feedback;
  const entry=make(action==='post'?'Discussion':required(b.title,120,'Title'),required(b.body,action==='post'?1800:4000,'Message'));
  if(action==='post')entry.channel=labRoom(b.channel)??'general';
  if(action!=='post')entry.status='open';
  if(action==='feedback')entry.kind= b.kind==='bug'?'bug':'suggestion';
  await put(scope,entry.id,entry);
 }else if(action==='vote'){
  if(!labId(b.id)||typeof b.on!=='boolean')throw new InputError('Invalid vote.');
  const idea=await get<StoredEntry>(S.idea,b.id);if(!idea||idea.hidden||idea.archivedAt||idea.status!=='open')throw new InputError('Voting is closed.',409);
  const key=b.id+':'+v.user.id;
  if(b.on)await put(S.vote,key,'1');else await db.$executeRaw`DELETE FROM "Kept" WHERE scope=${S.vote} AND key=${key}`;
 }else if(action==='report'){
  if(!labId(b.id)||!['post','idea'].includes(String(b.kind)))throw new InputError('Invalid report.');
  const scope=b.kind==='post'?S.post:S.idea,entry=await get<StoredEntry>(scope,b.id);
  if(!entry||entry.hidden||entry.archivedAt)throw new InputError('Not available.',404);
  await put(S.report,b.id+':'+v.user.id,{entryId:b.id,kind:b.kind,at:new Date().toISOString()});
 }else if(action==='discord-request'){
  const handle=required(b.handle,64,'Discord username');
  if(!/^[a-zA-Z0-9_.# -]{2,64}$/.test(handle))throw new InputError('Enter a valid Discord username.');
  const previous=await get<DiscordRequest>(S.discord,v.user.id);
  if(previous?.status==='approved')throw new InputError('Access is already marked approved. Contact the Lab team for changes.',409);
  await put(S.discord,v.user.id,{handle,status:'requested',at:new Date().toISOString()});
 }else if(action==='grant'||action==='revoke'||action==='discord-status'){
  adminOnly(v.admin);
  const email=required(b.email,200,'Account email').toLowerCase(),user=await db.user.findUnique({where:{email},select:{id:true,role:true,emailVerifiedAt:true}});
  if(!user||user.role==='BLOCKED')throw new InputError('Account not available.',404);
  if(action==='grant'){
   if(!user.emailVerifiedAt)throw new InputError('Member must verify their Stakeout email before activation.');
   const until=when(b.until);
   if(Date.parse(until)<=Date.now())throw new InputError('Expiration must be in the future.');
   await put(S.member,user.id,{until,revoked:false});
  }else if(action==='revoke'){
   const previous=await get<LabGrant>(S.member,user.id);
   await put(S.member,user.id,{until:previous?.until??new Date().toISOString(),revoked:true});
   const request=await get<DiscordRequest>(S.discord,user.id);
   if(request)await put(S.discord,user.id,{...request,status:'revoked',at:new Date().toISOString()});
  }else{
   const request=await get<DiscordRequest>(S.discord,user.id);
   if(!request||!['approved','revoked'].includes(String(b.status)))throw new InputError('No valid Discord request.');
   if(b.status==='approved'&&!grantActive(await get<LabGrant>(S.member,user.id)))throw new InputError('Active Lab membership is required.');
   await put(S.discord,user.id,{...request,status:b.status,at:new Date().toISOString()});
  }
 }else if(action==='config'){
  adminOnly(v.admin);
  if(b.forecast!=='public'&&b.forecast!=='lab')throw new InputError('Choose a release mode.');
  const discordLink=b.discordLink?safeLabLink(b.discordLink,'discord'):null;
  if(b.discordLink&&!discordLink)throw new InputError('Use an HTTPS Discord server channel URL.');
  const discordInvite=b.discordInvite===undefined?(await config()).discordInvite:b.discordInvite?safeLabLink(b.discordInvite,'discord-invite'):null;
  if(b.discordInvite&&!discordInvite)throw new InputError('Use a valid HTTPS discord.gg server invitation.');
  await put(S.config,'all',{forecast:b.forecast,discordLink,discordInvite});
 }else if(action==='lesson-save'){
  adminOnly(v.admin);
  const title=required(b.title,120,'Lesson title'),collection=required(b.collection,100,'Collection').replace(/\s+/g,' '),order=labLessonOrder(b.lessonOrder);
  if(order===null)throw new InputError('Lesson order must be a whole number from 1 to 999.');
  if(typeof b.youtube!=='string'||typeof b.published!=='boolean')throw new InputError('Enter a YouTube link or leave it blank and choose publication status.');
  const video=b.youtube.trim(),youtubeId=video?youtubeIdOf(video):null;
  if(video&&!youtubeId)throw new InputError('That does not look like a YouTube video link.');
  if(!Array.isArray(b.resourceIds)||b.resourceIds.length>25||!b.resourceIds.every(labId))throw new InputError('Select up to 25 valid Vault resources.');
  const resourceIds=[...new Set(b.resourceIds as string[])];
  const selected=await Promise.all(resourceIds.map(id=>get<StoredEntry>(S.resource,id)));
  if(selected.some(e=>!e||e.archivedAt))throw new InputError('One of the selected resources is no longer available.');
  const old=b.id===undefined?null:labId(b.id)?await get<StoredEntry>(S.lesson,b.id):null;
  if(b.id!==undefined&&(!old||!isLabLesson(old)||old.archivedAt))throw new InputError('Lesson unavailable.',404);
  if(old&&old.revision!==b.revision)throw new InputError('This lesson changed. Reload before editing.',409);
  const entry:StoredEntry={...(old??make(title,'')),title,body:labText(b.body,12000),collection,lessonOrder:order,youtubeId,resourceIds,revision:randomUUID(),hidden:!b.published};
  if(old){
   const changed=await db.$executeRaw`UPDATE "Kept" SET value=${JSON.stringify(entry)},"updatedAt"=now() WHERE scope=${S.lesson} AND key=${entry.id} AND value::jsonb=${JSON.stringify(old)}::jsonb`;
   if(!changed)throw new InputError('This lesson changed. Reload before editing.',409);
  }else await put(S.lesson,entry.id,entry);
  if(!old||old.hidden||!old.youtubeId)await announceLabPublication('lesson',entry);
 }else if(action==='meeting'||action==='resource'){
  adminOnly(v.admin);
  const entry=make(required(b.title,120,'Title'),labText(b.body,4000));
  if(action==='meeting'){
   entry.startsAt=when(b.startsAt);entry.duration=Number(b.duration);
   if(!Number.isInteger(entry.duration)||entry.duration<15||entry.duration>240)throw new InputError('Choose a duration from 15 to 240 minutes.');
   if(b.link){const link=safeLabLink(b.link,'meet');if(!link)throw new InputError('Use a valid Google Meet link.');entry.link=link;}
  }else{
   entry.kind=['release','research','recording','sop'].includes(String(b.kind))?String(b.kind):'research';
   if(b.link){const link=safeLabLink(b.link);if(!link)throw new InputError('Use a valid HTTPS or site resource link.');entry.link=link;}
  }
  await put(action==='meeting'?S.meeting:S.resource,entry.id,entry);
  if(action==='resource')await announceLabPublication('resource',entry);
 }else if(action==='archive'||action==='unarchive'){
  adminOnly(v.admin);const kind=labContentKind(b.kind);
  if(!kind||!labId(b.id))throw new InputError('Invalid Lab item.');
  const scope=contentScope(kind),e=await get<StoredEntry>(scope,b.id);
  if(!e||e.id!==b.id)throw new InputError('Not available.',404);
  if(action==='archive'){e.archivedAt=e.archivedAt||new Date().toISOString();}else{delete e.archivedAt;}
  await updateEntry(scope,e);
 }else if(action==='delete'){
  adminOnly(v.admin);const kind=labContentKind(b.kind);
  if(!kind||!labId(b.id)||b.confirm!==true)throw new InputError('Confirm deletion of a valid Lab item.');
  await deleteContent(v.admin,kind,b.id);
 }else if(action==='moderate'){
  adminOnly(v.admin);
  const kind=labContentKind(b.kind);
  if(!kind||!labId(b.id))throw new InputError('Invalid item.');
  const scope=contentScope(kind);
  const e=await get<StoredEntry>(scope,b.id);if(!e)throw new InputError('Not available.',404);
  const wasHidden=e.hidden;
  if(typeof b.hidden==='boolean')e.hidden=b.hidden;
  if(b.status!==undefined){if(!['open','planned','running','results','closed','resolved'].includes(String(b.status)))throw new InputError('Invalid status.');e.status=String(b.status);}
  await updateEntry(scope,e);
  if(wasHidden&&b.hidden===false&&(kind==='lesson'||kind==='resource'))await announceLabPublication(kind,e);
 }else throw new InputError('Unknown action.');
 return labView();
}

/** Group-chat reads use a small, independent payload and recheck membership each time.
 * Legacy discussion posts belong to General. No user IDs or emails leave this endpoint.
 */
export async function labChatView(room:LabRoom):Promise<LabChatView>{
 const v=await requireMember();
 const raw=await db.$queryRaw<Row[]>`SELECT key,value FROM "Kept" WHERE scope=${S.post}
   AND coalesce(value::jsonb->>'channel','general')=${room}
   AND coalesce(value::jsonb->>'archivedAt','')=''
   AND (${v.admin} OR coalesce(value::jsonb->>'hidden','false')<>'true')
   ORDER BY value::jsonb->>'createdAt' DESC,key DESC LIMIT 101`;
 const messages=raw.slice(0,100).flatMap(row=>{
   const e=decode<StoredEntry>(row);if(!e||!labId(e.id)||typeof e.body!=='string'||!Number.isFinite(Date.parse(e.createdAt)))return [];
   return [{id:e.id,body:e.body,author:e.author||'Lab member',createdAt:e.createdAt,mine:e.ownerId===v.user.id,hidden:Boolean(e.hidden)}];
 }).reverse();
 return {room,admin:v.admin,messages,more:raw.length>100};
}
export async function labChatAction(room:LabRoom,b:Record<string,unknown>){
 const v=await requireMember();
 if(!v.admin)await throttle(v.user.id);
 if(b.action==='send'){
  const entry:StoredEntry={id:randomUUID(),title:'Discussion',body:required(b.body,1800,'Message'),author:author(v.user,v.admin),ownerId:v.user.id,createdAt:new Date().toISOString(),channel:room};
  await put(S.post,entry.id,entry);
 }else if(b.action==='report'||b.action==='hide'||b.action==='restore'||b.action==='delete'||b.action==='archive'){
  if(!labId(b.id))throw new InputError('Invalid message.');
  const e=await get<StoredEntry>(S.post,b.id);
  if(!e||e.archivedAt||(e.channel??'general')!==room||e.hidden&&!v.admin)throw new InputError('Message unavailable.',404);
  if(b.action==='report'){
   if(e.hidden)throw new InputError('Message unavailable.',404);
   await put(S.report,e.id+':'+v.user.id,{entryId:e.id,kind:'post',at:new Date().toISOString()});
  }else if(b.action==='archive'){
   adminOnly(v.admin);e.archivedAt=new Date().toISOString();await updateEntry(S.post,e);
  }else if(b.action==='delete'){
   adminOnly(v.admin);if(b.confirm!==true)throw new InputError('Confirm deletion of the message.');await deleteContent(v.admin,'post',e.id);
  }else{
   adminOnly(v.admin);e.hidden=b.action==='hide';await updateEntry(S.post,e);
  }
 }else throw new InputError('Unknown chat action.');
 return labChatView(room);
}

/** Read the lesson and its discussion only after active Lab membership is checked. */
async function lessonForComments(id:string,admin:boolean){
 if(!labId(id))throw new InputError('Lesson unavailable.',404);
 const lesson=await get<StoredEntry>(S.lesson,id);
 if(!lesson||!isLabLesson(lesson)||!labContentVisible(lesson,admin))throw new InputError('Lesson unavailable.',404);
 return lesson;
}
export async function labLessonComments(id:string):Promise<LabLessonComments>{
 const v=await requireMember();
 await lessonForComments(id,v.admin);
 const raw=await db.$queryRaw<Row[]>`SELECT key,value FROM "Kept" WHERE scope=${S.comment} AND value::jsonb->>'lessonId'=${id}
   AND coalesce(value::jsonb->>'archivedAt','')=''
   AND (${v.admin} OR coalesce(value::jsonb->>'hidden','false')<>'true')
   ORDER BY value::jsonb->>'createdAt' DESC,key DESC LIMIT 101`;
 const comments=raw.slice(0,100).flatMap(row=>{
  const e=decode<StoredEntry>(row);if(!e||!labId(e.id)||e.lessonId!==id||typeof e.body!=='string'||!Number.isFinite(Date.parse(e.createdAt)))return [];
  return [{id:e.id,body:e.body,author:e.author||'Lab member',createdAt:e.createdAt,mine:e.ownerId===v.user.id,hidden:Boolean(e.hidden)}];
 }).reverse();
 return {lessonId:id,admin:v.admin,comments,more:raw.length>100};
}
export async function labLessonCommentAction(lessonId:string,b:Record<string,unknown>){
 const v=await requireMember();
 await lessonForComments(lessonId,v.admin);
 if(!v.admin)await throttle(v.user.id);
 if(b.action==='send'){
  const entry:StoredEntry={id:randomUUID(),title:'Lesson comment',body:required(b.body,1800,'Comment'),author:author(v.user,v.admin),ownerId:v.user.id,createdAt:new Date().toISOString(),lessonId};
  // Lock the parent while inserting. A lesson delete cannot leave an orphaned comment.
  const changed=await db.$executeRaw`INSERT INTO "Kept"(scope,key,value,"updatedAt")
    SELECT ${S.comment},${entry.id},${JSON.stringify(entry)},now()
    FROM "Kept" AS lesson WHERE lesson.scope=${S.lesson} AND lesson.key=${lessonId}
    AND coalesce(lesson.value::jsonb->>'archivedAt','')='' AND (${v.admin} OR coalesce(lesson.value::jsonb->>'hidden','false')<>'true') FOR SHARE`;
  if(!changed)throw new InputError('Lesson unavailable.',404);
 }else if(['report','hide','restore','archive','delete'].includes(String(b.action))){
  if(!labId(b.id))throw new InputError('Invalid comment.');
  const e=await get<StoredEntry>(S.comment,b.id);
  if(!e||e.lessonId!==lessonId||!labContentVisible(e,v.admin))throw new InputError('Comment unavailable.',404);
  if(b.action==='report'){
   if(e.hidden)throw new InputError('Comment unavailable.',404);
   await put(S.report,e.id+':'+v.user.id,{entryId:e.id,kind:'comment',at:new Date().toISOString()});
  }else{
   adminOnly(v.admin);
   if(b.action==='delete'){if(b.confirm!==true)throw new InputError('Confirm deletion.');await deleteContent(v.admin,'comment',e.id);}
   else{if(b.action==='archive')e.archivedAt=new Date().toISOString();else e.hidden=b.action==='hide';await updateEntry(S.comment,e);}
  }
 }else throw new InputError('Unknown comment action.');
 return labLessonComments(lessonId);
}
