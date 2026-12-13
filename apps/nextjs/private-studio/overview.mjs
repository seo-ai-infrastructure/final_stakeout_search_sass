import {normalize} from './signals.mjs';

export const isPanel = p => p.kind==='own_onebox'||p.kind==='other_onebox';
const ranked = p => p.kind==='ranked' && Number.isInteger(p.local) && p.local>=1 && p.local<=20;
export const panelOwner = p => p.holder?.trim() || (p.competitors?.length===1 && p.competitors[0]?.trim()) || '';
export const aiLabels = {
  card:'AI card rank', mention:'Text mention', included:'Included without rank',
  missing:'Not included', absent:'No AI Overview', unknown:'Unverified'
};
export function aiKind(p) {
  if(p.shown===false)return 'absent';
  if(p.shown!==true||p.ai==null)return 'unknown';
  if(!p.ai)return 'missing';
  if(Number.isInteger(p.featured)&&p.featured>0)return 'card';
  return p.named?'mention':'included';
}
export const aiDescription=p=>aiKind(p)==='card'?'AI card #'+p.featured:aiLabels[aiKind(p)];

// One panel has one owner. Neither the Finder leader nor AI name order
// establishes panel ownership for a different result type.
export function overview(pins,previous) {
  const groups=new Map();
  const entries=[], byPin=new Map();
  function add(id,p,label){
    if(!groups.has(id))groups.set(id,{id:'ov-'+id,label,points:new Set()});
    groups.get(id).points.add(p);
  }
  for(const p of pins){
    const state=aiKind(p);
    add(state,p,aiLabels[state]);
    if(state==='card'&&p.featured===1)add('firstCard',p,'First AI card');
    if(p.shown===true)add('shown',p,'AI Overview shown');
    if(p.review)continue;
    if(isPanel(p)){
      add('panels',p,'No map pack · 1-Box');
      if(p.kind==='own_onebox')add('own',p,'Your 1-Box wins');
      else{
        add('rival',p,'Rival 1-Box wins');
        const name=panelOwner(p);
        add('owner-'+normalize(name),p,name||'Name unavailable');
        if(state==='card')add('overlap',p,'AI cards at rival wins');
      }
    }else if(ranked(p)||p.kind==='outside')add('pack',p,'Map rankings');
  }
  let gained=0,comparable=0,then=0,now=0,paired=0;
  for(const pair of previous?.pairs||[]){
    const {p,was}=pair;
    if(p.review||was.review)continue;
    byPin.set(p,pair);
    if(!(ranked(p)||p.kind==='outside')||!(ranked(was)||was.kind==='outside'))continue;
    paired++;
    const before=ranked(was)&&was.local<=3, after=ranked(p)&&p.local<=3;
    if(before)then++;
    if(after)now++;
    if(!before&&after)add('entered',p,'New to top 3');
    if(!ranked(was)||!ranked(p))continue;
    comparable++;
    const delta=was.local-p.local;
    if(delta>0){gained+=delta;add('up',p,'Improved')}
    else if(delta<0)add('down',p,'Declined');
    else add('same',p,'Unchanged');
  }
  for(const [id,g] of groups){
    g.fn=p=>g.points.has(p);
    if(id.startsWith('owner-'))entries.push(id);
  }
  const n=id=>groups.get(id)?.points.size||0;
  entries.sort((a,b)=>n(b)-n(a)||groups.get(a).label.localeCompare(groups.get(b).label));
  return {n,groups,entries,byPin,gained,comparable,then,now,paired};
}
