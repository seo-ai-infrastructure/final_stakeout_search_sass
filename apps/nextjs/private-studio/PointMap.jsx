import {AiIcon,AiMark,Beacon,Crown,Movement,summary,summaryFilters} from './Overview';
import {isPanel,panelOwner,aiKind,aiDescription,aiLabels} from './overview.mjs';
import {bands,noPackBand,rankMark} from './mapLayers.mjs';
const noPackBands=['aipack','nopack'];
import {center,CenterPin,Radius} from './MapReference';
import {Neighborhoods,AreaKey,useAreas,ground} from './Neighborhoods';
import {intel,lenses,getLens,isReality,scoreLens,filterFor} from './experience';
import {inPack} from './signals.mjs';
import {Opportunities} from './Highlights';
import {byKey,changes,previous,preference,remember,swipe,suggested} from './insights';
import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import React, { useState as state, useRef as ref, useEffect as effect, useLayoutEffect as layout } from 'react';
import { ArrowRight, ArrowLeft, Check, MapPin, Maximize2, Minimize2, Plus, Minus, LocateFixed, Layers3, Play, Sparkles, Phone, X, SlidersHorizontal } from 'lucide-react';
import { s, map, all, business, miles, count, pinName, panel, top, ai, loc, aival, localColor, co, filters, groups, legends, symbol, theirLocal } from './data';
import { Menu } from './ui';
import { ChevronsLeftRight, ArrowLeftRight, Columns2 } from 'lucide-react';
import {Rail,Heat,FloatView,paid,rankInScan,stages} from './Replay';
import {Flame,Blend,Scan,PanelTopOpen} from 'lucide-react';
import Landscape from './Landscape';
export default function PointMap({
  selected,
  p,
  select,
  layer,
  setLayer,
  active,
  setFilter,
  big,
  setBig,
  inspect,
  opponent,
  setOpponent,
  client, replay, move:walk,choose,open,heightMap,tilt
}) {
  const [heat,heatOn]=state(()=>preference('heat',false)===true),[clean,focus]=state(false);
  effect(()=>{if(!big)focus(false)},[big]);
  const replaying=replay.step>=0,dual=layer==='dual';
  const view = ref(),
    drag = ref(),
    [zoom, zoomTo] = state(1),
    [offset, pan] = state([0, 0]),
    [size, resize] = state([900, 450]);
  layout(() => {
    const ob = new ResizeObserver(([a]) => resize([a.contentRect.width, a.contentRect.height]));
    ob.observe(view.current);
    return () => ob.disconnect();
  }, []);
  const [w, h] = size,
    aspect = map.widthMiles / map.heightMiles;
  // Keep the entire pin footprint inside the viewport, even in portrait mode.
  const span = Math.max(.001,miles,...all.map(p=>2*Math.max(Math.abs(p.x-.5)*map.widthMiles,Math.abs(p.y-.5)*map.heightMiles)));
  const overviewGrid=!big&&!replaying&&['local','dual','ai'].includes(layer);
  const base = Math.max(1, Math.min(Math.max(w, aspect * h), Math.min(w - 60, h - (overviewGrid ? 164 : w < 600 ? 158 : 116)) * map.widthMiles / span));
  const world = base * zoom,
    cell = world * miles / map.widthMiles,
    px = Math.max(16, Math.min(w < 500 ? 34 : 42, cell * .56));
  effect(() => {
    zoomTo(1);
    pan([0, 0]);
  }, [big, active.id]);
  effect(() => {
    if (zoom === 1) return;
    const x = world*(p.x-.5),
      y = world*(p.y-.5)/aspect;
    if (Math.abs(x + offset[0]) > w / 2 - px || Math.abs(y + offset[1]) > h / 2 - px) pan(limit([-x, -y]));
  }, [p.key]);
  const limit = ([x, y], k = zoom) => [x, y].map((v, i) => {
    const b = Math.max(0, (base * k / (i ? aspect : 1) - size[i]) / 2);
    return Math.max(-b, Math.min(b, v));
  });
  const pos = limit(offset);
  function change(k) {
    const z = Math.min(3, Math.max(1, k));
    zoomTo(z);
    pan(z === 1 ? [0, 0] : limit(pos.map(n => n * z / zoom), z));
  }
  const down = e => {
    if (e.target.closest('button,a') || e.button !== 0) return;
    drag.current = [e.clientX - pos[0], e.clientY - pos[1]];
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = e => {
    if (drag.current) pan(limit([e.clientX - drag.current[0], e.clientY - drag.current[1]]));
  };
  const [fraction, slide] = state(()=>{const n=preference('divider',null);return typeof n==='number'&&n>=0&&n<=1?n:null}),
    [swap, flip] = state(()=>preference('swap',false)===true),
    [skin, paint] = state(()=>{const id=preference('skin','dark');return ['aerial','light'].includes(id)&&map[id]?id:'dark'});
  const opportunity=layer==='opportunity';
  const [income,shade]=state(()=>preference('income',true)!==false);
  const [surface,showSurface]=state(false);
  const [motion,toggleMotion]=state(()=>preference('changes',true)!==false);
  const showMotion=!!previous&&!replaying&&!opponent&&['local','dual'].includes(layer);
  effect(()=>{const t=setTimeout(()=>remember('divider',fraction),250);return()=>clearTimeout(t)},[fraction]);
  effect(()=>remember('swap',swap),[swap]);
  const [lensId,pickLens]=state('ads'),[volume,setVolume]=state('all');
  const reality=isReality(layer)&&lenses.length>0,zone=layer==='territory';
  const lens=getLens(layer==='reality'?(active.layer==='reality'?'ads':lensId):layer);
  const split = layer === 'compare'||reality,
    landscape = !replaying && heightMap && ['local', 'ai'].includes(layer);
  const showHeat=!replaying&&!landscape&&heat&&['dual','ai','local'].includes(layer);
  const showIncome=!!map.vintage&&income&&!showHeat&&!replaying;
  const areas=useAreas(showIncome);
  const neighborhoods=landscape&&surface&&!!areas?.data;
  const showRanks=!replaying&&['local','dual'].includes(layer);
  const position = fraction ?? Math.min(.606, .5 + cell / 2 / w),
    divider = w * position;
  const opposing=reality?lens.label:opponent||'AI cards';
  const image = skin === 'dark' ? map.image : map[skin],
    leftName = swap ? opposing : opponent ? business : 'Local rank',
    rightName = swap ? opponent ? business : 'Local rank' : opposing;
  const baseLayer=ground(skin,image);
  const bounds = val => Math.max(0, Math.min(1, val));
  const setX = e => {
    const r = view.current.getBoundingClientRect();
    slide(bounds((e.clientX - r.left) / r.width));
  };
  const scroll = e => {
    const k = e.key;
    const change = {
      Home: 0,
      End: 1,
      ArrowLeft: position - .04,
      ArrowRight: position + .04,
      PageDown: position - .1,
      PageUp: position + .1
    };
    if (k in change) {
      e.preventDefault();
      e.stopPropagation();
      slide(bounds(change[k]));
    }
  };
  const styleList = [['dark', 'Dark'], ['light', 'Light'], ['aerial', 'Aerial']].filter(([id]) => id === 'dark' || map[id]);
  const list = !hasAI?groups.slice(0,1):!replaying&&layer==='opening' ? [['opening','First screen'],...groups.slice(0,2)]:groups.slice(0,2);
  const extras=[['opportunity','Opportunity'],...(lenses.length?[['reality','Reality']]:[]),...(intel.board.length?[['territory','Territory']]:[]),...groups.slice(2)].filter(([id])=>id!=='coverage'||hasAI);
  const compareLegend = opponent ? [['green', '1–3'], ['gold', '4–5'], ['orange', '6–10'], ['red', '11–20+'], ['sky', '1-Box'], ['grey', '— Outside captured list']] : [['green', '1–3'], ['gold', '4–5'], ['orange', '6–10'], ['red', all.some(a => a.local > 10) ? '11–20+' : '20+'], ['sky', '1-Box'], ['purple', 'AI position'], ['cyan', '✓ Included'], ['grey', '— No AI'], ['red', '× Absent']];
  const legend=zone?[]:reality?[...lens.legend,['grey','Unmeasured']]:opportunity?[['green','High'],['gold','Medium'],['cyan','Watch'],['grey','Outside #4–10']]:split?opponent?compareLegend:[...compareLegend,...bands.filter(([key])=>all.some(a=>noPackBand(a)===key))]:dual?[...legends.local.slice(0,-1),['purple','AI card rank'],['cyan','✓ Included'],['grey','– No AI'],['red','× Absent']]:layer==='paid'?[['gold','1–2 ads'],['orange','3+ ads'],['grey','None captured']]:legends[layer];
  const rankLegend=bands.filter(([key])=>key==='trigger'?landscape&&hasAI:all.some(p=>rankMark(p).band===key));
  const aiLegend=Object.entries(aiLabels).filter(([id])=>summary.n(id)).map(([id,t])=>['ov-'+id,t]);
  const legendsShown=showRanks?[...rankLegend,...(dual?aiLegend:[])]:layer==='ai'?aiLegend:legend.filter(([c])=>hasAI||c!=='star');
  const oppColor=['grey','cyan','gold','green'];
  function matches(a,color,label,index){
    if(noPackBands.includes(color))return rankMark(a).band===color;
    if(color.startsWith('ov-'))return aiKind(a)===color.slice(3);
    if(showRanks){
      if(index<rankLegend.length)return color==='trigger'?a.shown===true:rankMark(a).band===color;
      return symbol(a,'ai')[1]===color;
    }
    if(reality)return lens.symbol(a)[1]===color;
    if(opportunity)return oppColor[byKey.get(a.key)?.tier]===color;
    if(layer==='opening'&&color==='cyan')return a.frame?.openingPhone===true;
    if(layer==='paid')return color===(paid(a).length>=3?'orange':paid(a).length?'gold':'grey');
    if(color==='star')return !!a.ai;
    if((dual||split)&&index>=5&&!(split&&opponent))return symbol(a,'ai')[1]===color;
    if(split&&opponent){
      const rank=co(a,opponent);
      const other=panel(a)&&rank?'sky':rank?localColor({local:rank}):'grey';
      return color===other||color===symbol(a,'local')[1];
    }
    return symbol(a,layer)[1]===color;
  }
  const activeName=reality?'Reality':extras.find(([id])=>id===layer)?.[1];
  effect(()=>{if(replaying)tilt(false)},[replaying]);
  function switchTo(id) {
    if (!['local', 'ai'].includes(id)) tilt(false);
    setOpponent('');
    setLayer(id,true);
  }
  function cycle() {
    if (landscape) {
      tilt(false);
      return;
    }
    if (!['local', 'ai'].includes(layer)) switchTo('local');
    tilt(true);
  }
  const cap = (name, isAI) => <span className={'side-label ' + (isAI ? 'b-side' : 'a-side')} title={name}>{isAI && !opponent && !reality ? <Sparkles size={14} /> : <MapPin size={14} />}<strong>{name}</strong></span>;
  return <section className={'mapcard panel ' + skin + (opportunity?' opp-active ':'') + (split ? ' split' : '')+(big&&clean?' rep-clean':'')} aria-label="Visibility map">
  <div className="maptop">
    <h2>{replaying?'Search stages':opponent?'Compare businesses':opportunity?'Opportunity map':zone?'First-place territory':reality?'Green Grid vs. Reality':'Visibility map'}</h2>
    {!opponent&&!replaying&&<button className="rep-quick" onClick={replay.history} aria-label="Play historical Market Replay"><Play size={12} fill="currentColor"/>Market Replay</button>}
    {replaying?<div className="rep-live"><b>0{replay.step+1} / 06</b><strong>{stages[replay.step][1]}</strong><span>{stages[replay.step][4]}</span></div>:<div className="layers" aria-label="Map layers">
     {hasAI&&<button aria-pressed={dual} onClick={()=>switchTo('dual')}><Blend size={15}/>Dual</button>}
     {(hasAI||opponent)&&<button aria-pressed={split} onClick={() => opponent?switchTo('local'):switchTo('compare')}><Columns2 size={15} />Compare</button>}
     {list.map(([id, name]) => <button key={id} aria-pressed={layer === id} onClick={() => switchTo(id)}>
       <span>{name}</span><span className="short">{id === 'ai' ? 'AI' : id === 'local' ? 'Local' : id === 'ads' ? 'Ads' : name}</span></button>)}
     <Menu kind={'extraLayers '+(activeName?'chosen':'')} label={activeName||'More'}><button onClick={()=>switchTo('auto')}>Auto · {suggested==='dual'?'Dual':suggested==='ai'?'AI':'Local'}</button>{extras.map(([id,name])=><button key={id} onClick={()=>switchTo(id)}>{name}{id===layer&&<Check size={14}/>}</button>)}</Menu>
    </div>}
    {big&&<button className="rep-focus" aria-label="Map only" title="Map only" onClick={()=>{focus(true);replay.pause()}}><Scan size={16}/><span>Map only</span></button>}
    <button title={big ? 'Restore map' : 'Expand map'} className="expand" aria-label={big ? 'Exit expanded map' : 'Expand map'} onClick={() => setBig(!big)}>{big ? <Minimize2 /> : <Maximize2 />}</button>
  </div>
  {reality&&!clean&&<div className="li-dial">
    <select aria-label="Compare local rank with" value={lens.id} onChange={e=>{pickLens(e.target.value);setLayer('reality')}}>{lenses.map(l=><option key={l.id} value={l.id}>{l.label}</option>)}</select>
    <span>{lens.hint}</span>
   </div>}
  {landscape&&!clean&&<div className="li-dial li-3d">{[['all','Rank × buying power'],['won','Captured visibility'],['miss','Missed opportunity']].map(([key,name])=><button key={key} aria-pressed={!neighborhoods&&volume===key} onClick={()=>{showSurface(false);setVolume(key)}}>{name}</button>)}
    {areas?.data&&<button aria-pressed={neighborhoods} onClick={()=>{showSurface(true);setVolume('all')}}>Neighborhoods</button>}</div>}
  {!replaying&&!clean&&<div className="geo-bar">
     <div className="geo-controls">
      <button aria-pressed={!landscape} onClick={()=>tilt(false)}>2D</button>
      {all.length>1&&<button aria-label="3D buying power map" aria-pressed={landscape} onClick={()=>{if(!landscape)cycle()}}>3D</button>}
      {map.vintage&&<button className="income-toggle" aria-pressed={showIncome} onClick={()=>{
        if(showHeat){heatOn(false);remember('heat',false)}
        shade(!showIncome);remember('income',!showIncome);if(showIncome)showSurface(false);
      }}>Income</button>}
     </div>
     {showMotion&&!landscape&&motion&&<Movement active={active} layer={layer} setFilter={setFilter}/>}
     {showIncome&&<AreaKey areas={areas}/>}
   </div>}
  <div className="mapview" {...(zoom===1&&!split&&!landscape?swipe(walk):{})} ref={view}>
   {big&&clean&&<div className="rep-minimal"><div><b>{business}</b><small>{s.keyword} · {s.city}, {s.stateCode}</small></div><strong>{replaying?stages[replay.step][1]:dual?'Local rank + AI card':split?(opponent?'Local ranks':reality?'Local vs. '+lens.label:'Local vs. AI'):layer==='opening'?'First screen':groups.find(g=>g[0]===layer)?.[1]}{active.id!==0?' · '+active.label:''}</strong><button aria-label="Restore controls" onClick={()=>focus(false)}><PanelTopOpen size={16}/><span>Controls</span></button></div>}
   {landscape ? <Landscape areas={areas} neighborhoods={neighborhoods} volume={volume} points={all} selected={p} onSelect={select} image={image} background={skin} layer={layer} symbol={symbol} active={active.fn} map={{
        ...map,
        centerLat: s.centerLat,
        centerLng: s.centerLng
      }} /> : <>
   <div className={'drag ' + (zoom > 1 ? 'zoomed' : '')} onPointerDown={down} onPointerMove={move} onLostPointerCapture={() => drag.current = null} onPointerCancel={() => drag.current = null} onPointerUp={() => drag.current = null}>
    <div className="world" style={{
            width: world,
            height: world / aspect,

            marginLeft: pos[0],
            marginTop: pos[1]+(overviewGrid&&w>=600?10:0),
            '--px': px + 'px'
          }}>
     <div className={'geo-ground'+(baseLayer.night?' osm-night':'')+(baseLayer.wide?' wide':'')} style={{backgroundImage:'url('+baseLayer.image+')'}}/>
     <Neighborhoods areas={areas} width="100%" height="100%"/>
     {showRanks&&<><svg className="geo-radius" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><Radius/></svg>
       <CenterPin left={center[0]*100+'%'} top={center[1]*100+'%'}/></>}
     {showHeat&&<Heat layer={layer}/>}
     {split && <div className="wash" style={{
              '--cut': divider - w / 2 - pos[0] + world / 2 + 'px',
              '--left': swap ? (reality?'#8d36233b':'var(--violet-wash)') : 'var(--jade-wash)',
              '--right': swap ? 'var(--jade-wash)' : (reality?'#8d36233b':'var(--violet-wash)')
            }} />}
     {all.map(a => {
              const x=a.x;
              const y=a.y;
              const second = split && w / 2 + pos[0] + world * (x - .5) >= divider !== swap;
              const viewLayer = split ? second ? reality?lens.id:'ai' : 'local' : layer,
                rival = second && opponent,
                rank = rival && co(a, opponent);
              const shift=showMotion&&motion&&!landscape&&changes.moves.get(a.key);
              const owner=zone&&intel.colors.get(a.key);
              const [original, color] = zone?[owner?owner.mine?'You':intel.board.indexOf(owner)+1:'—','grey']:reality&&second?lens.symbol(a):opportunity?[a.local||loc(a),oppColor[byKey.get(a.key).tier]]:layer==='paid'?[paid(a).length,paid(a).length>=3?'orange':paid(a).length?'gold':'grey']:opponent && !second && panel(a) ? ['—', 'grey'] : rival ? rank ? panel(a) ? ['1-Box', 'sky'] : [rank, localColor({
                local: rank
              })] : ['—', 'grey'] : symbol(a, viewLayer);
              const mark=(!replaying&&!rival&&!opponent&&(viewLayer==='local'||dual))?rankMark(a):null;
              const beacon=mark&&isPanel(a);
              const aiIcon=!replaying&&!rival&&viewLayer==='ai'&&!reality;
              const entered=showMotion&&motion&&summary.groups.get('entered')?.fn(a);
              const value=beacon?loc(a):aiIcon?aiDescription(a):mark?.label??original;
              const tip = beacon?'No map pack · '+(panel(a)?panelOwner(a)||'A rival':business)+' won the 1-Box':
                mark&&noPackBand(a)?loc(a)+(noPackBand(a)==='aipack'?' · No regular local pack here':'')+' · '+(a.shown?'AI '+aival(a):'No AI'):
                aiIcon?aiDescription(a):zone?(owner?.name||'Leader unavailable')+' · You '+loc(a):reality?loc(a)+' local · '+scoreLens(a,lens):shift?(shift.delta>0?'Improved ↑':'Declined ↓')+Math.abs(shift.delta)+' · '+loc(shift.was)+' → '+loc(a)+' since '+previous.from+(entered?' · Entered top 3':''):opportunity?loc(a)+' · '+(a.power==null?'No estimate':(100*a.power).toFixed(1)+'% of buying power'):replaying?stages[replay.step][6](a):viewLayer === 'opening' ? (a.chapters[0]?.label || 'No frame') + (a.frame?.openingPhone ? ' · Number visible' : '') : opponent ? theirLocal(a, business) + ' vs ' + theirLocal(a, opponent) : loc(a) + ' local · ' + (a.shown ? 'AI ' + aival(a) : 'No AI');
              return <button key={a.key} disabled={String(active.id).startsWith('ov-')&&!active.fn(a)}
                className={'pin ' + color+(beacon?' ov-panel':aiIcon?' ov-ai ov-'+aiKind(a):'')+(shift?.delta>0?' ov-up':'')+(entered?' ov-entered':'')+(px<25?' ov-small':'')+(mark?' rank-disc':'') + (owner?' li-owner':'') + (String(value).length > 2 ? ' sm' : '') + (value === '1-Box' ? ' box' : '') + (active.fn(a) ? '' : ' dim') + (rival ? ' rival-pin' : '')} style={{
                ...mark?.style,'--ring':'transparent','--owner':owner?.color,'--delay': rankInScan.get(a.key)*480/Math.max(1,all.length-1)+'ms',
                left: 100 * x + '%',
                top: 100 * y + '%'
              }} aria-label={a.key + ', ' + (rival || (zone?'Territory':reality&&second?lens.label:opportunity?'Opportunity':dual?'Local rank':layer==='paid'?'Search ads':null) || groups.find(g => g[0] === viewLayer)?.[1] || 'First screen') + ' ' + value + ', ' + tip} aria-pressed={selected&&p.key === a.key} onClick={() => select(a,clean&&big)}>
         {beacon?<Beacon p={a}/>:aiIcon?<AiMark p={a}/>:<span key={viewLayer} className="rep-num">{value}</span>}
         {entered&&!shift&&px>24&&<b className="rank-delta gain ov-new">NEW</b>}{shift&&<b aria-hidden="true" className={'rank-delta '+(shift.delta>0?'gain':'drop')}>{shift.delta>0?'↑':'↓'}{px>25&&Math.abs(shift.delta)}</b>}{dual&&<AiMark p={a} mini/>}{layer === 'opening' && a.frame?.openingPhone && <i className="phoneDot"><Phone size={11} fill="currentColor" /></i>}{a.review && !rival && (dual||viewLayer === 'local') && <i className="flag">!</i>}
         <span className={'hint ' + (a.row === 0 ? 'below' : '')}>{a.key} · {tip}</span></button>;
            })}
    </div>
   </div>
   {split && <>
    <div className="divider" style={{
            left: Math.max(5, Math.min(w - 5, divider)) + 'px'
          }} role="slider" tabIndex={0} aria-label={'Compare ' + leftName + ' and ' + rightName} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(position * 100)} aria-valuetext={Math.round(position * 100) + '% ' + leftName} onKeyDown={scroll} onPointerDown={e => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setX(e);
          }} onPointerMove={e => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) setX(e);
          }} onDoubleClick={() => slide(null)}>
     <span className="grip" style={{
              marginLeft: Math.max(0, 24 - divider) - Math.max(0, divider - w + 24)
            }}><ChevronsLeftRight size={23} /></span>
    </div>
    <div className="map-compare-labels">
     {cap(leftName, swap)}
     <button title="Swap comparison sides" aria-label="Swap comparison sides" onClick={() => flip(!swap)}><ArrowLeftRight size={15} /></button>
     {cap(rightName, !swap)}
    </div>
   </>}
   <div className="zoom"><button aria-label="Zoom in" onClick={() => change(zoom + .25)} disabled={zoom >= 3}><Plus /></button><button aria-label="Zoom out" onClick={() => change(zoom - .25)} disabled={zoom <= 1}><Minus /></button><button aria-label="Recenter and reset zoom" onClick={() => {
            change(1);
            slide(null);
          }}><LocateFixed /></button></div>
   </>}
   {showHeat&&<div className="rep-heatlabel">Estimated between pins · {layer==='ai'?'AI inclusion':'Local top 3'}</div>}
   {big&&!clean&&<FloatView p={p} step={replay.step} inspect={()=>replaying?replay.open(p):inspect(opponent?'compare':layer==='opening'?'opening':'summary')} move={walk}/>}
   {replaying?<div className="rep-marker">{stages[replay.step][4]}</div>:<div className="filters"><Menu kind="filter" label={<><SlidersHorizontal size={14} /><span>{active.label}</span><em>{count(active.fn)}</em></>}>
     {!opponent&&!landscape&&['local','dual','ai'].includes(layer)&&summaryFilters(layer).map(f=>
       <button key={f.id} onClick={()=>setFilter(f)}>{active.id===f.id?<Check size={14}/>:<i/>}{f.label}<em>{f.points.size}</em></button>)}
     {filters.filter(f=>hasAI||!["coverage","ai"].includes(f.layer)).filter(f=>count(f.fn)||f.id===0).filter(f => !client || [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 17, 22, 23, 24, 30, 31, 32, 33, 34].includes(f.id)).map(f => <button key={f.id} onClick={() => {
            tilt(false);
            setFilter(f);
          }} disabled={!count(f.fn)}>{active.id === f.id ? <Check size={14} /> : <i />}{f.label}<em>{count(f.fn)}</em></button>)}
   </Menu>{active.id !== 0 && <button className="clear" aria-label="Clear filter" onClick={() => setFilter(filters[0])}><X size={14} /></button>}</div>}
   <div className="mapstyles">
    {!replaying&&!landscape&&all.length>2&&['dual','ai','local'].includes(layer)&&<button className="heatBtn" aria-pressed={showHeat} aria-label="Estimated heatmap" title="Estimated heatmap" onClick={()=>{heatOn(!heat);remember('heat',!heat)}}><Flame size={16}/><span>Heat</span></button>}
    <Menu kind="basemap" label={<><Layers3 size={15} /><span>{styleList.find(([id]) => id === skin)?.[1]}</span></>}>
      {styleList.map(([id, t]) => <button key={id} onClick={() => {paint(id);remember('skin',id)}}><span className="skinSample" style={{
              backgroundImage: 'url(' + (id === 'dark' ? map.image : map[id]) + ')'
            }} />{t}{skin === id && <Check size={15} />}</button>)}
    </Menu>
   </div>
   <span className="source">{skin === 'aerial' ? map.aerialCredit : map.credit}</span>
  </div>
  {landscape&&<div className="li-key">{neighborhoods?'Neighborhood height shows owner-occupied homes. Blue shading shows median household income.':'Column height shows buying power. The circle shows placement.'}</div>}
  {landscape&&!neighborhoods&&<div className="bp-readout"><strong>{p.key} · {p.power==null?'No estimate':(100*p.power).toFixed(2)+'% of buying power'}</strong><span>Height by share · Color by {layer==='ai'?'AI result':'local rank'} · {count(a=>a.power!=null)}/{all.length} estimated</span><details><summary>Method</summary>Owner-occupied homes × median household income per Census tract, divided among pins in that tract. Flat markers lack an estimate. Shares stay fixed across filters.</details></div>}
  {zone&&!clean&&<div className="li-zones">{intel.board.map((r,i)=>{
    const f=filterFor(r.name,r.keys,'territory');
    return <button key={r.name} aria-pressed={active.id===f.id} style={{'--owner':r.color}} onClick={()=>setFilter(active.id===f.id?filters[0]:f)}><b>{r.mine?'You':i+1}</b>{r.name}<strong>{r.keys.length}</strong></button>
   })}</div>}
  {reality&&!clean&&<div className="li-key">{p.key} · Local {loc(p)} <span>{scoreLens(p,lens)}</span></div>}
  {!replaying&&!zone&&<div className="legend"  aria-label="Filter map pins">
   {showMotion&&!landscape&&changes.moves.size>0&&<button className="change-toggle" aria-pressed={motion} onClick={()=>{remember('changes',!motion);toggleMotion(!motion)}}>↑↓ Since {previous.from}</button>}
   {legendsShown.map(([color,t,fill,edge],i)=>{
     const fn=a=>matches(a,color,t,i),n=count(fn),id='legend-'+layer+i;
     const current=active.id===id;
     const text=fill||color.startsWith('ov-')?t:t==='1–3'&&all.some(p=>p.kind==='own_onebox')?'1–3 incl. own panel':t==='1-Box (single business)'?'Other panel':t==='No overview'||t.includes('No AI')?'No AI / unknown':t;
     return <button key={id} disabled={!n} aria-pressed={current} title={n+' locations'} onClick={()=>setFilter(current?filters[0]:{id,fn,layer,label:text,legend:true})}><span className={color}>{['own','other'].includes(color)?<Crown size={15}/>:color.startsWith('ov-')?<AiIcon kind={color.slice(3)}/>:fill?<i className="rank-key"  style={{background:fill,border:'2px solid '+edge}}/>:color==='star'?<i className="purple"><Sparkles size={11}/></i>:<i/>}{text}</span></button>
   })}
   {showRanks&&map.radius>0&&<span className="radius-key" title="Distance over which at least 75% of locations ranked in the local top three">{map.radius.toFixed(1)} mi winning radius</span>}
  </div>}
  {opportunity&&!replaying&&<Opportunities {...{p,open}} choose={a=>{if(!active.fn(a))setFilter(filters[0]);choose(a)}}/>}
  <Rail {...replay}/>
 </section>;
}

