import {hasAI, historyScans} from './input';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ArrowRight, Columns2, ChevronRight, CircleAlert, History, MapPin, Megaphone, Sparkles, Layers3, X } from 'lucide-react';
import { s, business, all, places, map, top, panel, relative, date, pinName, loc, count, pct, theirAI } from './data';
import {ground} from './Neighborhoods';
import {normalize} from './signals.mjs';
import {localPair,standings} from './territoryRanks.mjs';

const {board,known,results} = standings(all,business);
const opponents = places.filter(row=>normalize(row.name)!==normalize(business));
const defaultRival = board.find(row=>!row.mine)?.name ?? opponents[0]?.name;
const hasLocal = Boolean(defaultRival || board.length || all.some(p=>p.kind==='own_onebox'));
const previous=historyScans.at(-1);

// The earlier lists are partial. Compare only the explicitly measured target,
// at the exact same coordinates, with the same search and capture settings.
function priorGrid(h) {
  const scope = ['targetBusiness','targetDomain','targetType','network','keyword','city','stateCode','centerLat','centerLng','spacingKm','gridSize','totalPins'];
  if (!h || !scope.every(k => s[k] === h[k]) || !(Date.parse(h.createdAt) < Date.parse(s.createdAt)) ||
      ![h,s].every(x => x.status === 'COMPLETED' && x.completedPins === s.totalPins && !x.failedPins && x.pins?.length === s.totalPins)) return null;
  const byKey = new Map(h.pins.map(p => [p.key,p]));
  return all.every(p => {
    const q = byKey.get(p.key);
    return q?.status === 'COMPLETED' && p.row === q.row && p.col === q.col && p.lat === q.lat && p.lng === q.lng;
  }) ? byKey : null;
}
const prior = priorGrid(previous);
const paid = (p,n) => p.ads?.some(a => a.name === n);
const advertisers = Array.from(new Set(all.flatMap(p => (p.ads || []).map(a => a.name))))
  .filter(n => n && n !== business)
  .map(name => ({name, total: count(p => paid(p,name))}))
  .sort((a,b) => b.total-a.total || a.name.localeCompare(b.name));
const outsideList = advertisers.filter(a => !opponents.some(x => x.name === a.name));
const box = p => panel(p) || p.kind === 'own_onebox';
const tests = {
  local: (p,n) => n === business ? !box(p) && top(p) : !box(p) && p.competitors.slice(0,3).includes(n),
  ai: (p,n) => n === business ? !!p.ai : p.shown && p.names.includes(n),
  ads: paid
};
const choices = [['local','Local ranks',MapPin],['ai','AI inclusion',Sparkles],['ads','Paid ads',Megaphone]];
const buckets = [
  ['mine','You only'],['theirs','Rival only'],['both','Both'],['neither','Neither'],['review','Review']
];
const describe = (p,mode,n) => mode==='ai' ? theirAI(p,n) : paid(p,n) ? 'Ad seen' : 'No match';
const showCount = (value,den) => den ? pct(value,den) : '—';
const level = (p,mode) => mode === 'ai' ? p.ai ? 'In AI' : p.shown ? 'Absent' : 'No AI' : box(p) ? p.kind === 'own_onebox' ? 'Own panel' : 'Other panel' : loc(p);
function changes(mode) {
  if (!prior || mode === 'ads') return null;
  const isAI = mode === 'ai';
  if (isAI && previous.trackAiOverviews !== true) return null;
  const valid = p => isAI ? typeof p.ai === 'boolean' && typeof p.shown === 'boolean' && (!p.ai || p.shown) :
    box(p) || p.kind === 'outside' || (p.kind === 'ranked' && Number.isInteger(p.local) && p.local > 0 && p.local <= 20);
  if (!all.every(p => valid(p) && valid(prior.get(p.key)))) return null;
  const hit = p => tests[mode](p,business);
  const was = p => hit(prior.get(p.key));
  const review = p => mode === 'local' && p.review;
  return {
    from: count(was), now: count(hit),
    entries: all.filter(p => !review(p) && hit(p) && !was(p)),
    lost: all.filter(p => !review(p) && !hit(p) && was(p)),
    review: all.filter(review)
  };
}

