/** Observable local-search qualifiers. A phrase can express several, or none. */
export type BranchId = 'service' | 'geo' | 'availability' | 'price' | 'technical' | 'trust';
export type BranchQuote = { text: string; branches: BranchId[] };
export type BranchEvidence = { offers: BranchQuote[]; signals: BranchQuote[] };

const rules: Record<BranchId, RegExp[]> = {
  service: [
    /\b(?:what|which|type of|kind of|specific) (?:type of |kind of )?(?:services?|work|repairs?|treatments?|projects?|cases?)\b/,
    /\b(?:(?:best|right) specialists?|plumbing (?:issues?|problems?)|repairs?|replacement|installs?|installation|inspection|diagnostic|assessment|consultation|representation|pump[- ]?out|pump check|jetting|cleaning|staining|limewash|painting|extraction|implants?|bone graft|sedation|tarping|emergency tarp)\b/,
    /\b(?:plumbers?|dentists?|roofers?|painters?|attorneys?|lawyers?|electricians?|locksmiths?|technicians?|contractors?|veterinarians?|groomers?)\b/,
    /\b(?:case type|incident type|personal injury|car (?:accident|crash)|slip (?:and|&) fall|(?:rideshare|workplace|uber|lyft) accident|practice areas?|bedside (?:intake|consult)|virtual (?:intake|consult))\b/,
  ],
  geo: [
    /\b(?:zip(?:[ -]?code)?|postal code|neighbou?rhood|service area|coverage area|near me|nearby|in your area|in my area|travel radius|within \d+ miles?|which (?:city|county|town|area)|what (?:city|county|town|area)|where (?:are you|is (?:the|your) (?:home|property|office|job)))\b/,
    /\b(?:live[sd]?|located|based|serv(?:e[sd]?|ing)|operate[sd]?|travel|dispatch) (?:in|near|to|from|within|throughout)\s+\S/,
    /^(?:\d{5}(?:-\d{4})?)$|\b(?:in|near|around|within|serving|to)\s+\d{5}(?:-\d{4})?\b(?![.,]?\d|\s*(?:dollars?|usd|sq|square|gallons?|btu|units?|minutes?|hours?|days?|miles?|years?)\b)|\b\d{5}(?:-\d{4})?\s+(?:area|zip)\b/,
    /\b(?:alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming)\b/,
  ],
  availability: [
    /\b(?:availab(?:le|ility)|tonight|today|tomorrow|same[- ]day|after[- ]hours|24\s*\/\s*7|24[- ]hour|urgent|emergency|immediate (?:service|visit|appointment|intake|consult|dispatch|dental implant)|fastest (?:option|arrival|response)|earliest|next open(?:ing)?|open now|open late|wait time|eta|dispatch times?|arrival (?:time|window)|response time|hours of operation)\b/,
    /\b(?:this|next) (?:morning|afternoon|evening|week(?:end)?|month)|\b(?:schedule|scheduling|appointment|booking|arrival|dispatch|start) (?:times?|dates?|slots?|windows?|availability)\b/,
    /\b(?:within|in|takes?|wait(?:ing)?)\s+(?:about\s+)?\d+(?:\s*[-–]\s*\d+)?\s*(?:minutes?|hours?|days?|weeks?)\b/,
  ],
  price: [
    /[$£€]\s*\d|\b\d+(?:\.\d+)?\s*(?:dollars?|usd)\b/,
    /\b(?:prices?|pricing|costs?|fees?|estimates?|quotes?|budget|cheapest|affordab(?:le|ility)|discounts?|rebates?|financ(?:e|ing)|payment plans?|monthly payments?|deductible|co[- ]?pay|self[- ]pay|insurance|insured by|ppo|hmo|out[- ]of[- ]pocket|contingency|billing|hourly rates?|flat rates?|dispatch rates?|consultation rates?|times? and rates?|pricing and rates?|how much)\b/,
  ],
  technical: [
    /\b(?:specifications?|specs?|symptoms?|make and model|model (?:number|year)|serial number|system (?:type|age|architecture)|material(?:s)?|dimensions?|square footage|story count|square feet|\d+[- ](?:years?[- ]old|gallons?|stor(?:y|ies)|tons?|btu)|\d+\s*(?:sq[.]?\s*ft|gallons?|kw|btu))\b/,
    /\b(?:gravity|lift station|effluent|drain field|septic tank|backed up|single fixture|multiple drains?|leaking water heater|burst pipe|clogged (?:main line|drain)|standing water|beeping|tripped|breaker|last pumped|pump[- /]?(?:lift|float)|bottom seam|heat pump|central (?:ac|air)|mini[- ]split|seer2?|r-?410a|compressor|no cooling|warm air|outdoor fan)\b/,
    /\b(?:class [1-4] shingles?|shingle(?:s| grade)?|standing[- ]seam|hail damage|roof age|roof leak|wind[- ]rated|coat count|coats? of|test patch|primer|surface condition|siding|painted brick|toothache|cracked molar|broken (?:crown|tooth)|abscess|swelling|bone graft|3d implant)\b/,
    /\b(?:pip|uninsured|rideshare|(?:uber|lyft)(?:'s)? (?:policy|insurance)|truck accident|medical documentation|police report|adjuster|policy limits?|liability|statute of limitations)\b/,
  ],
  trust: [
    /\b(?:licen[cs](?:e|ed|ing)|certifi(?:ed|cation)|accredit(?:ed|ation)|bonded|insured|warrant(?:y|ies)|guarantees?|credentials?|references|reviews?|ratings?|verified|track record)\b/,
    /\b(?:book(?:ing)?|appointments?|schedule (?:a|an|your)|call(?:ing)? (?:a|an|the|your|local|these|those|them|now|to|plumbers?|dentists?|roofers?|painters?|attorneys?|lawyers?|technicians?|providers?|contractors?)|(?:like|prefer|want) to (?:call|check with|speak (?:to|with))|reach out|get in touch|contact(?:ing)?|phone number|request (?:a|an) (?:visit|callback|quote|appointment)|callback|next steps?|intake|retainer)\b/,
  ],
};

const branchIds = Object.keys(rules) as BranchId[];
const normalized = (text: string) => text.normalize('NFKC').toLowerCase()
  .replace(/[‘’]/gu, "'").replace(/[‐‑–—]/gu, '-');

function matchingBranches(value: string): BranchId[] {
  return branchIds.filter(id => rules[id].some(rule => rule.test(value)));
}

/** Classify an actual prompt, or the exact text retained as evidence. */
export function classifyBranchText(text: string, names: readonly string[] = []): BranchId[] {
  const value = maskNames(normalized(text), nameMasks(names)).trim();
  return matchingBranches(value);
}

const segments = new Intl.Segmenter('en', { granularity: 'sentence' });
const chrome = /^(?:ai mode (?:reply|conversation)|you asked\b|ask (?:a follow[- ]up|anything)|more options for|check (?:availability|appointments) for me|(?:call(?: now)?|directions|reviews?|website|menu|book(?: now| online)?|show more|sources?|see all)(?:[.!?])?$)/i;
// Match a direct question, invitation or conditional offer in Google's own voice.
const offerLead = /\b(?:would you (?:like|prefer|want)|want me to|do you (?:want|need|have|prefer|know|mean)|(?:could|can) you (?:share|tell|confirm|describe|provide|give me)|can i (?:help|check|compare|look|find)|shall i|should i|would it help|i(?: can| could| will|'ll)(?: (?:also|help))* (?:check|compare|look (?:up|for|into)|find|narrow|contact|call|verify|reach out|point you to|walk you through)|(?:tell|let) me (?:know|which|if|whether|your|about)|please (?:share|confirm|provide)|if you(?:'d| would) like)\b/i;
const directQuestion = /^(?:which|what|where|when|how (?:soon|urgent|far|many|old)|is (?:it|this|the|your)|are (?:these|you|there)|does (?:it|your|the)|have you|will you)\b/i;
const contactChoice = /^(?:which|what)\b.*?\byou(?:'d| would)? (?:like|prefer|want|need)\b/i;
const glossary = /^(?:what (?:is|are) (?:an? |the differences? between)|how (?:does|do) .+? work\??$)/i;
const recipientInstruction = /\b(?:ask(?:ing)? (?:them|about|for|whether|what|which|when|if|your|the|a|an|(?:your )?(?:providers?|contractors?|plumbers?|dentists?|doctors?))|(?:questions?|what) (?:you (?:can|could|should) )?to ask|(?:script|suggested questions?|sample questions?|faq)\s*:|(?:they|(?:the|your) [a-z]+) (?:may |might |will )?(?:asks?|asked)\b)/i;
const quotedQuestion = /^["“«]|:\s*["“«]|\?\s*["”»]/u;
const firstPersonOffer = /\b(?:would you like (?:me to|help)|i (?:can|could)|shall i)\b/i;
const declinedLead = /^i (?:can't|cannot|am unable to|won't)\b/i;
const positiveTurn = /,?\s+but\s+(?=i\s+(?:can|could|will)\b|i['’]ll\b)/iu;
const negativeAside = /,?\s+(?:though|although|but)\s+i\s+(?:cannot|can['’]t|(?:am|['’]m) unable)\b/iu;
const signalCue = /^(?:if|when) (?:the|your) [^,]+, |^only (?:homes|residents|sites|patients|properties) (?:in|with)\b|\b(?:requires?|needs?|must|depends? on|subject to|offers?|provides?|serves?|accepts?|covers?|charges?|includes?|excludes?|limited to|recommended for)\s+\S+|\b(?:waived|credited)\b|\b(?:is|are|has|have|only) (?:\w+[ -]){0,2}(?:available|availability|appointments?|openings?|licensed|insured|certified|bonded|an? [\w-]+ (?:fee|warranty))\b|\b(?:available|unavailable|open) (?:from|until|at|for|in|on|this|next|today|tonight|tomorrow)|\b(?:upfront|itemized|written) (?:\w+ )?(?:quotes?|fees?|estimates?|warrant(?:y|ies))\b|\b(?:within|in) \d+ (?:minutes?|hours?|miles?|days?|weeks?)\b|[$£€]\s*\d/i;
const genericVariation = /\b(?:may|might|can) (?:vary|differ)|\b(?:many|some|all) (?:providers|businesses|companies) (?:may|might|can)\b/i;
// Keep an example of the user's symptoms, material or project specifications
// within the same clause. Other parenthetical examples can be business names.
const exampleList = /\s*\(\s*(?:such as|including|for example|e\.g\.)\s+([^()]*)\)/giu;
const describedConstraint = /\b(?:issues?|problems?|symptoms?|systems?|materials?|damage|types? of (?:work|service)|case types?|equipment|conditions?|specifications?)\b[^.,;:()]{0,60}$/iu;
function businessExamples(quote:string): {start:number;end:number}[] {
  return Array.from(quote.matchAll(exampleList)).flatMap(match=>
    describedConstraint.test(quote.slice(0,match.index)) ? [] : [{start:match.index,end:match.index+match[0].length}]);
}

const url = /(?:https?:\/\/|www\.)\S+/giu;
const maxQuotes = 12;
const maxQuoteLength = 320;

const incompleteOffer = /(?:[:,…]|\b(?:let me know|tell me|and (?:what|which|whether)|would you like(?: me to)?)\.?)$|^(?:do you (?:need|want) help with|would you like to check with)\??$/iu;
function positiveOfferClause(quote:string):string {
  const pivot=positiveTurn.exec(quote);
  if (pivot && declinedLead.test(normalized(quote))) return quote.slice(pivot.index+pivot[0].length);
  const aside=negativeAside.exec(quote);
  return aside && firstPersonOffer.test(quote.slice(0,aside.index)) ? quote.slice(0,aside.index) : quote;
}

function isOffer(text: string) {
  if (glossary.test(text)) return false;
  return offerLead.test(text) || contactChoice.test(text)
    || (text.endsWith('?') && (directQuestion.test(text) || /\b(?:or|versus|vs[.]?)\b/i.test(text)));
}

function addEvidence(entries: BranchQuote[], text: string, branches: BranchId[]) {
  if (entries.some(entry => normalized(entry.text) === normalized(text))) return;
  if (entries.length < maxQuotes) { entries.push({text, branches}); return; }
  // Preserve evidence for a new category even if the first twelve passages cover only one.
  if (!branches.some(branch => entries.every(entry => !entry.branches.includes(branch)))) return;
  const replace = entries.findIndex(entry => entry.branches.every(branch =>
    entries.some(other => other !== entry && other.branches.includes(branch))));
  if (replace >= 0) entries[replace] = {text, branches};
}

const nameWords = (name: string) => normalized(name).match(/[\p{L}\p{N}]+/gu) ?? [];
function protectedName(name: string): RegExp | null {
  const words = nameWords(name);
  return words.length ? new RegExp('(?<![\\p{L}\\p{N}])' + words.join('[^\\p{L}\\p{N}]+') + '(?![\\p{L}\\p{N}])', 'giu') : null;
}

function nameMasks(names: readonly string[]) {
  return names.map(protectedName).filter(mask => mask !== null);
}

function maskNames(text: string, masks: readonly RegExp[]) {
  for (const mask of masks) text = text.replace(mask, ' ');
  return text;
}

/** Pass only passages from one bounded reply. Quotes are literal substrings of those passages.
 * Removing entity examples and tracked names from matching prevents names like "24/7 Dental"
 * from creating an availability claim. Their spelling stays intact in the original receipt.
 */
export function conversationBranchEvidence(passages: readonly string[], names: readonly string[]): BranchEvidence {
  const evidence: BranchEvidence = {offers: [], signals: []};
  const masks = nameMasks(names);
  for (const passage of passages) {
    for (const {segment} of segments.segment(passage)) {
      for (const raw of segment.split(/[;\n•]+/u)) {
        let quote = raw.trim();
        if (!quote || chrome.test(quote) || quotedQuestion.test(quote)) continue;
        const instruction = recipientInstruction.exec(quote);
        if (instruction && !firstPersonOffer.test(quote.slice(0,instruction.index))) continue;
        if (incompleteOffer.test(quote) || /\(\s*(?:such as|including|for example|e\.g\.?,?)$/iu.test(quote)) continue;
        // Keep the named choices visible unless the full quote exceeds the limit.
        if (quote.length>maxQuoteLength) {
          const list = businessExamples(quote).at(-1);
          if (list && list.start>0 && /^[.!?]?$/u.test(quote.slice(list.end))) quote=quote.slice(0,list.start).trimEnd();
        }
        const full = normalized(quote);
        const lead = offerLead.exec(full);
        // Keep quoted spans verbatim. Split a long preamble only at its original offer boundary.
        if (quote.length > maxQuoteLength && lead && full.length === quote.length) quote = quote.slice(lead.index);
        if (quote.length > maxQuoteLength) continue;
        // Quote the entire mixed-ability statement, but only classify what was offered.
        let supported=positiveOfferClause(quote);
        for (const example of businessExamples(supported).reverse())
          supported=supported.slice(0,example.start)+' '+supported.slice(example.end);
        const content = maskNames(normalized(supported).replace(url, ' '), masks).trim();
        const branches = matchingBranches(content);
        if (isOffer(content)) addEvidence(evidence.offers, quote, branches);
        else if (branches.length && !content.endsWith('?') && !genericVariation.test(content) && signalCue.test(content))
          addEvidence(evidence.signals, quote, branches);
      }
    }
  }
  return evidence;
}
