import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { parseCard } from './serpEvidence';
import { nonProviderSection, numberMarker, orderedReplyLists, type OrderedReplyEntry } from './conversationRank';

/** A final Android hierarchy can contain earlier replies, including offscreen text. */
export type LinkedProvider = {name:string; quote:string};
export type FinalXmlReply = { matched: boolean; bounded: boolean; latest: boolean; passages: string[]; openingBeforeList?: {text:string; listNames:string[]; entities?:string[]}; orderedLists?: OrderedReplyEntry[][]; placeCards?: OrderedReplyEntry[]; unrankedPlaceCards?: LinkedProvider[]; linkedProviders?: LinkedProvider[]; providerListNames?: string[]; competitorPassages?: string[] };
export const FINAL_XML_BYTE_LIMIT = 4 * 1024 * 1024;
const google = 'com.google.android.googlequicksearchbox';
const numberedLabel=/^(?:#?[1-9]\d*[.)]|#[1-9]\d*|\([1-9]\d*\))(?=\s|$)/u;
const parser = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: '@', trimValues: false,
  parseAttributeValue: false, htmlEntities: true, maxNestedTags: 160, isArray: (tag: string) => tag === 'node',
});
type AndroidNode = { node?: AndroidNode[]; [attribute: `@${string}`]: string | undefined };
type PlaceSignal = {kind:'map';prompt:string} | {kind:'expand'|'ambiguous'} | {kind:'card';name:string;quote:string};
type Item = {leadParagraph?:{text:string;entities:string[]}; bulletNames?:string[]; place?:PlaceSignal; position: number; boundary?: 'reply' | 'end' | 'ambiguous'; prompt?: string; body?: string; linkedProviders?: string[]; prose?: boolean; pending?: boolean; rankStop?:boolean; rankText?: {group:AndroidNode[]; index:number; text:string} };
const key = (value: string) => value.normalize('NFC').replace(/\s+/gu,' ').trim().toLowerCase();
const role = /^(ai mode reply for |more options for response:\s*)(.+)$/iu;
const pendingStatus = /^(?:(?:loading|generating(?: (?:a |your )?(?:answer|response))?|thinking|searching|still working)(?:[.\s…]*)|something went wrong[.!]?(?: (?:please )?try again[.!]?)?|couldn.t generate (?:a |an )?(?:response|answer)[.!]?)$/iu;
const excludedControl = /^(?:ai mode conversation:|you asked:|ask a follow.up|ask anything$|(?:copy|share|listen|good response|bad response|show more|sources|learn more|try again|check appointments for me|check availability for me|directions|call|website|reviews|menu|more options|ai responses may include mistakes[.]?)$)/iu;

// Google can split a single sentence into sibling text nodes and entity buttons.
// Require the introductory phrase, separators and end punctuation before treating
// any button label as answer text. Standalone controls never establish a mention.
const listIntro = /\p{L}.*\(\s*(?:such as|including|for example|e\.g\.?,?)\s+$/iu;
// Contactable provider choices are businesses. A linked list of repairs, places or products is not.
const providerNouns = /\b(?:business(?:es)?|compan(?:y|ies)|providers?|contractors?|plumbers?|lawyers?|attorneys?|firms?|agenc(?:y|ies)|technicians?|practices?|clinics?|professionals?|shops?|restaurants?|dealerships?|vendors?|specialists?)\b/iu;
const providerHeading = new RegExp(
  String.raw`^(?:(?:here (?:are|is)|these are|i recommend|you (?:can|could|may) (?:contact|try|call|hire|book|(?:request|get) (?:quotes|estimates) from)|call|contact|consider|choose)\s+)?`+
  String.raw`(?:(?:top(?:[- ]rated)?|highly[- ]rated|recommended|reputable|local|nearby|available|best|trusted|several|some|other|the|following|a|an|\d{1,2})\s+)*`+
  providerNouns.source+String.raw`(?:\(s\))?(?:\s+(?:in|near|around)\s+[^.?!:]{1,60})?\s*:?$`,'iu');
const selectProvider = new RegExp(String.raw`^which\s+`+providerNouns.source+
  String.raw`(?:\(s\))?\s+from (?:this|the) list\b.{0,55}\b(?:contact|call|hire|book)\s*$`,'iu');
const listSeparator = /^\s*(?:,\s*(?:(?:and|or)\s+)?|(?:and|or)\s+)$/iu;
const listEnd = /^\s*\)[.!?]?\s*$/u;
const actionLabel = /^(?:call|dial|visit|navigate|directions|book|open|show|see|view|read|share|copy|check|source|review|menu|more options)\b|\b(?:reviews?|ratings?|sources?|directions|menu|website|more options|call now)\b/iu;
const inputResource = /(?:^|[/:_])(?:composer|search_box|clipboard|keyboard|user_message|user_query|query_input)(?:$|_)/i;
const controlResource = /(?:^|[/:_])(?:sources?|reviews?|menu|action_row)(?:$|_)/i;
const namedAction = /^(?:(?:reviews?|sources?|menu|options|directions|website) (?:for|from|of|to) |(?:call|dial|see reviews for|read reviews for|view menu for) )/iu;

