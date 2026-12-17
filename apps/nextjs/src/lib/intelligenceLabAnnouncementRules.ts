export function discordWebhookURL(value:unknown):URL|null{
 if(typeof value!=='string')return null;
 try{const u=new URL(value.trim());if(u.protocol!=='https:'||u.hostname!=='discord.com'||u.username||u.password||u.port||u.hash||u.search||!/^\/api\/webhooks\/\d{15,22}\/[A-Za-z0-9_-]{20,200}$/.test(u.pathname))return null;u.searchParams.set('wait','true');return u;}catch{return null;}
}
export function publicationEligible(kind:'lesson'|'resource',entry:{hidden?:boolean;archivedAt?:string;youtubeId?:string|null}){return !entry.hidden&&!entry.archivedAt&&(kind==='resource'||Boolean(entry.youtubeId));}
export function publicationPayload(kind:'lesson'|'resource',title:string,collection?:string){
 // No raw media links, customer evidence, resource bodies, pings or secrets.
 return {username:'Stakeout Intelligence Lab',allowed_mentions:{parse:[]},embeds:[{title:kind==='lesson'?'New video lesson':'New Vault resource',description:title.slice(0,120),color:0xde2529,...(kind==='lesson'&&collection?{fields:[{name:'Collection',value:collection.slice(0,100)}]}:{}),url:'https://www.stakeoutsearch.com/intelligence-lab',footer:{text:'Active Lab members · Sign in to access'}}]};
}
