import { conversationBranchEvidence, type BranchEvidence } from './conversationBranches';
import type { FinalXmlReply } from './conversationFinalXml';
import { businessKey, sameBusinessName } from './locations';
import { nonProviderSection } from './conversationRank';

/** Literal observations in an UNVERIFIED candidate, never an inferred recommendation. */
export function phraseKey(value:string){
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
export function literalMention(text:string,name:string):boolean {
  const phrase=phraseKey(name);
  return !!phrase&&(' '+phraseKey(text)+' ').includes(' '+phrase+' ');
}
export type ObservedCompetitor={name:string;rank:number|null;source:'place_cards'|'ordered_list'|'mention';excerpt:string};
export type CandidateObservation={absenceReviewKey?:string;targetAbsenceVerified?:true;competitors?:ObservedCompetitor[];pinId:string;turn:number;state:'READABLE_CANDIDATE'|'XML_REPLY'|'UNAVAILABLE';reason:string|null;readError?:'RECEIPT_READ_FAILED';sha256:string|null;rank?:number;rankSource?:'ordered_list'|'place_cards';mentions:(boolean|null)[]|null;branchEvidence?:BranchEvidence;finalXml?:{name:'conversation_final.xml';sha256:string;excerpt:string|null};openingMentions:boolean[]|null;links:{url:string;domain:string}[]|null};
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

type ReplyEvidence = Pick<FinalXmlReply,'bounded'|'passages'|'orderedLists'|'placeCards'|'unrankedPlaceCards'|'linkedProviders'|'providerListNames'|'competitorPassages'>;
const companyEnding = /\b(?:LLC|L\.L\.C\.?|PLLC|Inc\.?|Incorporated|Ltd\.?|Corp\.?|Corporation)$/iu;
const tradeEnding = /\s+(?:Plumbing|Heating|HVAC|Roofing|Electric|Electricians?|Dentistry|Dental|Attorneys?|Law Firm|Insurance|Realty|Motors|Mechanical|Builders|Landscaping|Accounting|Veterinary Clinic|Auto Repair)$/iu;
const genericPrefix = /^(?:(?:residential|commercial|emergency|weekend|weekday|daytime|local|industrial|professional|general|standard|advanced|licensed|affordable|reliable|new|repair|water|heater|gas|electrical|drain|pipe|hot|leak|home|services?|installation|maintenance|supplies|equipment|24|hour|hours|and)\s*)+$/iu;

function strongProviderName(name:string):boolean {
  const legal=companyEnding.exec(name);
  if(legal && legal.index>0) return true;
  const trade=tradeEnding.exec(name);
  return !!trade && !genericPrefix.test(name.slice(0,trade.index)) && /[\p{Lu}\p{N}]/u.test(name.slice(0,trade.index));
}

// These frames require a named service provider as their object or subject. The name
// itself must also have a trade or legal ending, so a recommendation to buy a product
// or check opening hours does not turn that product or topic into a competitor.
const nameWords=String.raw`([\p{Lu}\d][\p{L}\p{M}\d'’&.-]*(?:[ ,]+(?:[\p{Lu}\d][\p{L}\p{M}\d'’&.-]*|&|and|or|of|the)){0,12})`;
const directRecommendation=new RegExp(String.raw`\b(?:(?:[Ii]|[Ww]e) (?:would )?recommend (?:calling|contacting|hiring|booking)|[Cc]ontact|[Cc]all|[Hh]ire|[Bb]ook an appointment with)\s+`+
  nameWords+String.raw`(?=\s+(?:for|to|at|about|if|because)\b|[.!?]?(?:$|\s*$))`,'gu');
const providerSubject=new RegExp('^'+nameWords+String.raw`\s+(?:offers?|provides?|serves?|specializes? in|can handle|can service|accepts? appointments?)\b`,'u');
const attributedSource = /https?:\/\/|\b(?:according to|rated .+ out of 5|reviewers? (?:say|said|wrote|reports?)|(?:customer|client|user) (?:says?|said|wrote)|(?:one|a|the|customer|client|user) (?:review|testimonial)\b)|^(?:sources?|citations?|reviews?|testimonial|user comment)\s*[:–—]|^["“‘].+["”’][.!?]?$/iu;

function narrativePassages(reply:ReplyEvidence):string[] {
  const prose:string[]=[];
  const linked=new Set(reply.linkedProviders?.map(row=>row.quote));
  for(const block of reply.competitorPassages ?? reply.passages) {
    if(linked.has(block)) continue;
    for(const line of block.split(/\r\n?|\n/u)) {
      if(nonProviderSection.test(line.trim())) break;
      if(/^(?:\s*(?:#?\d+[.)]|#\d+|\(\d+\))\s|\s*https?:)/iu.test(line)) continue;
      for(const sentence of line.split(/(?<=[.!?])\s+(?=\p{Lu})/u)) {
        if(!attributedSource.test(sentence.trim())) prose.push(sentence.trim());
      }
    }
  }
  return prose;
}

function namedProvidersInProse(reply:ReplyEvidence):string[] {
  const names:string[]=[];
  for(const sentence of narrativePassages(reply)) {
    const matches=[...sentence.matchAll(directRecommendation),providerSubject.exec(sentence)];
    for(const match of matches) {
      const name=match?.[1]?.replace(/[.!?]$/u,'');
      if(!name) continue;
      const members=name.split(/\s*,(?!\s*(?:L\.?L\.?C|PLLC|Inc|Incorporated|Ltd|Corp|Corporation)\b)\s*(?:(?:and|or)\s+)?|\s+(?:and|or|&)\s+/iu);
      if(members.length>1 && members.every(strongProviderName)) names.push(...members);
      else if(strongProviderName(name)) names.push(name);
    }
  }
  return names;
}

/** Only native provider identities, scoped to submitted replies from the same point and receipt. */
export function knownConversationProviders(replies:ReplyEvidence[],target:string):string[] {
  const known=new Set<string>(target ? [target] : []);
  for(const reply of replies) {
    if(!reply.bounded) continue;
    for(const {name} of [...(reply.placeCards ?? []),...(reply.unrankedPlaceCards ?? []),...(reply.linkedProviders ?? [])]) known.add(name);
    for(const name of [...(reply.providerListNames ?? []),...namedProvidersInProse(reply)]) known.add(name);
  }
  const keys=new Set(Array.from(known,businessKey));
  for(const reply of replies) {
    if(!reply.bounded) continue;
    for(const list of reply.orderedLists ?? []) {
      // A syntactically valid numbered list could also describe materials or services.
      if(list.some(({name})=>keys.has(businessKey(name))) || list.every(({name})=>strongProviderName(name)))
        for(const {name} of list) known.add(name);
    }
  }
  return [...known];
}

function observedCompetitors(reply:ReplyEvidence,target:string,known:string[]):ObservedCompetitor[] {
  const competitors:ObservedCompetitor[]=[];
  const knownKeys=new Set(known.map(businessKey));
  function observe(name:string,quote:string,rank:number|null,source:ObservedCompetitor['source']) {
    if(sameBusinessName(name,target)) return;
    const existing=competitors.find(row=>sameBusinessName(row.name,name));
    if(existing) {
      // Ranked sources run first. A conflicting position keeps only the name and receipt.
      if(rank!==null && existing.rank!==rank) {existing.rank=null;existing.source='mention';}
      return;
    }
    const excerpt=mentionExcerpt(quote,name);
    if(excerpt) competitors.push({name,rank,source,excerpt});
  }
  for(const list of reply.orderedLists ?? []) {
    if(list.every(entry=>knownKeys.has(businessKey(entry.name))))
      for(const entry of list) observe(entry.name,entry.quote,entry.position,'ordered_list');
  }
  for(const entry of reply.placeCards ?? []) observe(entry.name,entry.quote,entry.position,'place_cards');
  for(const {name,quote} of reply.unrankedPlaceCards ?? []) observe(name,quote,null,'mention');
  for(const {name,quote} of reply.linkedProviders ?? []) {
    observe(name,quote,null,'mention');
  }

  // Earlier turns identify a business, never its presence or rank in this turn. Longer
  // names claim their own span so "Harbor Heating North" cannot also establish "Harbor Heating".
  const names=known.map(name=>({name,words:phraseKey(name)})).filter(item=>!!item.words)
    .sort((a,b)=>b.words.length-a.words.length);
  for(const passage of narrativePassages(reply)) {
    const surface=passage.normalize('NFKC');
    const tokens=[...surface.matchAll(/[\p{L}\p{N}]+/gu)];
    if(tokens.length<3) continue;
    const body=' '+tokens.map(token=>token[0].toLowerCase()).join(' ')+' ';
    const continuesName=new Set<number>();
    let offset=0;
    for(const [i,token] of tokens.entries()) {
      offset+=token[0].toLowerCase().length+1;
      const next=tokens[i+1];
      if(next && /^\p{Lu}/u.test(next[0]) && /^\s+$/u.test(surface.slice(token.index!+token[0].length,next.index)))
        continuesName.add(offset);
    }
    const ranges:{start:number;end:number}[]=[];
    const hits:{start:number;name:string}[]=[];
    for(const {name,words} of names) {
      const needle=' '+words+' ';
      for(let offset=0;offset<body.length;) {
        const start=body.indexOf(needle,offset);
        if(start<0) break;
        const end=start+needle.length-1;
        offset=end;
        if(ranges.some(span=>span.start<end && start<span.end)) continue;
        ranges.push({start,end});
        // An unrecognised longer, capitalised name is also ambiguous.
        if(words===body.trim()) continue; // standalone heading or label
        if(!continuesName.has(end)) hits.push({start,name});
      }
    }
    for(const hit of hits.sort((a,b)=>a.start-b.start)) observe(hit.name,passage,null,'mention');
  }
  return competitors.sort((a,b)=>(a.rank ?? Infinity)-(b.rank ?? Infinity));
}

/**
 * Report only literal positives in a scoped reply. Other mentions remain unknown
 * because Android may unmount parts of an earlier answer in the final hierarchy.
 */
export function observeFinalXmlReply(
  pinId:string, turn:number, submitted:{submittedAt:string|null;exactPromptMatch:boolean|null}|undefined,
  reply:ReplyEvidence, sha256:string, names:string[], knownProviders?:string[],
): CandidateObservation {
  const finalXml: NonNullable<CandidateObservation['finalXml']> = {name:'conversation_final.xml',sha256,excerpt:null};
  const base = {pinId,turn,sha256,finalXml,openingMentions:null,links:null};
  if (!submitted?.submittedAt || submitted.exactPromptMatch!==true || !reply.bounded)
    return {...base,state:'UNAVAILABLE',reason:'No attributable reply text in the final XML',mentions:null};
  const mentions = names.map(name => reply.passages.some(passage => literalMention(passage,name)) ? true : null);
  const verified = /^[a-f0-9]{64}$/u.test(sha256);
  const target = phraseKey(names[0] ?? '');
  const entries = verified && target ? (reply.orderedLists ?? []).flat().filter(entry=>phraseKey(entry.name)===target) : [];
  const cards = verified && target ? (reply.placeCards ?? []).filter(entry=>phraseKey(entry.name)===target) : [];
  const unambiguous = entries.length<=1 && cards.length<=1 && (!entries.length || !cards.length || entries[0].position===cards[0].position);
  const ranked = unambiguous ? entries[0] ?? cards[0] : null;
  const rankSource = entries.length ? 'ordered_list' as const : 'place_cards' as const;
  if(cards.length || entries.length) mentions[0]=true;
  const competitors=verified ? observedCompetitors(reply,names[0] ?? '',knownProviders ?? knownConversationProviders([reply],names[0] ?? '')) : undefined;
  if(!reply.passages.length && !competitors?.length && !ranked && !cards.length && !entries.length)
    return {...base,state:'UNAVAILABLE',reason:'No attributable reply text in the final XML',mentions:null};
  const firstName = names.find((_,i)=>mentions[i]===true);
  const sample = ranked?.quote ?? cards[0]?.quote ?? entries[0]?.quote ??
    (firstName ? reply.passages.find(p=>literalMention(p,firstName)) : undefined) ?? reply.passages[0] ?? competitors?.[0]?.excerpt ?? '';
  const excerpt = firstName ? mentionExcerpt(sample,firstName) : Array.from(sample).slice(0,300).join('');
  return {...base,state:'XML_REPLY',reason:null,mentions,...(ranked ? {rank:ranked.position,rankSource} : {}),finalXml:{...finalXml,excerpt},
    ...(competitors && (competitors.length || (reply.competitorPassages ?? reply.passages).length || reply.unrankedPlaceCards?.length || cards.length || entries.length) ? {competitors} : {}),
    ...(verified ? {branchEvidence:conversationBranchEvidence(reply.passages,names)} : {})};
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
