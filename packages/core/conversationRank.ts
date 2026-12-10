/** A displayed ordinal and its entry heading within a single captured reply. */
export type OrderedReplyEntry = { position:number; name:string; quote:string };

const prefix = /^(?:#([1-9]\d{0,2})[.:)]?|([1-9]\d{0,2})[.)]|\(([1-9]\d{0,2})\))[ \t\u00a0]+(.+)$/u;
export const numberMarker = /^(?:#?[1-9]\d{0,2}[.)]|#[1-9]\d{0,2}:?|\([1-9]\d{0,2}\))[ \t\u00a0]*$/u;
const instruction = /^(?:step|option|source|review|call|contact|compare|choose|check|look|ask|get|request|visit|consider|schedule|verify|use|book|make|please|avoid|see|try)\b/iu;
const providerWord = /^(?:[\p{Lu}\p{Lt}\d][\p{L}\p{M}\p{N}'’.,/&+()\-]*|&|and|of|the|at|for|de|del|la|y)$/u;

// Do not reinterpret a numbered citation, instruction, or nested sublist as a provider ranking.
export const nonProviderSection = /^(?:#{1,4}\s*)?(?:sources?|references?|citations?|steps?(?: to .+)?|instructions?|how to .+|tips?(?: for .+)?|checklist|things to (?:do|check)|questions to ask|people also search for|related (?:results|searches|places|businesses)|similar businesses|sponsored|ads)\s*:?\s*$/iu;

function numberedEntry(line:string):OrderedReplyEntry|null {
  const match = prefix.exec(line);
  if (!match) return null;
  const raw = match[4];
  // Match the entire entry subject. An incidental target in another business's description
  // must never inherit that business's position.
  const heading = raw.split(/\s+[–—-]\s+|:\s+|:\s*$|\s*[–—]\s*/u,1)[0].trim();
  const name = heading.replace(/^(\*\*|__)(.+)\1$/u,'$2').replace(/\.$/u,'');
  if (!name || name.length>160 || instruction.test(name) ||
      !name.split(/\s+/u).every(word=>providerWord.test(word)) || !/\p{L}/u.test(name)) return null;
  return {position:Number(match[1] ?? match[2] ?? match[3]), name, quote:line};
}

/** Adjacent explicit ordinals in an uninterrupted run of same-level business headings. */
export function orderedReplyLists(blocks:readonly string[][]):OrderedReplyEntry[][] {
  const lists:OrderedReplyEntry[][]=[];
  for(const block of blocks) {
    let run:OrderedReplyEntry[]=[];
    let invalid=false;
    const finish=()=>{
      if(!invalid && run.length>=2 && new Set(run.map(e=>e.name.toLowerCase())).size===run.length) lists.push(run);
      run=[]; invalid=false;
    };
    scanBlock: for(const text of block) {
      for(const line of text.split(/\r\n?|\n/u)) {
        if(!line.trim()) continue;
        if(nonProviderSection.test(line.trim())) break scanBlock;
        const entry=numberedEntry(line);
        if(!entry) {
          // An indented or otherwise malformed numbered row makes the whole run ambiguous.
          if(prefix.test(line.trimStart())) invalid=true;
          else finish();
          continue;
        }
        if(run.length && entry.position!==run[run.length-1].position+1) invalid=true;
        run.push(entry);
      }
    }
    finish();
  }
  return lists;
}