function Field({mode, rival, group, filtered, movement, open}) {
  const ref = useRef(null);
  const [size, resize] = useState([750,400]);
  const [over, hover] = useState(null);
  const [detail, toggle] = useState(false);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) => resize([e.contentRect.width,e.contentRect.height]));
    observer.observe(ref.current);
    return () => observer.disconnect();
  },[]);
  const [w,h] = size;
  const aspect = map.widthMiles / map.heightMiles;
  // Fit the recorded coordinates, including partial scans and very short spacing.
  const dx = Math.max(...all.map(p=>Math.abs(p.x-.5)*2),.01);
  const dy = Math.max(...all.map(p=>Math.abs(p.y-.5)*2),.01);
  const span = Math.max(...all.map(p=>p.x))-Math.min(...all.map(p=>p.x));
  const steps = Math.max(...all.map(p=>p.col))-Math.min(...all.map(p=>p.col));
  const rowSpan = Math.max(...all.map(p=>p.y))-Math.min(...all.map(p=>p.y));
  const rows = Math.max(...all.map(p=>p.row))-Math.min(...all.map(p=>p.row));
  const stride = Math.min(span && steps ? span/steps : 1, rowSpan && rows ? rowSpan/rows/aspect : 1);
  const width = Math.max(1,Math.min(Math.max(w,h*aspect), (w-76)/dx, (h-68)*aspect/dy));
  const badge = Math.min(w<390?50:58, Math.max(40,width*stride*.80));
  const local = mode==='local';
  const base = map.aerial && detail ? ground('aerial',map.aerial) : ground('dark',map.image);
  const enabled = new Set(filtered);
  const read = p => {
    if(!local) return 'You '+describe(p,mode,business)+' · Rival '+describe(p,mode,rival);
    const {left,right} = localPair(results.get(p),rival);
    const label = v => v==='?'?'Review':v==='—'?'No top-three rank':/^\d+$/.test(v)?'#'+v:v;
    return 'You '+label(left)+(rival?' · Rival '+label(right):'');
  };
  return <div className="tr-field">
    <div className="tr-geo" ref={ref} aria-label="Competitive visibility by search location" role="group">
      <div className="tr-viewport">
        <div className="tr-canvas" style={{minWidth:Math.ceil(dx*45/stride+76),minHeight:Math.ceil(dy*45/stride/aspect+68)}}>
          <div className="tr-tile" style={{width:Math.max(width,45/stride),aspectRatio:aspect,'--tr-size':badge+'px'}}>
            <div aria-hidden="true" className={'geo-ground tr-ground'+(base.night?' osm-night':'')+(base.wide?' wide':'')+(detail?' tr-detail':'')}
              style={{backgroundImage:'url('+base.image+')'}}/>
            {all.map(p => {
              const id = group(p);
              const name = buckets.find(b => b[0]===id)[1];
              const lost = movement?.lost.includes(p);
              const text = pinName(p)+'. '+read(p)+'. '+name+(lost?'. Lost visibility since the previous scan.':'');
              const {left,right,winner} = local ? localPair(results.get(p),rival) : {
                left:id==='review'?'?':tests[mode](p,business)?'✓':'—',
                right:id==='review'?'?':tests[mode](p,rival)?'✓':'—',
                winner:id==='mine'||id==='theirs'?id:''
              };
              return <button type="button" key={p.key} className={'tr-pin'+(winner?' tr-'+winner:'')+(enabled.has(p)?'':' tr-muted')}
                disabled={!enabled.has(p)} title={text} aria-label={text}
                onMouseEnter={()=>hover(p)} onMouseLeave={()=>hover(null)} onFocus={()=>hover(p)} onBlur={()=>hover(null)}
                onClick={()=>open(p,filtered,local && p.review ? 'review' : mode==='ads' && p.frame?.openingAd===rival ? 'opening' : 'summary')}
                style={{left:100*p.x+'%',top:100*p.y+'%'}}>
                <span data-value={left}>{left}</span>
                {rival&&<span data-value={right}>{right}</span>}
                {lost && <i title="Lost visibility"><ArrowDownRight size={11}/></i>}
              </button>;
            })}
          </div>
        </div>
      </div>
      <small>{map.aerial && detail ? map.aerialCredit : map.credit}</small>
    </div>
    <div className="tr-readout">
      {over && enabled.has(over) ? <><strong>{pinName(over)}</strong><span className="tr-relative">{relative(over)}</span><b>{read(over)}</b></> :
      <><span className="tr-key">You</span>{rival&&<span className="tr-key" title={rival}>Rival</span>}
        <span className="tr-help">{local?'Bright side ranks first':'✓ Appears'}</span>
        {movement?.lost.length>0 && <b><ArrowDownRight size={13}/> Lost visibility</b>}</>}
      {(map.aerial || base.night) && <button type="button" className="tr-detail-toggle" aria-pressed={detail}
        title={map.aerial?'Switch satellite imagery on or off':'Emphasize street labels on the dark map'}
        onClick={()=>toggle(v=>!v)}><Layers3 size={13}/>{map.aerial?'Satellite':'Street labels'}</button>}
    </div>
  </div>;
}