function inlineFragment(node:AndroidNode|undefined, button=false): string|null {
  if (!node || node['@package']!==google || node['@resource-id'] || node.node?.length ||
      node['@editable']==='true' || node['@password']==='true') return null;
  const cls=node['@class'];
  if (button ? cls!=='android.widget.Button' : cls!=='android.widget.TextView' && cls!=='android.view.View') return null;
  const text=node['@text'], desc=node['@content-desc'];
  if (text?.trim() && desc?.trim() && key(text)!==key(desc)) return null;
  const label=text?.trim()?text:desc;
  if (!label?.trim() || role.test(key(label)) || pendingStatus.test(label.trim()) || excludedControl.test(label.trim())) return null;
  if (button && (label.length>120 || !/^[\p{L}\p{N}][\p{L}\p{N}\p{M}\s&'’.,()–—-]*$/u.test(label.trim()) ||
      actionLabel.test(label.trim()))) return null;
  return label;
}

function inlineEntitySentence(siblings:AndroidNode[], start:number): {body:string; next:number; linkedProviders?:string[]}|null {
  let i=start;
  let body=inlineFragment(siblings[i]);
  if (!body) return null;
  if (!listIntro.test(body)) {
    // A bold lead-in can be its own View. The following leading space ties it
    // to the same sentence, without joining neighboring complete paragraphs.
    const continuation=inlineFragment(siblings[i+1]);
    if (!continuation || !/^\s/u.test(continuation) || !listIntro.test(continuation) ||
        /[.!?:;]\s*$/u.test(body)) return null;
    body+=continuation;
    i++;
  }
  const lead=body.replace(/\(\s*(?:such as|including|for example|e\.g\.?,?)\s+$/iu,'').trim();
  const providers=providerHeading.test(lead) || selectProvider.test(lead);
  const names:string[]=[];
  while (++i<siblings.length) {
    const name=inlineFragment(siblings[i],true);
    const after=inlineFragment(siblings[i+1]);
    if (!name || !after) return null;
    if(providers) names.push(name.trim());
    body+=name+after;
    i++;
    if (listEnd.test(after)) return {body:body.trim(),next:i+1,...(names.length?{linkedProviders:names}:{})};
    if (!listSeparator.test(after)) return null;
  }
  return null;
}

// A styled word in a Google paragraph is commonly exposed as a View between
// TextViews. Their raw labels include the actual separating spaces. Join only
// neighboring passive leaves in that same paragraph and never supply a space.
function styledParagraph(siblings:AndroidNode[], start:number, configured:string[]): {body:string;next:number}|null {
  const parts:string[]=[];
  for (let i=start; i<siblings.length; i++) {
    const node=siblings[i];
    if (node['@clickable']==='true' || node['@long-clickable']==='true') break;
    const text=inlineFragment(node);
    if (text===null || configured.includes(key(text))) break;
    const previous=parts.at(-1);
    if (previous!==undefined && (
      /[.!?:;]\s*$/u.test(previous) || /[\r\n]\s*$/u.test(previous) || /^\s*[\r\n]/u.test(text)
      || !(/[\t \u00a0]$/u.test(previous) || /^[\t \u00a0,.)?!]/u.test(text))
    )) break;
    // Leave the first word of a linked business list for the entity reader,
    // even when a bullet or inline styling precedes it in the same paragraph.
    if (i>start && inlineEntitySentence(siblings,i)) break;
    parts.push(text);
  }
  return parts.length>1 ? {body:parts.join('').trim(),next:start+parts.length} : null;
}

// Android can expose one numbered entry as separate ordinal and entity leaves. Restrict
// reconstruction to one native paragraph; a nearby card, button, or standalone index
// cannot by itself establish an ordered position.
function rankLabel(node:AndroidNode):string|null {
  if(node['@package']!==google || node['@resource-id'] || node['@clickable']==='true' ||
     node['@long-clickable']==='true' || node['@editable']==='true' || node['@password']==='true') return null;
  if(!node.node?.length) return inlineFragment(node);
  if(node['@class']!=='android.view.View' || node['@text']?.trim() || node['@content-desc']?.trim()) return null;
  const children=node.node;
  if(children.length===1) return inlineFragment(children[0]);
  const ordinal=inlineFragment(children[0]);
  if(!ordinal || !numberMarker.test(ordinal)) return null;
  const name=inlineFragment(children[1],children[1]['@class']==='android.widget.Button');
  if(!name) return null;
  const tail=children.slice(2).map(child=>inlineFragment(child));
  if(tail.some(part=>part===null) || tail.length && !/^\s*[:–—-]/u.test(tail[0]!)) return null;
  const separator=/\s$/u.test(ordinal)||/^\s/u.test(name) ? '' : ' ';
  return ordinal+separator+name+tail.join('');
}

function placeSignal(node:AndroidNode, labels:string[]):PlaceSignal|undefined {
  const label=labels[0]?.trim(), cls=node['@class'];
  if(!label) return;
  if(labels.some(value=>key(value)!==key(label))) {
    return cls==='android.widget.Button' && labels.some(value=>/\bRated .+ out of 5/iu.test(value)) ? {kind:'ambiguous'} : undefined;
  }
  if(cls==='android.view.View' && /^Map of /iu.test(label)) return {kind:'map',prompt:key(label.slice(7))};
  if(cls!=='android.widget.Button') return;
  if(key(label)==='expand map') return {kind:'expand'};
  if(/\b(?:not yet rated|no reviews(?: yet)?)\b/iu.test(label)) return {kind:'ambiguous'};
  if(!/\sRated [\d.]+ out of 5/iu.test(label)) return;
  // Place cards have a category after the review count. A source link, map marker,
  // inline entity or a paragraph quoting a star rating is not a business card.
  const card=parseCard(label);
  if(node['@clickable']!=='true' || node['@resource-id'] || node.node?.length || !card ||
     !/\sRated [0-5](?:\.\d+)? out of 5, (?:\d+(?:,\d{3})*|\d+(?:\.\d+)?K) reviews?\.\s*[·‧]\s*\p{L}/u.test(label)) return {kind:'ambiguous'};
  return {kind:'card',name:card.name,quote:label};
}

/** Native card order is distinct from an explicit numbered line and from Google star ratings. */
function placeCardOrder(scope:Item[],prompt:string):Pick<FinalXmlReply,'placeCards'|'unrankedPlaceCards'> {
  const signals:PlaceSignal[]=[];
  for(const item of scope) {
    if(item.rankStop) break;
    if(item.place) signals.push(item.place);
  }
  if(signals.length<3 || signals[0].kind!=='map' || signals[0].prompt!==prompt || signals[1].kind!=='expand') return {};
  const cards:OrderedReplyEntry[]=[];
  const seen=new Set<string>();
  let ambiguous=false;
  for(const signal of signals.slice(2)) {
    if(signal.kind!=='card') {
      ambiguous=true;
      if(signal.kind==='map' || signal.kind==='expand') break;
      continue;
    }
    if(seen.has(key(signal.name))) {ambiguous=true;continue;}
    seen.add(key(signal.name));
    cards.push({position:cards.length+1,name:signal.name,quote:signal.quote});
  }
  if(!cards.length) return {};
  return ambiguous ? {unrankedPlaceCards:cards.map(({name,quote})=>({name,quote}))} : {placeCards:cards};
}

// Google renders linked providers as a Button, sometimes inside a passive View. A contiguous
// native paragraph preserves actual spaces and punctuation; never concatenate separate blocks.
function linkedLead(node:AndroidNode):Item['leadParagraph'] {
  if (node['@class']!=='android.view.View' || node['@resource-id'] || node['@clickable']==='true' ||
      node['@text'] || node['@content-desc'] || !node.node?.length) return;
  const parts:string[]=[], entities:string[]=[];
  const fragments=node.node.flatMap(child=>{
    // A highlighted inline span can have extra presentation-only View wrappers.
    // Only open the span if its native boundaries are explicit.
    let span=child;
    while (span['@package']===google && span['@class']==='android.view.View' && !span['@resource-id'] &&
        !span['@text'] && !span['@content-desc'] && span['@clickable']!=='true' && span['@long-clickable']!=='true' && span.node?.length) {
      const sub=span.node;
      if (inlineFragment(sub[0])==='[Highlight start]' && inlineFragment(sub.at(-1))==='[Highlight end]') return sub;
      if (sub.length!==1) break;
      span=sub[0];
    }
    return [child];
  });
  for (const child of fragments) {
    let leaf=child;
    if (!child['@resource-id'] && !child['@text'] && !child['@content-desc'] && child['@class']==='android.view.View' &&
        child['@clickable']!=='true' && child.node?.length===1) leaf=child.node[0];
    if (leaf['@package']!==google || leaf.node?.length || leaf['@resource-id']) return;
    const label=leaf['@text'] || leaf['@content-desc'] || '';
    if (/^\[Highlight (?:start|end)\]$/u.test(label)) continue;
    const isButton=leaf['@class']==='android.widget.Button';
    if (isButton && /^Related results$/iu.test(label)) break;
    const fragment=inlineFragment(leaf,isButton);
    if (!fragment || (!isButton && leaf['@clickable']==='true')) return;
    if (isButton) entities.push(fragment.trim());
    parts.push(fragment);
  }
  if (entities.length && parts.length>entities.length) return {text:parts.join('').trim(),entities};
}

function bulletListNames(node:AndroidNode):string[]|undefined {
  if (node['@class']!=='android.widget.ListView') return;
  const names:string[]=[];
  for(const child of node.node ?? []) {
    if (!child.node?.length) continue;
    const [bullet,heading]=child.node;
    if (!/^[•●]$/u.test(inlineFragment(bullet)?.trim() ?? '')) return;
    const name=inlineFragment(heading)?.trim();
    if (!name || name.length>160 || /[:!?]$/u.test(name)) return;
    names.push(name);
  }
  return names.length>=2 ? names : undefined;
}

/** Preserve the opening answer paragraph only when the same native reply also exposes
 * a business-list boundary. Card labels and paragraphs below the list cannot qualify. */
function openingBeforeList(scope:Item[], result:FinalXmlReply):FinalXmlReply['openingBeforeList'] {
  const firstRow = result.orderedLists?.[0]?.[0].quote;
  const cards = result.placeCards ?? result.unrankedPlaceCards;
  const lead:string[] = [];
  let paragraph:Item['leadParagraph'];
  let reachedMap=false;
  const resultFor=(listNames:string[])=>{
    if (paragraph) return {text:paragraph.text,listNames,entities:paragraph.entities};
    return lead.length ? {text:lead.join(' '),listNames} : undefined;
  };
  for (const item of scope) {
    if (item.rankStop || item.pending) return;
    if (item.leadParagraph && !reachedMap && !paragraph && !lead.length) paragraph=item.leadParagraph;
    if (item.bulletNames && paragraph) {
      const entities=paragraph.entities;
      const linkedMembers=item.bulletNames.filter(name=>entities.some(entity=>key(entity)===key(name)));
      if (new Set(linkedMembers).size>=2) return resultFor(linkedMembers);
    }
    if (item.place?.kind === 'map' || item.place?.kind === 'card') {
      if (cards?.length) return resultFor(cards.map(card=>card.name));
      // Some maps have no numbered cards; their native bulleted business list follows the map.
      reachedMap=true;
    }
    if (item.rankText) {
      const lines = item.rankText.text.split(/\r\n?|\n/u);
      const start = lines.findIndex(line=>numberedLabel.test(line.trim()));
      if (start >= 0) {
        if (!firstRow || lines[start].trim()!==firstRow.trim()) return;
        const prefix = lines.slice(0,start).join(' ').trim();
        const text = [...lead,prefix].join(' ').trim();
        const listNames=result.orderedLists![0].map(row=>row.name);
        return paragraph ? resultFor(listNames) : text ? {text,listNames} : undefined;
      }
    }
    if (!reachedMap && lead.length<2 && item.prose && item.body && lead.at(-1)!==item.body &&
        item.body!=='Get availability and pricing from local businesses, then book the right fit' &&
        item.body!=='To get more features, update your settings') lead.push(item.body);
  }
}

function replyItems(nodes: AndroidNode[], configured: string[]): Item[] {
  const elements: Item[] = [];
  const stack = [{siblings:nodes,index:0,paragraph:false,rankable:true,inMap:false,answerProse:true,numberedSibling:false}];
  while (stack.length) {
    const frame=stack[stack.length-1];
    if (frame.index>=frame.siblings.length) { stack.pop(); continue; }
    const index=frame.index++, node=frame.siblings[index], cls=node['@class']??'';
    const resource=node['@resource-id']??'';
    if (node['@password'] === 'true' || node['@editable'] === 'true' || /EditText|AutoCompleteTextView|Toolbar/.test(cls) ||
        inputResource.test(resource)) continue;
    const labels = [node['@text'], node['@content-desc']].filter((v): v is string => !!v?.trim());
    const position = elements.length;
    const native=node['@package']===google;
    const roles = native ? [...new Set(labels.map(key))].map(label => role.exec(label)).filter(match => match !== null) : [];
    const passiveHeading=(cls==='android.widget.TextView' || cls==='android.view.View') && node['@clickable']!=='true';
    if (!roles.length && native && passiveHeading && labels.some(label=>nonProviderSection.test(label.trim())))
      elements.push({position,rankStop:true});
    if (!roles.length && (controlResource.test(resource) || labels.some(label => excludedControl.test(label.trim())) ||
        ((node.node?.length || node['@clickable']==='true') && labels.some(label => namedAction.test(label.trim()))))) continue;
    if(native && frame.answerProse && !frame.inMap && !roles.length) {
      const leadParagraph=linkedLead(node);
      const bulletNames=bulletListNames(node);
      if(leadParagraph || bulletNames) elements.push({position:elements.length,leadParagraph,bulletNames});
    }
    const place=native && !roles.length ? placeSignal(node,labels) : undefined;
    if(place && (!frame.inMap || place.kind==='expand' || place.kind==='map')) elements.push({position:elements.length,place});
    const text=frame.rankable && !roles.length ? rankLabel(node) : null;
    if(roles.length) frame.numberedSibling=false;
    if(text && /(?:^|[\r\n])(?:#?\d|\(\d)/u.test(text) && !configured.includes(key(text))) {
      elements.push({position:elements.length,rankText:{group:frame.siblings,index,text}});
    }
    // A button can also repeat its label in descendant text nodes.
    if (node.node?.length && cls!=='android.widget.Button') stack.push({siblings:node.node,index:0,
      paragraph:native && cls==='android.view.View' && !resource && node['@clickable']!=='true',
      inMap:frame.inMap || place?.kind==='map',numberedSibling:false,
      answerProse:frame.answerProse && node['@clickable']!=='true' && node['@long-clickable']!=='true',
      rankable:frame.rankable && !frame.numberedSibling && !text && !place && native &&
        !labels.some(label=>numberedLabel.test(label)) && node['@clickable']!=='true'});
    // A nested list underneath a numbered heading describes that entry. Its local
    // numbering cannot establish a position in the turn's overall recommendations.
    if(text && numberedLabel.test(text)) frame.numberedSibling=true;
    if (!native) continue;
    if (roles.length) {
      const [match] = roles;
      const reply = match[1].startsWith('ai mode reply');
      const expectedClass = reply ? 'android.widget.TextView' : 'android.widget.Button';
      const boundary = roles.length === 1 && cls === expectedClass ? (reply ? 'reply' : 'end') : 'ambiguous';
      elements.push({position:elements.length, boundary, prompt: key(match[2])});
      continue;
    }
    if (cls === 'android.widget.ProgressBar' || labels.some(label => pendingStatus.test(label.trim()))) {
      elements.push({position, pending:true});
      continue;
    }
    const inline=inlineEntitySentence(frame.siblings,index);
    const sentence=inline
      ?? (frame.paragraph ? styledParagraph(frame.siblings,index,configured) : null);
    if (sentence) {
      elements.push({position,body:sentence.body,prose:frame.answerProse && !frame.inMap && (!inline || !!inline.linkedProviders),
        linkedProviders:frame.answerProse && !frame.inMap ? inline?.linkedProviders : undefined});
      frame.index=sentence.next;
      continue;
    }
    const label = labels[0];
    if (label && ['android.widget.TextView', 'android.view.View'].includes(cls) &&
        !configured.includes(key(label)) && /[\p{L}\p{N}]/u.test(label) && !listSeparator.test(label)) {
      elements.push({position, body:label.trim(), prose:frame.answerProse && !frame.inMap && !place && passiveHeading && !resource && !node.node?.length});
    }
  }
  return elements;
}

/**
 * A unique native Google heading can identify the turn. Only text between it and its own
 * trailing menu can be attributed to that reply. For terminal proof the role must also be
 * the latest one in a native conversation whose retained turns follow the configured order.
 */
export function readFinalConversationXml(xml: string, prompts: readonly string[]): FinalXmlReply[] {
  if (Buffer.byteLength(xml) > FINAL_XML_BYTE_LIMIT || /<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true)
    throw new Error('INVALID_FINAL_XML');
  const parsed = parser.parse(xml);
  const root = parsed?.hierarchy;
  if (Object.keys(parsed).some(tag => tag !== '?xml' && tag !== 'hierarchy') || !Array.isArray(root?.node) || !root.node.length)
    throw new Error('INVALID_FINAL_XML');
  const configured = prompts.map(key);
  const elements = replyItems(root.node, configured);
  const boundaries = elements.filter(item => item.boundary);
  const heads = boundaries.filter(item => item.boundary === 'reply');
  const turnIndexes = heads.map(item => configured.indexOf(item.prompt!));
  const ordered = turnIndexes.every((index, i) => index >= 0 && (!i || index > turnIndexes[i - 1]));
  const coherent = ordered && boundaries.every(item =>
    item.boundary !== 'ambiguous' && configured.includes(item.prompt!) &&
    configured.indexOf(item.prompt!) === configured.lastIndexOf(item.prompt!));

  return configured.map(prompt => {
    const result: FinalXmlReply = {matched:false, bounded:false, latest:false, passages:[]};
    if (!prompt || configured.filter(q => q === prompt).length !== 1) return result;
    const matching = heads.filter(item => item.prompt === prompt);
    if (matching.length !== 1) return result;
    result.matched = true;
    const head = matching[0];
    const close = boundaries.find(item => item.position > head.position);
    if (close?.boundary !== 'end' || close.prompt !== prompt ||
        boundaries.filter(item => item.boundary === 'end' && item.prompt === prompt).length !== 1) return result;
    result.bounded = true;
    result.latest = coherent && close === boundaries.at(-1) && head === heads.at(-1);
    const scope = elements.slice(head.position + 1, close.position);
    if (!scope.some(item => item.pending)) {
      result.passages = [...new Set(scope.flatMap(item => item.body ? [item.body] : []))];
      const blocks:string[][]=[];
      const headings=new Map<string[],string>();
      const linked:LinkedProvider[]=[];
      const prose=new Set<string>();
      let previous:Item['rankText'];
      for(const item of scope) {
        if(item.rankStop) break;
        if(item.body && item.prose) {
          prose.add(item.body);
          for(const name of item.linkedProviders ?? []) linked.push({name,quote:item.body});
        }
        const row=item.rankText;
        if(!row) continue;
        if(!previous || row.group!==previous.group || row.index!==previous.index+1) {
          const block:string[]=[];
          blocks.push(block);
          const before=row.group[row.index-1];
          if(before && before['@clickable']!=='true') headings.set(block,inlineFragment(before)?.trim() ?? '');
        }
        blocks[blocks.length-1].push(row.text);
        previous=row;
      }
      if(linked.length) result.linkedProviders=linked;
      if(prose.size!==result.passages.length) result.competitorPassages=[...prose];
      const lists:OrderedReplyEntry[][]=[], providerNames:string[]=[];
      for(const block of blocks) {
        const ordered=orderedReplyLists([block]);
        lists.push(...ordered);
        const lines=[headings.get(block) ?? '',...block.flatMap(text=>text.split(/\r\n?|\n/u))];
        for(const list of ordered) {
          const index=lines.indexOf(list[0].quote);
          const intro=lines[index-1]?.trim();
          if(intro && lines.lastIndexOf(list[0].quote)===index && intro.length<=180 && intro.endsWith(':') && providerHeading.test(intro))
            providerNames.push(...list.map(entry=>entry.name));
        }
      }
      if(lists.length) result.orderedLists=lists;
      if(providerNames.length) result.providerListNames=providerNames;
      Object.assign(result,placeCardOrder(scope,prompt));
      const opening=openingBeforeList(scope,result);
      if(opening) result.openingBeforeList=opening;
    }
    return result;
  });
}
