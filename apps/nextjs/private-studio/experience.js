import {s,all,symbol} from './data';
import {market,plan,knownAd,measured,percent} from './local.mjs';
import {inPack} from './signals.mjs';
import {input} from './input';

export const intel=market(s), actions=plan(s,intel);
export const localFirst=intel.scenario!=='AI visibility'&&!!intel.local.length&&(!intel.ai.length||intel.sparse||intel.scenario==='Single business');
export const intro=intel.paid.length?
 intel.paid.length+' of '+intel.ranked.length+' measured #1 results had paid listings above them in Local Finder.':
 intel.screen.length?'The listing was detected on the first results screen at '+intel.visible.length+' of '+intel.screen.length+' measured locations.':
 intel.leader?intel.leader.name+' ranked first at '+intel.leader.keys.length+' of '+intel.local.length+' locations.':input.status;
const blank=['—','grey'];
const binary=(value,yes='Yes',no='No')=>value===true?[yes,'green']:value===false?[no,'red']:blank;
export const lenses=[
 {id:'ads',label:'Ads above',hint:'Sponsored listings above your business in Local Finder',legend:[['green','None'],['gold','1–2 ads'],['orange','3–4 ads'],['red','5+ ads']],symbol:p=>knownAd(p)?symbol(p,'ads'):blank},
 {id:'screen',label:'First screen',hint:'Listing detected on the first readable results screen',legend:[['green','Detected'],['red','Not detected']],symbol:p=>binary(p.journey?.visible)},
 {id:'call',label:'Call access',hint:'Call button for the business on the first screen',legend:[['green','Call button'],['red','No button']],symbol:p=>binary(p.journey?.call)},
 {id:'depth',label:'Screen changes',hint:'Screen changes before the first listing match',legend:[['green','Same screen'],['gold','1–2 changes'],['red','3+ changes']],symbol:p=>p.journey?.depth==null?blank:[p.journey.depth,p.journey.depth===0?'green':p.journey.depth<3?'gold':'red']},
 {id:'clear',label:'Clear top 3',hint:'Top three with no measured ads above in Local Finder',legend:[['green','Clear'],['orange','Ads above'],['red','Outside top 3']],symbol:p=>!measured(p)?blank:!inPack(p)?['×','red']:!knownAd(p)?blank:p.above?['Ad','orange']:['✓','green']}
].filter(l=>all.some(p=>l.symbol(p)[1]!=='grey')&&(l.id!=='clear'||intel.finder.length));
export const isReality=id=>id==='reality'||lenses.some(l=>l.id===id&&id!=='ads');
export const getLens=id=>lenses.find(l=>l.id===id)||lenses[0];
export const supports=id=>id==='territory'?intel.board.length>0:isReality(id)&&lenses.length>0;
export const filterFor=(label,pins,layer)=>({id:'focus-'+label,label,fn:p=>pins.some(x=>x.key===p.key),layer});
export function scoreLens(p,lens){
 if(!lens)return 'No data';
 const [v,c]=lens.symbol(p);
 return c==='grey'?'Unmeasured':lens.id==='ads'?v+' Finder ads above':lens.id==='depth'?v+' screen changes':lens.legend.find(([col])=>col===c)?.[1];
}
export const relativeRate=(pins,all)=>percent(pins.length,all.length);
