import {byKey} from './insights'
import {measured,knownAd} from './local.mjs'
import {inPack} from './signals.mjs'
import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import React, {useRef, useState, useLayoutEffect, useId} from 'react'
import {Plus, Minus, RotateCcw, RotateCw, LocateFixed, ChartNoAxesColumnIncreasing, Sparkles} from 'lucide-react'

const initial = -28
const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x))
const nice = x => Math.round(x*100)/100
const names = {local:'Local rank',ai:'AI card position'}
const stateNames = {'—':'No overview','×':'Absent','1-Box':'Single business panel','✓':'Included in AI without a card rank','Text':'Text only','20+':'20+'}

// Orthographic projection, in miles. Map plane and column feet share the
// same transform. Height is proportional to the pin’s fixed tract-weighted share of the grid.
function project(points, map, width, height, angle, zoom, selected, layer, symbol) {
  const a=angle*Math.PI/180, ca=Math.cos(a), sa=Math.sin(a)
  const rowCount = Math.max(1,...points.map(p=>p.row+1))
  const cols = Math.max(1,...points.map(p=>p.col+1))
  const anchor = points[0]
  const candidates = points.flatMap(p=>{
    const dx=Math.abs(p.col-anchor.col),dy=Math.abs(p.row-anchor.row)
    return [dx?Math.abs(p.lng-anchor.lng)/(dx*map.degreesPerMileX):null,dy?Math.abs(p.lat-anchor.lat)/(dy*map.degreesPerMileY):null]
  }).filter(v=>v>0)
  const step=candidates.length?candidates.sort((a,b)=>a-b)[Math.floor(candidates.length/2)]:map.heightMiles/5
  const rows=points.map(p=>{
    const east=(p.lng-map.centerLng)/map.degreesPerMileX/step
    const south=(map.centerLat-p.lat)/map.degreesPerMileY/step
    const [value,color]=symbol(p,layer)
    const power=p.power
    return {p,x:east*ca-south*sa,depth:east*sa+south*ca,power,value,color}
  })
  // A steeper view near straight-on bearings keeps the caps separated.
  const aligned = Math.pow(Math.cos(a*2),8)
  const tilt=.635 + .18*aligned
  const room = Math.max(130,height-120)
  const radius = Math.max(.9,...rows.map(r=>Math.hypot(r.x,r.depth)))
  const extent = Math.max(1,Math.hypot(rowCount-1,cols-1),radius*2)
  const base = Math.min((width-22)/(extent+.57),room/(extent*.64+1.48))
  const cell=base*zoom, scale=cell/step
  const diameter=clamp(cell*.426,Math.min(20,cell*.435),55)
  const capH=diameter*.71
  // Avoid covering numbers on neighboring columns when rows align during a turn.
  let lift=1.03
  for(const [dx,dy] of [[1,0],[0,1],[1,1],[1,-1]]){
    const lane=Math.abs(dx*ca-dy*sa)
    const runway=Math.abs(dx*sa+dy*ca)*tilt
    const t=clamp((lane-.36)/.18,0,1)
    const g=t*t*(3-2*t)
    lift=Math.min(lift, Math.max(.32,runway-.42)*(1-g)+1.03*g)
  }
  const peak=Math.max(0,...points.map(p=>p.power||0))
  for(const r of rows) {
    r.ground=r.depth*tilt
    r.h=peak && r.power!=null ? lift*r.power/peak : 0
    r.top=r.ground-r.h
  }
  const high=Math.min(...rows.map(r=>r.top))
  const low=Math.max(...rows.map(r=>r.ground))
  const aim=rows.find(r=>r.p.key===selected?.key)
  const t=clamp((zoom-1)/.6,0,1)
  const centerX=width/2-cell*(aim?aim.x*t:0)
  const centerY=54+room/2-cell*((high+low)/2*(1-t)+(aim?(aim.top+aim.ground)*.5*t:0))
  const matrix=[ca*scale,sa*scale*tilt,-sa*scale,ca*scale*tilt,centerX,centerY]
  rows.forEach(r=>{
    r.left=nice(centerX+cell*r.x)
    r.y=nice(centerY+cell*r.ground)
    r.rise=nice(cell*r.h)
  })
  return {rows,diameter,capH,tilt,matrix,cell}
}