function Leaders({rival,selected,onSelect,clear}) {
  return <div className="tr-leaders">
    <div className="tr-caption"><h3>Who ranks first?</h3>
      {selected?<button onClick={clear}>Show all<X size={13}/></button>:<span>{known} of {all.length} confirmed</span>}
    </div>
    <div className="tr-board">
      {board.map(row=>{
        const color = row.mine?'tr-mine':row.key===normalize(rival)?'tr-theirs':'tr-neither';
        return <button type="button" key={row.key} className={color} onClick={()=>onSelect(row)}
          aria-pressed={row===selected} aria-label={row.name+' ('+row.pins.length+')'}>
          <i/><span>{row.name}{row.mine&&<small> You</small>}</span>
          <strong>{row.pins.length}</strong><b>{pct(row.pins.length,known)}</b>
          <em style={{width:100*row.pins.length/known+'%'}}/>
        </button>;
      })}
    </div>
    <p aria-live="polite">{selected ? 'Highlighting '+selected.pins.length+' first-place '+(selected.pins.length===1?'win':'wins')+' for '+selected.name+'.' :
      !known?'No confirmed first-place ranks.': 'Select a business to highlight its first-place wins.'}</p>
  </div>;
}

export default function Territory({open,compare,jump}) {
  const [rival,pick] = useState(defaultRival || (!hasLocal && advertisers[0]?.name) || '');
  const [mode,choose] = useState(hasLocal ? 'local' : 'ads');
  const [active,filter] = useState('');
  const area = useRef(null);
  if (!rival && !hasLocal) return null;
  const local = mode==='local';
  const first = local && board.find(row=>active==='first:'+row.key);
  const test = tests[mode];
  const ours = p => local ? !!results.get(p).mine : test(p,business);
  const theirs = p => local ? results.get(p).positions.has(normalize(rival)) : test(p,rival);
  const n = count(ours), m = count(theirs);
  const multiple = opponents.some(x => x.name === rival);
  const movement = changes(mode);
  function group(p) {
    if (local && results.get(p).review) return 'review';
    if (mode === 'ai' && (typeof p.shown !== 'boolean' || (p.shown && (typeof p.ai!=='boolean' || !p.names?.length)))) return 'review';
    if (mode === 'ads' && !p.adsKnown) return 'review';
    return ours(p) ? theirs(p) ? 'both' : 'mine' : theirs(p) ? 'theirs' : 'neither';
  }
  const filtered = first ? first.pins : all.filter(p=>!active || group(p)===active);
  function highlight(row) {
    if (!row.mine) pick(row.name);
    filter(row===first?'':'first:'+row.key);
  }
  const cost = count(p => paid(p,rival) && top(p));
  const selected = buckets.find(b=>b[0]===active);
  function switchRival(name,kind) {
    pick(name);
    choose(kind || (opponents.some(x => x.name === name) ? mode : 'ads'));
    filter('');
  }
  function focusAd(name) {
    switchRival(name,'ads');
    if (area.current.getBoundingClientRect().top < -90) area.current.scrollIntoView({block:'start'});
  }
  // Report present-day evidence in the lost area without inferring who displaced whom.
  const panelLoss = movement?.lost.find(p => mode==='local' && panel(p) && p.competitors?.length === 1);
  const visibleAtLoss = movement?.lost.filter(theirs) || [];
  const missingAnswers = movement?.lost.filter(p => mode==='ai' && !p.shown) || [];
  const lossNote = panelLoss ? panelLoss.key+' now shows a single panel for '+panelLoss.competitors[0]+'.' :
    visibleAtLoss.length ? rival+' appears at '+visibleAtLoss.length+' of the '+movement.lost.length+' locations you lost.' : '';
  function show(list,label,layer = mode) {
    if (list.length) jump({label,id:'territory-'+rival+'-'+mode+'-'+label,fn:p=>list.some(x=>p.key===x.key),layer});
  }
  const explanations = {
    local:'A dash means no top-three rank was captured. A question mark flags results for review.'+
      (all.some(box)?' Single-business panels (1-Box or NF) are excluded from both counts.':''),
    ai:'Inclusion counts a business in the answer or its cards. If Google showed no AI Overview, neither business appears.',
    ads:'Exact advertiser names across search, Local Services and Finder. Each business counts once per location. Ad positions can vary.'
  };
  return <section className="tr-wrap panel" aria-label="Competitive territory" ref={area}>
    <div className="tr-head">
      <h2>Competitive territory</h2>
      {(rival||outsideList.length>0)&&<div className="tr-actions">
        <select aria-label="Choose competitor" value={rival} onChange={e=>switchRival(e.target.value)}>
          {!rival&&<option value="">Choose advertiser</option>}
          <optgroup label="Search competitors">{opponents.map(p=><option key={p.name}>{p.name}</option>)}</optgroup>
          {outsideList.length>0 && <optgroup label="Advertisers only">{outsideList.map(p=><option key={p.name}>{p.name}</option>)}</optgroup>}
        </select>
        {multiple ? <button onClick={()=>compare(rival)}><Columns2 size={15}/>Compare local ranks</button> :
          rival&&<button onClick={()=>show(all.filter(theirs),rival+' ads','ads')}><MapPin size={15}/>Map ad locations</button>}
      </div>}
    </div>
    <div className="tr-match">
      <div className="tr-chart">
        <div className="tr-switch" aria-label="Visibility surface" role="group">
          {choices.filter(([k])=>k!=='ai'||hasAI).map(([id,name,Icon])=><button key={id} aria-pressed={mode===id} disabled={!multiple && !(id==='local'&&hasLocal) && !(id==='ads'&&rival)}
            onClick={()=>{if(id==='local'&&!multiple)pick(defaultRival||'');choose(id);filter('')}}><Icon size={15}/>{name}</button>)}
        </div>
        <Field {...{mode,rival,group,filtered,movement,open}}/>
      </div>
      <div className="tr-side">
        {local&&<Leaders rival={rival} selected={first} onSelect={highlight} clear={()=>filter('')}/>}
        <div className="tr-caption"><h3>{local?'Top-three coverage':'Location coverage'}</h3>
          <span>All {all.length} locations</span></div>
        <div className="tr-score" aria-live="polite">
          {[[business,n,'mine'],[rival,m,'theirs']].filter(([name])=>name).map(([name,num,kind])=><div key={kind} className={'tr-'+kind}>
            <div><strong title={name}>{name}</strong><span>{num} of {all.length}</span><b>{showCount(num,all.length)}</b></div>
            <i><span style={{width:showCount(num,all.length)}}/></i>
          </div>)}
        </div>
        {rival&&<div className="tr-filters">
          {buckets.map(([id,label])=>{
            const num=count(p=>group(p)===id);
            if (id==='review'&&!num) return null;
            return <button key={id} aria-pressed={active===id} className={'tr-'+id} disabled={!num}
              onClick={()=>filter(a=>a===id?'':id)}>
              <i/>{label}<strong>{num}</strong>{active===id?<X size={14}/>:<ChevronRight size={14}/>}
            </button>;
          })}
        </div>}
        <p>{explanations[mode]}</p>
        {selected && <button className="tr-link" onClick={()=>show(filtered,selected[1]+' · '+rival)}>
          Open {filtered.length} {filtered.length===1?'location':'locations'} on the main map <ArrowRight size={15}/></button>}
      </div>
    </div>
    {movement && <div className="tr-shift">
      <div className="tr-shift-head"><History size={16}/><h3>{mode==='local'?'Your local top 3':'Your AI inclusion'}</h3>
        <span>{date(previous.createdAt)} to {date()}</span><b>{movement.from} → {movement.now} locations</b>
      </div>
      <div className="tr-tags">
        {[[movement.lost,'Lost',ArrowDownRight,'loss'],[movement.entries,'Gained',ArrowUpRight,'gain'],[movement.review,'Check',CircleAlert,'check']].map(([list,title,Icon,tone])=>
          list.length>0 && <div key={tone} className={'tr-'+tone}><span><Icon size={14}/>{title}</span>
            {list.slice(0,5).map(p=><button key={p.key} onClick={()=>open(p,list,tone==='check'?'review':'summary')}>
              {p.key} <span>{level(prior.get(p.key),mode)} → {tone==='check'?'Review':level(p,mode)}</span></button>)}
            {list.length>5 && <button onClick={()=>show(list,title+' visibility')}>View all {list.length}</button>}
          </div>)}
      </div>
      <small>{lossNote && <strong>{lossNote} </strong>}
        {mode==='local' ? 'A single-business panel has no top-three rank. ' : missingAnswers.length ? 'Google showed no AI Overview at '+missingAnswers.length+' of the lost locations. ' : ''}
        Changes use your results at matching coordinates.
      </small>
    </div>}
    {advertisers.length>0 && <div className="tr-paid">
      <div><h3><Megaphone size={16}/>Ad pressure</h3>
        <p>{!rival?'Choose an advertiser to see its locations.':rival+' '+(cost ? 'advertised at '+cost+' of your '+count(top)+' local top-three locations.' : 'had no exact ad match at your local top-three locations.')}</p>
      </div>
      <div className="tr-adlist">
        <small>Most frequent advertisers · locations</small>
        {advertisers.slice(0,3).map(a=><button key={a.name} title={a.name} onClick={()=>focusAd(a.name)}
          aria-pressed={mode==='ads'&&rival===a.name}><span>{a.name}</span><b>{a.total}</b><ArrowUpRight size={14}/></button>)}
      </div>
    </div>}
  </section>;
}
