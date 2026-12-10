import { conversationBranchEvidence, type BranchEvidence } from './conversationBranches';

/** Literal observations in an UNVERIFIED candidate, never an inferred recommendation. */
export function phraseKey(value:string){
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
export function literalMention(text:string,name:string):boolean {
  const phrase=phraseKey(name);
  return !!phrase&&(' '+phraseKey(text)+' ').includes(' '+phrase+' ');
}
export type CandidateObservation={pinId:string;turn:number;state:'READABLE_CANDIDATE'|'XML_REPLY'|'UNAVAILABLE';reason:string|null;readError?:'RECEIPT_READ_FAILED';sha256:string|null;mentions:(boolean|null)[]|null;branchEvidence?:BranchEvidence;finalXml?:{name:'conversation_final.xml';sha256:string;excerpt:string|null};openingMentions:boolean[]|null;links:{url:string;domain:string}[]|null};
/** Locate the whole match in original text, including NFKC-equivalent spellings. */
function mentionExcerpt(text:string,name:string):string|null {
  const limit=300;
  if(text.length<=limit)return text;
  const words=phraseKey(name).split(' ');
  const expression=new RegExp('(?<![\\p{L}\\p{N}])'+words.join('[^\\p{L}\\p{N}]+')+'(?![\\p{L}\\p{N}])','iu');
  const normalized=text.normalize('NFKC').toLowerCase();
  const match=expression.exec(normalized);
  if(!match)return null;
  let start=match.index, end=start+match[0].length;
  if(normalized.length!==text.length || text.normalize('NFKC')!==text) {
    // Both offsets refer to the normalized string. Map back to original graphemes
    // so ligatures and decomposed accents are quoted exactly as captured.
    let offset=0;
    for(const part of new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text)){
      const next=offset+part.segment.normalize('NFKC').toLowerCase().length;
      if(offset<=match.index && match.index<next)start=part.index;
      if(next>=match.index+match[0].length){end=part.index+part.segment.length;break;}
      offset=next;
    }
  }
  const hit=Array.from(text.slice(start,end));
  // Avoid returning a misleading partial name if the raw match itself exceeds the excerpt.
  if(hit.length>limit || !literalMention(hit.join(''),name))return null;
  const prefix=Array.from(text.slice(Math.max(0,start-limit*2),start));
  const suffix=Array.from(text.slice(end,end+limit*2));
  const remaining=limit-hit.length;
  const before=Math.min(prefix.length,Math.max(Math.min(80,remaining),remaining-suffix.length));
  return [...prefix.slice(prefix.length-before),...hit,...suffix.slice(0,remaining-before)].join('');
}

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
  const firstName = names.find((_,i)=>mentions[i]===true);
  const sample = firstName ? reply.passages.find(p=>literalMention(p,firstName))! : reply.passages[0];
  const excerpt = firstName ? mentionExcerpt(sample,firstName) : Array.from(sample).slice(0,300).join('');
  return {...base,state:'XML_REPLY',reason:null,mentions,finalXml:{...finalXml,excerpt},
    ...(/^[a-f0-9]{64}$/u.test(sha256) ? {branchEvidence:conversationBranchEvidence(reply.passages,names)} : {})};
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
