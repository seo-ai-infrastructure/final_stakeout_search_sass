import {intel,localFirst,actions,supports,intro} from './experience';
import {s,all,profile,count,top,date,loc,places,filters,business,relative} from './data';
import {input,historyScans,hasAI} from './input';
import {comparisons} from './rankingWins.mjs';
import {signals,opportunities,recommendation} from './signals.mjs';

export const previous=comparisons(s,historyScans,profile.zone).at(-1);
export const changes=signals(previous);
export const priority=opportunities(all);
export const near=priority.filter(o=>o.tier);
export const byKey=new Map(priority.map(o=>[o.p.key,o]));
const local=all.filter(p=>p.localMeasured);
const wins=local.filter(top);
const first=all.filter(p=>p.frame&&typeof p.frame.openingPhone==='boolean');
const visible=first.filter(p=>p.frame.openingPhone).length;
const above=all.filter(p=>p.above>0);
const readable=all.filter(p=>p.shown&&p.ai!=null);
const named=readable.filter(p=>p.ai);
const rival=places.find(x=>x.n[0]>0);
const strongest=near[0]?.p;
const topCount=local.length?wins.length+' of '+local.length:'Unmeasured';
const q=n=>n===1?'location':'locations';
export const summary=previous&&changes.up.length?
  'Local rankings rose at '+changes.up.length+' '+q(changes.up.length)+' since '+previous.from+' and top-three coverage '+(previous.start===previous.end?'held at '+previous.end:'moved from '+previous.start+' to '+previous.end)+' of '+previous.n+'.':
  !local.length?input.status:local.every(p=>p.kind==='none')?
  'Google showed no regular local pack at '+(local.length===1?'the measured location':'any of '+local.length+' measured locations')+', so there is no local rank to report.'+(local.some(p=>p.aiPack)?' Local businesses appeared only inside its AI Overview.':''):near.length?
  'You reached the top 3 at '+topCount+' measured '+q(local.length)+', with '+near.length+' more ranked #4–10.':
  wins.length===local.length?local.length===1?'You reached the local top 3 at the measured location.':'You reached the local top 3 at all '+local.length+' measured locations.':
  'You reached the local top 3 at '+topCount+' measured '+q(local.length)+'.';
export const evidence=intel.screen.length?intel.visible.length+' of '+intel.screen.length+' listings were detected on the first results screen. '+intro:first.length?'The phone number appeared before scrolling at '+visible+' of '+first.length+' reviewed locations.':
  above.length?'Paid listings appeared above the business at '+above.length+' '+q(above.length)+'.':
  readable.length?'Google included the business in '+named.length+' of '+readable.length+' readable AI answers.':input.status;
