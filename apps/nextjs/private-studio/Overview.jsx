import React from 'react';
import {ArrowRight,ArrowUpRight,ArrowLeft,ChevronRight,TrendingUp,ArrowDown,ArrowUp,Minus,Check,MessageSquareText,Sparkles,X,CircleHelp} from 'lucide-react';
import {all,loc,filters} from './data';
import {hasAI} from './input';
import {previous,changes} from './insights';
import {overview,aiKind,aiLabels,isPanel,panelOwner} from './overview.mjs';

export const summary=overview(all,previous);
const {groups,n,entries,comparable,gained,byPin}=summary;
const aiStates=Object.keys(aiLabels);
const locations=num=>num+' location'+(num===1?'':'s');
const positions=num=>num+' position'+(num===1?'':'s');
const localGroups=['panels','own','rival','pack','up','down','same','entered'];
export const summaryFilters=layer=>(layer==='ai'?[...aiStates,'overlap']:localGroups)
  .map(id=>groups.get(id)).filter(Boolean).map(g=>({...g,layer}));
export function Crown({size=22}){
 return <svg width={size} height={size} viewBox="0 0 26 24" aria-hidden="true" fill="currentColor">
   <path d="m2.5 6.7 5.9 4 4.6-7.3 4.6 7.3 5.9-4-2.8 10.9H5.3Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
   <rect x="5.2" y="19.4" width="15.6" height="2.1" rx="1"/>
   <circle cx="2.5" cy="6.5" r="1.8"/><circle cx="13" cy="3.3" r="1.8"/><circle cx="23.5" cy="6.5" r="1.8"/>
 </svg>
}
export function Beacon({p}){
 return <span aria-hidden="true" className={'ov-beacon '+(p.kind==='own_onebox'?'ov-you':'ov-them')}>
   <svg className="ov-shield" viewBox="0 0 56 59">
    <path d="M28 2C41.4 2 51 11.5 51 24v11.2c0 4.9-1.8 8.4-6.9 11L28 56 11.9 46.2C6.8 43.6 5 40.1 5 35.2V24C5 11.5 14.6 2 28 2Z" fill="var(--plate)" stroke="var(--rim)" strokeWidth="2.1"/>
    <path d="M10 21C13 1 43 1 46 21" stroke="#ffffff38" fill="none" strokeWidth="1.4"/>
   </svg>
   <Crown/><b>{p.kind==='own_onebox'?'YOU':'RIVAL'}</b>
 </span>
}
const symbols={card:Sparkles,mention:MessageSquareText,missing:X,absent:Minus,unknown:CircleHelp,included:Check};
export function AiIcon({kind,size=15}){
 const Icon=symbols[kind];
 return <Icon size={size} aria-hidden="true"/>;
}
export function AiMark({p,mini=false}){
 const kind=aiKind(p);
 return <span aria-hidden="true" className={'ov-icon ov-'+kind+(mini?' ov-mini':'')}>
   {(!mini||kind!=='card')&&<AiIcon kind={kind}/>}{kind==='card'&&p.featured}
 </span>
}
function action(id,props,layer=props.layer){
 const g=groups.get(id),on=g?.id===props.active.id;
 return {disabled:!g,'aria-pressed':on,onClick:()=>props.setFilter(on?filters[0]:{...g,layer})};
}
export function OverviewLead(props){
 const ai=props.layer==='ai',total=all.length;
 let icon=<Crown size={26}/>,title,sub,id,label;
 if(ai){
   const included=n('card')+n('mention')+n('included'),read=included+n('missing');
   icon=<Sparkles size={23}/>;
   title=read?'You appeared in '+included+' of '+read+' verified AI Overviews':'AI inclusion could not be verified';
   sub='Google showed an AI Overview at '+n('shown')+' of '+total+' locations.'+(n('card')?' You had a ranked business card at '+locations(n('card'))+'.':'');
   if(n('firstCard')){id='firstCard';label='Show '+n(id)+' first-place '+(n(id)===1?'card':'cards')}
   else if(n('missing')){id='missing';label='Show '+locations(n(id))+' without you'}
   if(props.active.id==='ov-overlap'){
     title='You appeared in AI at '+n('overlap')+' of '+n('rival')+' rival 1-Box wins';
     sub='Each highlighted location showed your AI card and a competitor’s local knowledge panel.';
     id='overlap';
   }
 }else if(n('panels')){
   title=<>No map pack at <em>{n('panels')} of {total}</em> locations</>;
   sub='Google showed just one business in a knowledge panel (1-Box), with no map rankings.';
   id=n('rival')?'rival':'own';
   label=n('rival')?'Show '+n(id)+(n(id)===1?' opportunity':' opportunities'):'Show your 1-Box wins';
   if(props.active.id==='ov-rival'){
     title=<>A competitor won the only spot at <em>{locations(n('rival'))}</em></>;
     sub='Select a red crown to see who won the 1-Box and inspect the search.';
   }
 }else{
   icon=<TrendingUp size={26}/>;
   const full=summary.paired===total;
   title=full?'You ranked in the top 3 at '+(summary.now===total?'all '+locations(total):summary.now+' of '+total+' locations'):
     'Rank changes at '+locations(comparable)+' with two recorded ranks';
   sub=(full?'Top 3 on '+previous.from+' · '+summary.then+' of '+total+'. ':'Since '+previous.from+' · ')+
     (n('up')?'You gained '+positions(gained)+' across '+locations(n('up'))+'.':n('down')?'Your rank fell at '+locations(n('down'))+'.':'Your comparable ranks held steady.');
   id=n('entered')?'entered':n('up')?'up':n('down')?'down':'same';
   label=id==='entered'?'Show '+n(id)+' new top 3 '+(n(id)===1?'win':'wins'):'Show '+n(id)+' '+groups.get(id).label.toLowerCase();
 }
 const on=id&&groups.get(id)?.id===props.active.id;
 return <section className={'ov-lead'+(ai?' ov-violet':'')} aria-label="Visibility summary">
   <span>{icon}</span><div><h2>{title}</h2><p>{sub}</p></div>
   {id&&<button {...action(id,props)}>{on?<><X size={15}/>Show all locations</>:<>{label}<ArrowRight size={16}/></>}</button>}
 </section>
}
export function Movement(props){
 if(!n('up'))return null;
 return <button className="ov-improved" {...action('up',props)}><TrendingUp size={15}/>{n('up')} improved · +{positions(gained)}</button>
}
export function OverviewSide(props){
 const ai=props.layer==='ai';
 function row(id,label,icon){
   return <button key={id} className="ov-row" {...action(id,props)}>{icon}<span>{label||groups.get(id)?.label}</span><b>{n(id)}</b>{n(id)>0&&<ChevronRight size={16}/>}</button>;
 }
 const overlap=hasAI&&n('overlap')>0&&<button className="ov-cross" {...action('overlap',props,'ai')}>
   <strong><Sparkles size={17}/>AI {ai?'at rival 1-Box wins':'Overview'}<ArrowUpRight size={16}/></strong>
   <span>You still appeared in an AI card at <b>{n('overlap')} of the {n('rival')}</b> locations where a competitor won the 1-Box.</span>
 </button>;
 if(ai)return <aside className="ov-side" aria-label="AI results">
   <div className="ov-eyebrow ov-purple"><Sparkles size={17}/>AI Overview</div><h3>How did you appear?</h3>
   <div className="ov-list">{aiStates.filter(n).map(id=>row(id,id==='card'?'Ranked business card':null,<AiIcon kind={id}/>))}</div>
   <p>Numbers show your card position in the AI Overview. Map ranks are separate.</p>{overlap}
 </aside>;
 if(n('panels'))return <aside className="ov-side" aria-label="1-Box winners">
   <div className="ov-eyebrow"><Crown size={18}/>Winner takes all</div><h3>Who got the only spot?</h3>
   <div className="ov-score">
     <button {...action('own',props)}><b>{n('own')}</b> You</button>
     <button {...action('rival',props)}><b>{n('rival')}</b> Competitors</button>
   </div>
   <div className="ov-split" aria-hidden="true">{n('own')>0&&<span style={{flex:n('own')}}/>}{n('rival')>0&&<span style={{flex:n('rival')}}/>}</div>
   {entries.length?<div className="ov-list"><h4>Competitor 1-Box wins</h4>{entries.map(id=>row(id))}</div>:<p>You won every single-business panel in this scan.</p>}
   {overlap}
 </aside>;
 const best=changes.up[0];
 return <aside className="ov-side" aria-label="Rank changes">
   <div className="ov-eyebrow"><TrendingUp size={18}/>Rank changes</div><h3>Since {previous.from}</h3>
   <div className="ov-stat">+{positions(gained)} gained</div>
   <div className="ov-list">
     {row('up','Improved',<ArrowUp size={16}/>)}{row('same','Unchanged',<Minus size={16}/>)}
     {row('down','Declined',<ArrowDown size={16}/>)}{row('entered','New to the top 3',<TrendingUp size={16}/>)}
   </div>
   <p>Only locations with a numeric rank in both scans count toward positions gained. A new top 3 win can also come from outside the recorded list.</p>
   {best&&<button className="ov-cross ov-best" onClick={()=>props.select(best.p)}><strong><TrendingUp size={17}/>Biggest gain<ChevronRight size={16}/></strong><span>{best.p.key} moved from <b>#{best.was.local} to #{best.p.local}</b>, up {positions(best.delta)}.</span></button>}
 </aside>
}
export function PinChange({p,back,client}){
 const was=byPin.get(p)?.was,shift=changes.moves.get(p.key);
 return <>
  <button className="ov-back" onClick={back}><ArrowLeft size={15}/>Summary</button>
  {isPanel(p)&&<div className={'ov-note '+(p.kind==='own_onebox'?'ov-own':'ov-rival')}>
    <strong><Crown size={16}/>{p.kind==='own_onebox'?'You':panelOwner(p)||'A competitor'} won the 1-Box</strong>
    No map pack. Google showed one business here.{was?.kind==='ranked'&&' Your '+loc(was)+' rank on '+previous.from+' has no current rank to compare.'}
  </div>}
  {shift&&<div className="ov-note"><strong>{loc(was)} → {loc(p)} · {shift.delta>0?'Up':'Down'} {positions(Math.abs(shift.delta))}</strong>
    {n('entered')>0&&groups.get('entered').fn(p)?'Entered the local top 3. ':''}Compared with {previous.from}.
  </div>}
  {!client&&was?.video&&<a className="ov-prior" href={was.video} target="_blank" rel="noopener noreferrer">View recording from {previous.from}<ArrowUpRight size={14}/></a>}
 </>
}