function Column({r,diameter,capH,chosen,active,onSelect,level,layer,volume}){
  const {p,left,y,rise,value,color}=r
  const highlight=byKey.get(p.key)?.tier>=2
  const cap=knownAd(p)&&p.above>0
  const visible=volume==='all'||(measured(p)&&(volume==='won'?inPack(p):!inPack(p)))
  const description=p.key+' · '+(p.power==null?'Buying power unavailable':(100*p.power).toFixed(2)+'% of buying power')+' · '+(stateNames[value] || names[layer]+' '+value)+(layer==='local'&&p.ai?' · In AI answer':'')+(cap?' · '+p.above+' ads above':'')+(highlight?' · Opportunity':'')
  const wide=value==='1-Box'
  const size=diameter*(wide?1.22:1)
  const font=Math.min(20,Math.max(wide?8:9,size*(wide?.296:String(value).length>2?.325:.44)))
  return <button type="button" className={'rs-column '+color+(active&&visible?'':' rs-faint')+(highlight?' li-goldrim':'')+(cap?' li-cap':'')+(rise?'':' rs-plate')}
    aria-label={description} title={description} aria-pressed={chosen}
    onClick={()=>onSelect(p)}
    style={{left,top:y-rise-capH/2,width:size,height:rise+capH,zIndex:level,
      '--rs-cap':capH+'px','--rs-rise':rise+'px','--rs-font':font+'px'}}>
    {rise>0&&<><i className="rs-foot"/><i className="rs-shaft"/></>}
    <span className="rs-crown">{value}</span>
    {layer==='local'&&p.ai&&<span className="rs-ai" aria-hidden="true"><Sparkles fill="currentColor"/></span>}
  </button>
}

