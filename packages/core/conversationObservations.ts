/** Literal observations in an UNVERIFIED candidate, never an inferred recommendation. */
export function phraseKey(value:string){
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
export function literalMention(text:string,name:string):boolean {
  const phrase=phraseKey(name);
  return !!phrase&&(' '+phraseKey(text)+' ').includes(' '+phrase+' ');
}
export type CandidateObservation={pinId:string;turn:number;state:'READABLE_CANDIDATE'|'XML_REPLY'|'UNAVAILABLE';reason:string|null;sha256:string|null;mentions:(boolean|null)[]|null;finalXml?:{name:'conversation_final.xml';sha256:string;excerpt:string|null};openingMentions:boolean[]|null;links:{url:string;domain:string}[]|null};
/**
 * Report only literal positives in a scoped reply. Other mentions remain unknown
 * because Android may unmount parts of an earlier answer in the final hierarchy.
 */
export function observeFinalXmlReply(
  pinId:string, turn:number, submitted:{submittedAt:string|null;exactPromptMatch:boolean|null}|undefined,
  reply:{bounded:boolean;passages:string[]}, sha256:string, names:string[],
): CandidateObservation {
  const finalXml: NonNullable<CandidateObservation['finalXml']> = {name:'conversation_final.xml',sha256,excerpt:null};
  const base = {pinId,turn,sha256,finalXml,openingMentions:null,links:null};
  if (!submitted?.submittedAt || submitted.exactPromptMatch!==true || !reply.bounded || !reply.passages.length)
    return {...base,state:'UNAVAILABLE',reason:'No attributable reply text in the final XML',mentions:null};
  const mentions = names.map(name => reply.passages.some(passage => literalMention(passage,name)) ? true : null);
  const sample = reply.passages.find(passage => literalMention(passage,names[0])) ?? reply.passages[0];
  return {...base,state:'XML_REPLY',reason:null,mentions,finalXml:{...finalXml,excerpt:Array.from(sample).slice(0,300).join('')}};
}
export function analyzeCandidate(text:string,names:string[]){
  // The opening passage is precisely 240 Unicode characters, not an assumed sentence boundary.
  const opening=Array.from(text).slice(0,240).join('');
  const links=new Map<string,{url:string;domain:string}>();
  for(const hit of text.matchAll(/https?:\/\/[^\s<>"\u0000-\u001f]+/giu)){
    if(links.size>=100)break;
    try{
      const url=new URL(hit[0].replace(/[.,;:!?)}\]]+$/u,''));
      if(!/^https?:$/.test(url.protocol)||url.username||url.password||!url.hostname.includes('.'))continue;
      // Strip query strings and fragments: the report is a literal link ledger, not a
      // redirect decoder or an asserted citation. Avoid logging potentially identifying tokens.
      const domain=url.hostname.toLowerCase().replace(/^www\./,'');
      const normalized=url.origin+url.pathname;
      if(normalized.length<=2048)links.set(normalized,{url:normalized,domain});
    }catch{/* malformed links do not become citations */}
  }
  return {mentions:names.map(n=>literalMention(text,n)),openingMentions:names.map(n=>literalMention(opening,n)),links:[...links.values()]};
}
export function aggregateObservations(observations:CandidateObservation[],nameIndex:number){
  const byTurn=Array.from({length:4},(_,i)=>{
    const rows=observations.filter(r=>r.turn===i+1&&r.state==='READABLE_CANDIDATE'&&typeof r.mentions?.[nameIndex]==='boolean');
    const seen=rows.filter(r=>r.mentions?.[nameIndex]===true).length;
    return {turn:i+1,readable:rows.length,seen,rate:rows.length?seen/rows.length:null,opening:rows.filter(r=>r.openingMentions?.[nameIndex]===true).length};
  });
  const ids=[...new Set(observations.map(r=>r.pinId))];
  const full=ids.map(id=>Array.from({length:4},(_,i)=>observations.find(r=>r.pinId===id&&r.turn===i+1&&r.state==='READABLE_CANDIDATE')?.mentions?.[nameIndex])).filter(v=>v.every(x=>typeof x==='boolean'));
  const initial=full.filter(v=>v[0]===true);
  const retained=initial.filter(v=>v.every(x=>x===true)).length;
  const initiallyAbsent=full.filter(v=>v[0]===false);
  const late=initiallyAbsent.filter(v=>v.slice(1).some(x=>x===true)).length;
  return {byTurn,full:full.length,retained,initial:initial.length,retention:initial.length?retained/initial.length:null,late,initiallyAbsent:initiallyAbsent.length,lateRate:initiallyAbsent.length?late/initiallyAbsent.length:null};
}