const baseline=previous?previous.pairs.filter(x=>!x.p.review&&!x.was.review&&x.was.kind!=='unknown'&&x.p.kind!=='unknown'):null;
const locations=arr=>new Set(arr.map(x=>(x.p||x).key));
const movement=changes.up.length?changes.up:changes.entered.length?changes.entered:changes.down;
const proof=first[0]||above[0]||readable[0]||all.find(p=>p.video)||all[0];
export const story=[
 ['Starting point',previous?previous.from:date(),previous?previous.start+' of '+previous.n+' in the top 3':topCount+' in the top 3',
 previous?'The same keyword was measured at the same locations in both scans.':input.history===null?'Comparison history is unavailable. This slide shows the current scan.':'Use this scan as the baseline. No earlier match for this keyword and grid is included.',previous?locations(baseline.filter(x=>top(x.was))):locations(wins),null],
 ['What changed',previous?previous.start+' → '+previous.end:date(),previous?'Local top 3 across '+previous.n+' locations':'What this scan shows',
 previous?changes.entered.length+' entered the top 3. '+changes.lost.length+' confirmed exits.'+(count(p=>p.review)?' Flagged rankings are excluded.':''):input.status,
 previous?locations(changes.entered):locations(readable.length?readable:wins),changes.entered[0]?.p],
 ['Ranking movement',previous?changes.up.length+' moved up':wins.length+' in the top 3',previous?changes.down.length+' moved down in comparable ranked lists':'Current strengths',
 previous?movement.length?'At '+movement[0].p.key+' the local result went from '+loc(movement[0].was)+' to '+loc(movement[0].p)+'. Only numbered positions count as moves.':'No numbered rank changed between these scans.':summary,locations(previous?movement:wins),movement[0]?.p||wins[0]],
 ['Competition',rival?.name||'Local competitors',rival?'Top 3 at '+rival.n[0]+' '+q(rival.n[0]):'No rival footprint measured',
 changes.leaders.length?changes.leaders[0].name+' gained the most coverage in comparable three-packs, from '+changes.leaders[0].start+' to '+changes.leaders[0].end+' of '+changes.fullLists+'.':rival?'Inspect the results where this competitor appears. Check which listing appears first and whether ads precede it.':'No complete comparison is available for this market.',locations(rival?all.filter(rival.f[0]):[]),rival?all.find(rival.f[0]):null],
 ['Customer view',intel.screen.length?intel.visible.length+' of '+intel.screen.length:first.length?visible+' of '+first.length:above.length?above.length+' ad barriers':readable.length?named.length+' AI inclusions':'Search evidence',intel.screen.length?'Listing detected on first screen':first.length?'Phone number visible before scrolling':'What appeared on mobile',evidence,locations(intel.screen.length?intel.visible:first.length?first.filter(p=>p.frame.openingPhone):above.length?above:named),proof],
 ['Opportunities',near.length+' '+q(near.length),'Local positions #4–10',strongest?'Start at '+strongest.key+' ('+relative(strongest)+'), currently '+loc(strongest)+'. '+(strongest.power!=null?'This pin represents '+(100*strongest.power).toFixed(1)+'% of the estimated buying power on this grid.':'Buying power is unavailable at this pin.'):'No confirmed rankings between #4 and #10. Review coverage gaps and defend existing top-three positions.',locations(near),strongest],
 ['Next steps',strongest?'Start at '+strongest.key:'Repeat this grid',strongest?'Compare the three leaders':'Track this keyword over time',strongest?'Check the listings ahead of you for service relevance and review quality. Verify the call path on mobile, then repeat the same scan to measure change.':'Review any missing listings and ads above the business. Repeat this keyword with identical spacing and locations to confirm the trend.',locations(strongest?[strongest]:wins),strongest||proof]
];
if(localFirst&&actions.length){
 const t=actions[0];
 story[6]=['Next steps',t.name,'Priority 01',t.body,locations(t.pins),t.pins[0]]
 if(!previous&&intel.screen.length)story[1]=['First screen',intel.visible.length+' of '+intel.screen.length,'Listings detected on first screen',intro,locations(intel.visible),intel.visible[0]];
 if(!previous&&intel.screen.length&&intel.ranked.length)story[4]=['Customer view',intel.paid.length+' of '+intel.ranked.length,'First-place results with ads above',intro,locations(intel.paid),intel.paid[0]];
}
export const suggested=all.some(p=>p.kind?.endsWith('onebox'))||changes.moves.size?'local':recommendation(s);
export function preference(k,fallback){
 try{return JSON.parse(localStorage.getItem('stakeout.report2.'+k))??fallback}catch{return fallback}
}
export function remember(k,v){try{localStorage.setItem('stakeout.report2.'+k,JSON.stringify(v))}catch{}}
export const canUseLayer=id=>supports(id)||['local','organic','ads','opportunity'].includes(id)||(hasAI&&['dual','ai','compare','coverage'].includes(id))||id==='opening'&&count(filters[30].fn)>0;
export function swipe(move){
 let start;
 return {onTouchStart:e=>{
   start=e.touches.length===1&&!e.target.closest('input,select,button:not(.tap-video),a,video,.subnav,.momentButtons,.chapters,.divider,.rank-scene')?e.touches[0]:null;
 },onTouchEnd:e=>{
   const a=start,b=e.changedTouches[0];start=null;
   if(!a||!b||e.touches.length)return;
   const dx=a.clientX-b.clientX,dy=a.clientY-b.clientY;
   if(Math.abs(dx)>62&&Math.abs(dx)>1.8*Math.abs(dy))move(dx>0?1:-1);
 }};
}
