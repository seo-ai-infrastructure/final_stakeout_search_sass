export const LAB_TITLE='Stakeout Search Intelligence Lab';
export type ReleaseMode='public'|'lab';
export type LabGrant={until:string;revoked?:boolean};
export const grantActive=(grant:LabGrant|null|undefined,now=Date.now())=>Boolean(grant&&!grant.revoked&&Number.isFinite(Date.parse(grant.until))&&Date.parse(grant.until)>now);
export function releaseAllowed(mode:ReleaseMode,admin:boolean,member:boolean){return mode==='public'||admin||member;}
export function safeLabLink(v:unknown,kind:'resource'|'meet'|'discord'|'discord-invite'='resource'):string|null{
 if(typeof v!=='string'||v.length>500)return null;
 const s=v.trim();
 if(kind==='resource'&&/^\/(?!\/)[a-zA-Z0-9_/-]+(?:\?[a-zA-Z0-9_=&%.-]+)?$/.test(s))return s;
 try{const u=new URL(s);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
 if(kind==='meet'&&(u.hostname!=='meet.google.com'||!/^\/[a-z0-9-]{3,60}$/i.test(u.pathname)))return null;
 if(kind==='discord'&&(u.hostname!=='discord.com'||!/^\/channels\/\d{15,22}\/\d{15,22}\/?$/.test(u.pathname)||u.search||u.hash))return null;
 if(kind==='discord-invite'&&(u.hostname!=='discord.gg'||!/^\/[a-zA-Z0-9-]{2,100}\/?$/.test(u.pathname)||u.search||u.hash))return null;
 return u.href;}catch{return null;}
}
export function labText(v:unknown,max:number){return typeof v==='string'?v.trim().replace(/\r\n/g,'\n').slice(0,max):'';}
export const labId=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
export type LabAttachment={filename:string;size:number;contentType:string;sha256:string};
export const LAB_ROOMS=[{id:'general',name:'General',description:'Mastermind questions and member conversation'},{id:'research',name:'Research & experiments',description:'Discuss evidence, hypotheses and results'},{id:'beta',name:'Beta tools & feedback',description:'Share testing observations and product questions'}] as const;
export type LabRoom=typeof LAB_ROOMS[number]['id'];
export function labRoom(v:unknown):LabRoom|null{return LAB_ROOMS.some(r=>r.id===v)?v as LabRoom:null;}
export type LabChatMessage={id:string;body:string;author:string;createdAt:string;mine:boolean;hidden:boolean};
export type LabChatView={room:LabRoom;admin:boolean;messages:LabChatMessage[];more:boolean};
export const LAB_CONTENT_KINDS=['post','idea','feedback','meeting','resource'] as const;
export type LabContentKind=typeof LAB_CONTENT_KINDS[number];
export function labContentKind(value:unknown):LabContentKind|null{return LAB_CONTENT_KINDS.some(k=>k===value)?value as LabContentKind:null;}
export type LabEntry={archivedAt?:string;channel?:LabRoom;file?:LabAttachment;id:string;title:string;body:string;author:string;createdAt:string;status?:string;hidden?:boolean;link?:string;startsAt?:string;duration?:number;kind?:string};
export function labContentVisible(entry:Pick<LabEntry,'hidden'|'archivedAt'>,admin:boolean){return !entry.archivedAt&&(admin||!entry.hidden);}
export type LabArchivedEntry={contentKind:LabContentKind;entry:LabEntry;votes?:number};
export type LabConfig={forecast:ReleaseMode;discordLink:string|null;discordInvite:string|null};
export const defaultLabConfig:LabConfig={forecast:'public',discordLink:null,discordInvite:null};
export type DiscordRequest={handle:string;status:'requested'|'approved'|'revoked';at:string};
export type LabView={
 admin:boolean;expiresAt:string|null;config:LabConfig;meetings:LabEntry[];resources:LabEntry[];posts:LabEntry[];
 ideas:(LabEntry&{votes:number;voted:boolean})[];feedback:LabEntry[];discord:DiscordRequest|null;
 management?:{archive:LabArchivedEntry[];archiveMore:boolean;members:{email:string;name:string|null;until:string;revoked:boolean;discord:DiscordRequest|null}[];paidSeats:{email:string;tier:string;paidAt:string}[];reports:{id:string;kind:string;entryId:string;at:string}[];discordRequests:{email:string;request:DiscordRequest}[]};
};
