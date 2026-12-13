import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ArrowRight, Columns2, ChevronRight, CircleAlert, History, MapPin, Megaphone, Sparkles, Video, X } from 'lucide-react';
import { s, business, all, places, map, miles, top, panel, relative, date, pinName, loc, count, pct, theirLocal, theirAI } from './data';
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
const outsideList = advertisers.filter(a => !places.some(x => x.name === a.name));
const box = p => panel(p) || p.kind === 'own_onebox';
const tests = {
  local: (p,n) => n === business ? !box(p) && top(p) : !box(p) && p.competitors.slice(0,3).includes(n),
  ai: (p,n) => n === business ? !!p.ai : p.shown && p.names.includes(n),
  ads: paid
};
const choices = [['local','Local top 3',MapPin],['ai','AI inclusion',Sparkles],['ads','Paid ads',Megaphone]];
const buckets = [
  ['mine','You only','You'],['theirs','Rival only','Rival'],
  ['both','Both','Both'],['neither','Neither','–'],['review','Review','?']
];
const describe = (p,mode,n) => {
  if (mode === 'ai') return theirAI(p,n);
  if (mode === 'ads') return paid(p,n) ? 'Ad seen' : 'No match';
  if (p.review) return 'Review';
  if (box(p)) return p.kind === 'own_onebox' ? n === business ? '1-Box' : '—' : p.competitors[0] === n ? '1-Box' : '—';
  return theirLocal(p,n);
};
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

function Field({mode, rival, active, group, filtered, movement, open}) {
  const ref = useRef(null);
  const [size, resize] = useState([750,400]);
  const [over, hover] = useState(null);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) => resize([e.contentRect.width,e.contentRect.height]));
    observer.observe(ref.current);
    return () => observer.disconnect();
  },[]);
  const [w,h] = size;
  const aspect = map.widthMiles / map.heightMiles;
  const span = Math.max(miles,(s.gridSize-1)*miles);
  const width = Math.max(1,Math.min(Math.max(w,h*aspect),(Math.min(w,h)-66)*map.widthMiles/span));
  const dia = Math.min(w < 390 ? 38 : 46, width*miles/map.widthMiles*.58);
  const read = p => 'You ' + describe(p,mode,business) + ' · Rival ' + describe(p,mode,rival);
  const unmasked = p => !active || filtered.includes(p);
  return <div className="tr-field">
    <div className="tr-geo" ref={ref} aria-label="Competitive visibility by search location" role="group">
      <div className="tr-tile" style={{width,height:width/aspect,backgroundImage:'url('+map.image+')','--tr-size':dia+'px'}}>
        {all.map(p => {
          const id = group(p);
          const [code,name,token] = buckets.find(b => b[0] === id);
          const lost = movement?.lost.includes(p);
          const text = pinName(p) + '. ' + name + '. ' + read(p) + (lost ? '. Lost visibility since the previous scan.' : '');
          return <button type="button" key={p.key} className={'tr-pin tr-'+code + (unmasked(p) ? '' : ' tr-muted')}
            disabled={!unmasked(p)} title={text} aria-label={text}
            onMouseEnter={()=>hover(p)} onMouseLeave={()=>hover(null)} onFocus={()=>hover(p)} onBlur={()=>hover(null)}
            onClick={()=>open(p,filtered,mode === 'local' && p.review ? 'review' : mode === 'ads' && p.frame?.openingAd === rival ? 'opening' : 'summary')}
            style={{left:(100*p.x)+'%',
              top:(100*p.y)+'%'}}>
            <span key={mode+rival+id}>{token}</span>
            {lost && <i title="Lost visibility"><ArrowDownRight size={11}/></i>}
          </button>;
        })}
      </div>
      <small>{map.credit}</small>
    </div>
    <div className="tr-readout">
      {over && unmasked(over) ? <><strong>{pinName(over)}</strong><span>{relative(over)}</span><b>{read(over)}</b></> :
      <><Video size={15}/><span>Open a pin to inspect the search</span>{movement?.lost.length > 0 && <b><ArrowDownRight size={13}/> Lost visibility</b>}</>}
    </div>
  </div>;
}