export default function Landscape({volume='all',points, selected, onSelect, image, background, layer, symbol, active, map}){
  const holder=useRef(null), drag=useRef(null)
  const [size,setSize]=useState([760,500])
  const [zoom,setZoom]=useState(1)
  const [angle,setAngle]=useState(initial)
  const id=useId().replace(/:/g,'')
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect
      if(width>0&&height>0)setSize([width,height])
    })
    observer.observe(holder.current)
    return ()=>observer.disconnect()
  },[])
  const [w,h]=size
  const {rows,diameter,capH,tilt,matrix}=project(points,map,w,h,angle,zoom,selected,layer,symbol)
  const slab={x:-map.widthMiles/2,y:-map.heightMiles/2,width:map.widthMiles,height:map.heightMiles}
  const light=background==='light'
  const sorted=rows.slice().sort((a,b)=>a.depth-b.depth)
  const ranks=Object.fromEntries(sorted.map(({p},i)=>[p.key,i+1]))
  function start(e){
    if(e.button!==0||e.target.closest('button'))return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current={x:e.clientX,start:angle,id:e.pointerId}
  }
  function update(e){
    if(drag.current?.id===e.pointerId)setAngle(drag.current.start+(e.clientX-drag.current.x)*230/w)
  }
  function end(){drag.current=null}
  function change(by){setZoom(z=>nice(clamp(z+by,.8,2.2)))}
  function reset(){setZoom(1);setAngle(initial)}
  const current=Math.round(((angle%360)+360)%360)
  return <div ref={holder} className={'rank-scene rs-'+background}
    role="group" aria-label="Buying power map. Height shows each location’s share of estimated grid buying power. Color shows placement. Drag to rotate.">
    <div className="rs-field" onPointerDown={start} onPointerMove={update} onPointerCancel={end} onPointerUp={end} onLostPointerCapture={end}>
      <div className="rs-glow" style={{backgroundImage:'url('+image+')'}}/>
      <svg className="rs-map" width="100%" height="100%" viewBox={'0 0 '+w+' '+h} aria-hidden="true">
        <defs>
          <radialGradient id={id+'shade'} r="73%">
            <stop offset="0" stopColor={light?'#879ab5':'#020b1a'} stopOpacity={light?.03:.06}/>
            <stop offset=".68" stopColor={light?'#6d85aa':'#030e20'} stopOpacity=".18"/>
            <stop offset="1" stopColor="#061124" stopOpacity=".58"/>
          </radialGradient>
        </defs>
        <g transform="translate(0 9)"><rect {...slab} fill="#091326" stroke="#4c647d" strokeWidth=".7" vectorEffect="non-scaling-stroke" transform={'matrix('+matrix.join(' ')+')'}/></g>
        <g transform={'matrix('+matrix.join(' ')+')'}>
          <image {...slab} href={image} preserveAspectRatio="none"/>
          <rect {...slab} fill={'url(#'+id+'shade)'} stroke="#aecfe8" strokeOpacity=".4" strokeWidth="1" vectorEffect="non-scaling-stroke"/>
        </g>
        {rows.map(r=><g key={r.p.key} className={r.color} opacity={active(r.p)?1:.23}>
          {rows.filter(n=>(n.p.row===r.p.row&&n.p.col===r.p.col+1)||(n.p.col===r.p.col&&n.p.row===r.p.row+1)).map(n=>
            <line key={n.p.key} x1={r.left} y1={r.y} x2={n.left} y2={n.y} stroke={light?'#203a65':'#cde7ff'} strokeOpacity=".3" strokeDasharray="3 4"/>)}
          {r.rise>0&&<path d={'M'+(r.left-diameter*.4)+' '+r.y+'l'+(r.rise*.4)+' '+(r.rise*.22)+'h'+diameter*.8+'l'+(-r.rise*.4)+' '+(-r.rise*.22)+'Z'} fill="#020915" opacity={light?.23:.46}/>}
          <ellipse cx={r.left} cy={r.y} rx={diameter*.67} ry={diameter*.67*tilt} fill="var(--color)" fillOpacity=".13" stroke={selected?.key===r.p.key?'#fff':'var(--color)'} strokeOpacity={selected?.key===r.p.key?1:.45} strokeWidth="1"/>
        </g>)}
      </svg>
      <div className="rs-columns">
        {rows.map(r=><Column volume={volume} key={r.p.key} r={r} layer={layer} diameter={diameter} capH={capH} chosen={selected?.key===r.p.key} active={active(r.p)} onSelect={onSelect} level={ranks[r.p.key]}/>)}
      </div>
    </div>
    <div className="rs-toolbar">
      <div className="rs-note"><ChartNoAxesColumnIncreasing size={15}/>Height = buying power</div>
      <div className="rs-controls">
        <button type="button" title="Rotate left" aria-label="Rotate left" onClick={()=>setAngle(a=>a-45)}><RotateCcw/></button>
        <button type="button" title="Point north up" aria-label={'North is '+current+' degrees clockwise. Point north up'} onClick={()=>setAngle(0)}>
          <svg viewBox="0 0 24 24" style={{transform:'rotate('+angle+'deg)'}} aria-hidden="true">
            <path d="M12 0 6 13 12 11 18 13Z" fill="#ff555f"/><path d="M12 24 6 13 12 15 18 13Z" fill="#e7ecf3"/>
          </svg>
        </button>
        <button type="button" title="Rotate right" aria-label="Rotate right" onClick={()=>setAngle(a=>a+45)}><RotateCw/></button>
        <button type="button" title="Zoom out" aria-label="Zoom out" disabled={zoom<=.8} onClick={()=>change(-.2)}><Minus/></button>
        <button type="button" title="Zoom in" aria-label="Zoom in" disabled={zoom>=2.2} onClick={()=>change(.2)}><Plus/></button>
        <button type="button" title="Reset 3D view" aria-label="Reset 3D view" onClick={reset}><LocateFixed/></button>
      </div>
    </div>
  </div>
}
