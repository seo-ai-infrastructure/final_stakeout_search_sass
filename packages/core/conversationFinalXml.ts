import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { parseCard } from './serpEvidence';
import { nonProviderSection, numberMarker, orderedReplyLists, type OrderedReplyEntry } from './conversationRank';

/** A final Android hierarchy can contain earlier replies, including offscreen text. */
export type FinalXmlReply = { matched: boolean; bounded: boolean; latest: boolean; passages: string[]; orderedLists?: OrderedReplyEntry[][]; placeCards?: OrderedReplyEntry[] };
export const FINAL_XML_BYTE_LIMIT = 4 * 1024 * 1024;
const google = 'com.google.android.googlequicksearchbox';
const numberedLabel=/^(?:#?[1-9]\d*[.)]|#[1-9]\d*|\([1-9]\d*\))(?=\s|$)/u;
const parser = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: '@', trimValues: false,
  parseAttributeValue: false, htmlEntities: true, maxNestedTags: 160, isArray: (tag: string) => tag === 'node',
});
type AndroidNode = { node?: AndroidNode[]; [attribute: `@${string}`]: string | undefined };
type PlaceSignal = {kind:'map';prompt:string} | {kind:'expand'|'ambiguous'} | {kind:'card';name:string;quote:string};
type Item = {place?:PlaceSignal;  position: number; boundary?: 'reply' | 'end' | 'ambiguous'; prompt?: string; body?: string; pending?: boolean; rankStop?:boolean; rankText?: {group:AndroidNode[]; index:number; text:string} };
const key = (value: string) => value.normalize('NFC').replace(/\s+/gu,' ').trim().toLowerCase();
const role = /^(ai mode reply for |more options for response:\s*)(.+)$/iu;
const pendingStatus = /^(?:(?:loading|generating(?: (?:a |your )?(?:answer|response))?|thinking|searching|still working)(?:[.\s…]*)|something went wrong[.!]?(?: (?:please )?try again[.!]?)?|couldn.t generate (?:a |an )?(?:response|answer)[.!]?)$/iu;
const excludedControl = /^(?:ai mode conversation:|you asked:|ask a follow.up|ask anything$|(?:copy|share|listen|good response|bad response|show more|sources|learn more|try again|check appointments for me|check availability for me|directions|call|website|reviews|menu|more options|ai responses may include mistakes[.]?)$)/iu;

// Google can split a single sentence into sibling text nodes and entity buttons.
// Require the introductory phrase, separators and end punctuation before treating
// any button label as answer text. Standalone controls never establish a mention.
const listIntro = /\p{L}.*\(\s*(?:such as|including|for example|e\.g\.?,?)\s+$/iu;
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

function inlineEntitySentence(siblings:AndroidNode[], start:number): {body:string; next:number}|null {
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
  while (++i<siblings.length) {
    const name=inlineFragment(siblings[i],true);
    const after=inlineFragment(siblings[i+1]);
    if (!name || !after) return null;
    body+=name+after;
    i++;
    if (listEnd.test(after)) return {body:body.trim(),next:i+1};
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
function placeCardOrder(scope:Item[],prompt:string):OrderedReplyEntry[] {
  const signals:PlaceSignal[]=[];
  for(const item of scope) {
    if(item.rankStop) break;
    if(item.place) signals.push(item.place);
  }
  if(signals.length<3 || signals[0].kind!=='map' || signals[0].prompt!==prompt || signals[1].kind!=='expand') return [];
  const cards:OrderedReplyEntry[]=[];
  const seen=new Set<string>();
  for(const signal of signals.slice(2)) {
    if(signal.kind!=='card' || seen.has(key(signal.name))) return [];
    seen.add(key(signal.name));
    cards.push({position:cards.length+1,name:signal.name,quote:signal.quote});
  }
  return cards;
}

function replyItems(nodes: AndroidNode[], configured: string[]): Item[] {
  const elements: Item[] = [];
  const stack = [{siblings:nodes,index:0,paragraph:false,rankable:true,inMap:false,numberedSibling:false}];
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
    const sentence=inlineEntitySentence(frame.siblings,index)
      ?? (frame.paragraph ? styledParagraph(frame.siblings,index,configured) : null);
    if (sentence) {
      elements.push({position,body:sentence.body});
      frame.index=sentence.next;
      continue;
    }
    const label = labels[0];
    if (label && ['android.widget.TextView', 'android.view.View'].includes(cls) &&
        !configured.includes(key(label)) && /[\p{L}\p{N}]/u.test(label) && !listSeparator.test(label)) {
      elements.push({position, body: label.trim()});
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
      let previous:Item['rankText'];
      for(const item of scope) {
        if(item.rankStop) break;
        const row=item.rankText;
        if(!row) continue;
        if(!previous || row.group!==previous.group || row.index!==previous.index+1) blocks.push([]);
        blocks[blocks.length-1].push(row.text);
        previous=row;
      }
      const lists=orderedReplyLists(blocks);
      if(lists.length) result.orderedLists=lists;
      const cards=placeCardOrder(scope,prompt);
      if(cards.length) result.placeCards=cards;
    }
    return result;
  });
}