export default function Territory({open,compare,jump}) {
  const [rival,pick] = useState(places[0]?.name || advertisers[0]?.name);
  const [mode,choose] = useState(places.length ? 'local' : 'ads');
  const [active,filter] = useState('');
  const area = useRef(null);
  if (!rival) return null;
  const test = tests[mode];
  const ours = p => test(p,business);
  const theirs = p => test(p,rival);
  const n = count(ours), m = count(theirs);
  const multiple = places.some(x => x.name === rival);
  const movement = changes(mode);
  function group(p) {
    if (mode === 'local' && (p.review || (!box(p) && p.competitors.length < 3))) return 'review';
    if (mode === 'ai' && (typeof p.shown !== 'boolean' || (p.shown && !p.names?.length))) return 'review';
    if (mode === 'ads' && !p.adsKnown) return 'review';
    return ours(p) ? theirs(p) ? 'both' : 'mine' : theirs(p) ? 'theirs' : 'neither';
  }
  const filtered = all.filter(p => !active || group(p) === active);
  const cost = count(p => paid(p,rival) && top(p));
  const selected = buckets.find(b=>b[0]===active);
  function switchRival(name,kind) {
    pick(name);
    choose(kind || (places.some(x => x.name === name) ? mode : 'ads'));
    filter('');
  }
  function focusAd(name) {
    switchRival(name,'ads');
    if (area.current.getBoundingClientRect().top < -90) area.current.scrollIntoView({block:'start'});
  }
  const retake = all.filter(p => group(p)==='theirs');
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
    local:'Only ranked top-three results count. Single-business panels are separate. A question mark flags an incomplete or disputed result.',
    ai:'Inclusion counts a business in the answer or its cards. If Google showed no AI Overview, neither business appears.',
    ads:'Exact advertiser names across search, Local Services and Finder. Each business counts once per location. Ad positions can vary.'
  };
  return <section className="tr-wrap panel" aria-label="Competitive territory" ref={area}>
    <div className="tr-head">
      <h2>Competitive territory</h2>
      <div className="tr-actions">
        <select aria-label="Choose competitor" value={rival} onChange={e=>switchRival(e.target.value)}>
          <optgroup label="Search competitors">{places.map(p=><option key={p.name}>{p.name}</option>)}</optgroup>
          {outsideList.length>0 && <optgroup label="Advertisers only">{outsideList.map(p=><option key={p.name}>{p.name}</option>)}</optgroup>}
        </select>
        {multiple ? <button onClick={()=>compare(rival)}><Columns2 size={15}/>Compare local ranks</button> :
          <button onClick={()=>show(all.filter(theirs),rival+' ads','ads')}><MapPin size={15}/>Map ad locations</button>}
      </div>
    </div>
    <div className="tr-match">
      <div className="tr-chart">
        <div className="tr-switch" aria-label="Visibility surface" role="group">
          {choices.filter(([k])=>k!=='ai'||hasAI).map(([id,name,Icon])=><button key={id} aria-pressed={mode===id} disabled={!multiple && id!=='ads'}
            onClick={()=>{choose(id);filter('')}}><Icon size={15}/>{name}</button>)}
        </div>
        <Field {...{mode,rival,active,group,filtered,movement,open}}/>
      </div>
      <div className="tr-side">
        <h3>Location coverage</h3>
        <div className="tr-score" aria-live="polite">
          {[[business,n,'mine'],[rival,m,'theirs']].map(([name,num,kind])=><div key={kind} className={'tr-'+kind}>
            <div><strong title={name}>{name}</strong><span>{num} of {all.length}</span><b>{showCount(num,all.length)}</b></div>
            <i><span style={{width:showCount(num,all.length)}}/></i>
          </div>)}
        </div>
        <div className="tr-filters">
          {buckets.map(([id,label])=>{
            const num=count(p=>group(p)===id);
            if (id==='review'&&!num) return null;
            return <button key={id} aria-pressed={active===id} className={'tr-'+id} disabled={!num}
              onClick={()=>filter(a=>a===id?'':id)}>
              <i/>{label}<strong>{num}</strong>{active===id?<X size={14}/>:<ChevronRight size={14}/>}
            </button>;
          })}
        </div>
        <p>{explanations[mode]}</p>
        {selected ? <button className="tr-link" onClick={()=>show(filtered,selected[1]+' · '+rival)}>
          Open {filtered.length} {filtered.length===1?'location':'locations'} on the main map <ArrowRight size={15}/></button> :
          retake.length ? <button className="tr-link" onClick={()=>filter('theirs')}>
            Isolate {retake.length} rival-only {retake.length===1?'location':'locations'} <ArrowRight size={15}/></button> :
          <span className="tr-zero">No locations exclusive to this rival.</span>}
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
        <p>{rival} {cost ? 'advertised at '+cost+' of your '+count(top)+' local top-three locations.' : 'had no exact ad match at your local top-three locations.'}</p>
      </div>
      <div className="tr-adlist">
        <small>Most frequent advertisers · locations</small>
        {advertisers.slice(0,3).map(a=><button key={a.name} title={a.name} onClick={()=>focusAd(a.name)}
          aria-pressed={mode==='ads'&&rival===a.name}><span>{a.name}</span><b>{a.total}</b><ArrowUpRight size={14}/></button>)}
      </div>
    </div>}
  </section>;
}
